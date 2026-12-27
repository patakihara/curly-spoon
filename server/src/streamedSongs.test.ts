/**
 * Playing a song from outside the library through the real routes, on recordings: the extractor's
 * answer and the stream host's headers as recorded, over a synthesized Opus clip. Nothing here needs
 * an upstream account, and nothing reaches the network.
 */
import { type ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { PassThrough } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { type CommandsAnswer, type PlaybackPlan, type SessionView } from '@auralis/schema';
import { type FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { told } from './adapters/http/commands.js';
import { type FetchLike } from './adapters/http/fetch.js';
import { recordingSchema } from './adapters/http/recording.js';
import { type YtSong } from './adapters/ytmusic/client.js';
import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { type Canary, type CanaryResult } from './music/canary.js';
import { type SpawnLike } from './music/extractor.js';
import { atWidth, Music, type MusicDeps } from './music/index.js';
import { REST_MS } from './music/state.js';
import { assembleServer } from './server.js';
import { openDatabase, type Db } from './store/connection.js';
import { createDevice } from './store/devices.js';
import { createSession } from './store/sessions.js';
import { rememberTracks, type StreamedTrack } from './store/streamedTracks.js';
import { upsertUser } from './store/users.js';

const adapters = join(dirname(fileURLToPath(import.meta.url)), 'adapters');
const recorded = (upstream: string, call: string) =>
  recordingSchema.parse(
    JSON.parse(readFileSync(join(adapters, upstream, 'recordings', `${call}.json`), 'utf8')),
  );
const clip = readFileSync(join(adapters, 'googlevideo', 'recordings', 'opus-clip.webm'));
const SIZE = clip.byteLength;
const CHUNK = Math.ceil(SIZE / 8);

interface Info {
  id: string;
  duration: number;
  formats: Record<string, unknown>[];
}
const info = (recorded('ytdlp', 'info-plain').response.body as { json: { stdout: Info } }).json
  .stdout;
const botWall = (recorded('ytdlp', 'error-botwall').response.body as { json: { stderr: string } })
  .json.stderr;
const goneTrack = (
  recorded('ytdlp', 'error-unavailable').response.body as { json: { stderr: string } }
).json.stderr;

const ID = info.id;
const OTHER = 'aaaaaaaaaaa';
const THIRD = 'bbbbbbbbbbb';

const answerFor = (id: string): Info => ({
  ...info,
  id,
  formats: info.formats.map((row) => (row.format_id === '251' ? { ...row, filesize: SIZE } : row)),
});

const song = (id: string, over: Partial<StreamedTrack> = {}): StreamedTrack => ({
  id,
  title: `The song ${id}`,
  artists: ['An Artist', 'Another'],
  album: 'An Album',
  duration: info.duration,
  artUrl: 'https://art.googleusercontent.invalid/a=w544-h544',
  ...over,
});

type Answer = { rc: number; stdout?: object; stderr?: string };

/** The extractor, answering each id as `say` does; every run counted. */
function extractor(say: (id: string) => Answer = (id) => ({ rc: 0, stdout: answerFor(id) })) {
  const runs = vi.fn();
  const spawn: SpawnLike = (_file, args) => {
    const id = args.at(-1)!;
    runs(id);
    const child = new EventEmitter() as ChildProcess & EventEmitter;
    const stdout = new PassThrough();
    const stderr = new PassThrough();
    Object.assign(child, { stdout, stderr, pid: 4242 });
    const a = say(id);
    setImmediate(() => {
      if (a.stdout !== undefined) stdout.write(JSON.stringify(a.stdout));
      stderr.write(a.stderr ?? '');
      stdout.end();
      stderr.end();
      child.emit('close', a.rc);
    });
    return child;
  };
  return { spawn, runs };
}

/** The stream host: closed ranges of the clip, as recorded. */
function streamHost() {
  const asked: string[] = [];
  const fetch: FetchLike = async (url, init) => {
    const range = new Headers(init?.headers).get('range') ?? '';
    asked.push(range);
    if (url.includes('art.')) {
      return new Response(Buffer.from('an image'), { headers: { 'content-type': 'image/jpeg' } });
    }
    const [first = 0, last = 0] = range.replace('bytes=', '').split('-').map(Number);
    const end = Math.min(last, SIZE - 1);
    return new Response(clip.subarray(first, end + 1), {
      status: 206,
      headers: { 'content-type': 'audio/webm', 'content-range': `bytes ${first}-${end}/${SIZE}` },
    });
  };
  return { fetch, asked };
}

const dirs: string[] = [];
const apps: FastifyInstance[] = [];
afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const NOW = 1_800_000_000_000;

async function server(
  options: {
    say?: (id: string) => Answer;
    host?: ReturnType<typeof streamHost>;
    canary?: Canary;
    jellyfinFetch?: FetchLike;
    music?: false;
    tracks?: StreamedTrack[];
    now?: () => number;
    radio?: (id: string) => Promise<YtSong[]>;
    autoplayWaitMs?: number;
    logged?: string[];
  } = {},
) {
  const db: Db = openDatabase(':memory:');
  const dataDir = mkdtempSync(join(tmpdir(), 'auralis-songs-'));
  dirs.push(dataDir);
  const host = options.host ?? streamHost();
  const child = extractor(options.say);
  const warned: string[] = [];
  const deps: MusicDeps = {
    db,
    log: { warn: (_d, message) => warned.push(message), error: () => undefined },
    now: options.now ?? (() => NOW),
    dataDir,
    capBytes: SIZE * 10,
    imagePath: '/opt/yt-dlp/2026.10.26/yt-dlp',
    streamFetch: host.fetch,
    canary:
      options.canary ??
      (async () => ({ passed: true, tier: 'plain', ms: 1, bytes: 1, codec: 'A_OPUS' })),
    spawn: child.spawn,
    chunkBytes: CHUNK,
    arch: 'x64',
    ...(options.radio === undefined
      ? {}
      : { client: { search: async () => [], radio: options.radio } }),
  };
  const music = options.music === false ? null : new Music(deps);
  music?.prepare();
  rememberTracks(db, options.tracks ?? [song(ID), song(OTHER), song(THIRD)], NOW);
  const upstreamCalls: string[] = [];
  const fetch: FetchLike = async (url, init) => {
    upstreamCalls.push(url);
    return (options.jellyfinFetch ?? (() => Promise.reject(new Error('no upstream'))))(url, init);
  };
  // No account on any upstream: a song needs none.
  const user = upsertUser(db, { username: 'kara', role: 'member' });
  const admin = upsertUser(db, { username: 'ada', role: 'admin' });
  const token = (userId: string) =>
    createSession(db, {
      userId,
      deviceId: createDevice(db, { userId, kind: 'web' }).id,
      kind: 'bearer',
    }).token;
  const kara = { authorization: `Bearer ${token(user.id)}` };
  const ada = { authorization: `Bearer ${token(admin.id)}` };
  const app = await buildApp({
    webDistDir: null,
    db,
    upstreams: {
      key: Buffer.alloc(32, 7),
      config: { absUrl: undefined, jellyfinUrl: undefined },
      fetch,
    },
    music,
    playback: { autoplayWaitMs: options.autoplayWaitMs ?? 0 },
    ...(options.logged === undefined
      ? {}
      : { logger: { stream: { write: (line: string) => void options.logged!.push(line) } } }),
  });
  apps.push(app);
  const play = (id = ID) =>
    app.inject({
      method: 'POST',
      url: '/api/play',
      headers: kara,
      payload: { ref: { source: 'ytmusic', id } },
    });
  const track = (id = ID, range?: string) =>
    app.inject({
      method: 'GET',
      url: `/api/media/ytmusic:${id}/tracks/0`,
      headers: { ...kara, ...(range === undefined ? {} : { range }) },
    });
  return { app, db, music, kara, ada, play, track, host, child, upstreamCalls, warned };
}

const failing = (stderr: string) => () => ({ rc: 1, stderr });

describe("[M3.ytmusic/a] a song's plan", () => {
  it('[M3.ytmusic/a] says what plays, from its row, with one track through this server', async () => {
    const { play } = await server();
    const res = await play();
    expect(res.statusCode).toBe(200);
    const plan = res.json<PlaybackPlan>();
    expect(plan.meta).toEqual({
      title: `The song ${ID}`,
      sub: 'An Artist, Another',
      art: `/api/media/ytmusic:${ID}/art`,
      variant: 'music',
    });
    expect(plan.tracks).toEqual([
      {
        url: `/api/media/ytmusic:${ID}/tracks/0`,
        mime: 'audio/webm',
        duration: info.duration,
        offset: 0,
      },
    ]);
    expect(plan.chapters).toEqual([]);
    expect(plan.startAt).toBe(0);
    expect(plan.progressTarget.playId).toMatch(/^[0-9a-f]{32}$/);
  });

  it('[M3.ytmusic/a] never holds a stream host', async () => {
    const { play } = await server();
    expect((await play()).body).not.toMatch(/googlevideo/);
  });

  it('[M3.ytmusic/a] a member with no linked account can play, and no upstream is asked', async () => {
    const { play, upstreamCalls } = await server();
    expect((await play()).statusCode).toBe(200);
    expect(upstreamCalls).toEqual([]);
  });

  it('[M3.ytmusic/a] an id search and radio never named answers 404, with nothing run', async () => {
    const { play, track, child } = await server({ tracks: [song(OTHER)] });
    expect((await play(ID)).statusCode).toBe(404);
    expect((await track(ID)).statusCode).toBe(404);
    expect(child.runs).not.toHaveBeenCalled();
  });

  it('[M3.ytmusic/a] a track over three hours is refused, with nothing run', async () => {
    const { play, child } = await server({ tracks: [song(ID, { duration: 3 * 3600 + 1 })] });
    expect((await play()).statusCode).toBe(422);
    expect(child.runs).not.toHaveBeenCalled();
  });

  it('[M3.ytmusic/a] the extractor naming more than three hours is refused too', async () => {
    const { play } = await server({
      say: (id) => ({ rc: 0, stdout: { ...answerFor(id), duration: 3 * 3600 + 1 } }),
    });
    expect((await play()).statusCode).toBe(422);
  });

  it('[M3.ytmusic/a] claims nothing: a song is not a library item', async () => {
    const { play, db } = await server();
    await play();
    expect(db.prepare('SELECT COUNT(*) AS n FROM library_claims').get()).toEqual({ n: 0 });
  });

  it('[M3.ytmusic/a] a report and a close go nowhere upstream', async () => {
    const { app, play, kara, upstreamCalls } = await server();
    const { playId } = (await play()).json<PlaybackPlan>().progressTarget;
    const report = await app.inject({
      method: 'POST',
      url: '/api/progress',
      headers: kara,
      payload: { playId, seq: 1, position: 5, listened: 5, paused: false },
    });
    expect(report.statusCode).toBe(200);
    const close = await app.inject({
      method: 'POST',
      url: `/api/play/${playId}/close`,
      headers: kara,
    });
    expect(close.statusCode).toBe(200);
    expect(upstreamCalls).toEqual([]);
  });
});

describe("[M3.ytmusic/a] a song's track", () => {
  it('[M3.ytmusic/a] the route gives the stream the server proxies, in closed chunks', async () => {
    const { track, host } = await server();
    const res = await track(ID, 'bytes=0-');
    expect(res.statusCode).toBe(206);
    expect(res.headers['content-range']).toBe(`bytes 0-${SIZE - 1}/${SIZE}`);
    expect(res.rawPayload.equals(clip)).toBe(true);
    expect(host.asked.every((range) => /^bytes=\d+-\d+$/.test(range))).toBe(true);
  });

  it('[M3.ytmusic] an upstream failing partway through the first chunk cuts the answer short, keeps nothing, and plays on', async () => {
    const real = streamHost();
    let breakNext = true;
    const host = {
      ...real,
      fetch: (async (url, init) => {
        const whole = await real.fetch(url, init);
        if (!breakNext || url.includes('art.')) return whole;
        breakNext = false;
        const bytes = new Uint8Array(await whole.arrayBuffer());
        const broken = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(bytes.slice(0, 100));
            setTimeout(() => controller.error(new Error('reset')), 50);
          },
        });
        return new Response(broken, { status: whole.status, headers: whole.headers });
      }) as FetchLike,
    };
    const logged: string[] = [];
    const { app, kara, track, music } = await server({ host, logged });
    const address = await app.listen({ port: 0, host: '127.0.0.1' });
    const cut = await fetch(`${address}/api/media/ytmusic:${ID}/tracks/0`, {
      headers: { ...kara, range: 'bytes=0-' },
    });
    // Its headers and first bytes went out, so the connection is cut short, never padded.
    expect(cut.status).toBe(206);
    await expect(cut.arrayBuffer()).rejects.toThrow();
    const again = await track(ID, 'bytes=0-');
    expect(again.statusCode).toBe(206);
    expect(again.rawPayload.equals(clip)).toBe(true);
    expect(music!.state.available).toBe(true);
    const lines = logged.map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(lines.some((l) => typeof l.firstByteMs === 'number')).toBe(true);
  });

  it('[M3.ytmusic/a] only track 0 exists', async () => {
    const { app, kara } = await server();
    const res = await app.inject({
      method: 'GET',
      url: `/api/media/ytmusic:${ID}/tracks/1`,
      headers: kara,
    });
    expect(res.statusCode).toBe(404);
  });

  it('[M3.ytmusic/a] a range past the end answers 416 with the size', async () => {
    const { track } = await server();
    await track();
    const res = await track(ID, `bytes=${SIZE + 10}-`);
    expect(res.statusCode).toBe(416);
    expect(res.headers['content-range']).toBe(`bytes */${SIZE}`);
  });

  it('[M3.ytmusic/c] a track held whole plans and plays with the extractor failing, and streaming down', async () => {
    let broken = false;
    const { play, track, child, host, music } = await server({
      say: (id) => (broken ? { rc: 1, stderr: 'ERROR: broken' } : { rc: 0, stdout: answerFor(id) }),
    });
    await track();
    broken = true;
    child.runs.mockClear();
    const asks = host.asked.length;
    music!.state.canaryFailed('extractorError');
    expect((await play()).statusCode).toBe(200);
    const again = await track();
    expect(again.rawPayload.equals(clip)).toBe(true);
    expect(child.runs).not.toHaveBeenCalled();
    expect(host.asked.length).toBe(asks);
  });
});

describe("[M3.ytmusic/a] a song's art", () => {
  it('[M3.ytmusic/a] comes from the address its row holds, never one a client names', async () => {
    const { app, kara } = await server();
    const res = await app.inject({
      method: 'GET',
      url: `/api/media/ytmusic:${ID}/art`,
      headers: kara,
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('image/jpeg');
  });

  it.each([
    ['https://yt3.googleusercontent.com/ab-C_d=w120-h120-l90-rj', 'ab-C_d=w720-h720-l90-rj'],
    ['https://lh3.googleusercontent.com/ab=w120-h120-s-l90-rj', 'ab=w720-h720-s-l90-rj'],
    ['https://yt3.googleusercontent.com/ab=w540-h225-p-l90-rj', 'ab=w720-h300-p-l90-rj'],
  ])('[M3.ytmusic/a] %s is asked for 720 wide', (url, end) => {
    expect(atWidth(url, 720).endsWith(`/${end}`)).toBe(true);
  });

  it('[M3.ytmusic/a] an address that names no size is asked as it is', () => {
    const url = 'https://i.ytimg.com/vi/x/hq720.jpg?sqp=-w120-h120&rs=y';
    expect(atWidth(url, 720)).toBe(url);
  });

  it('[M3.ytmusic/a] a song with none says so in its plan, and answers 404', async () => {
    const { app, kara, play } = await server({ tracks: [song(ID, { artUrl: null })] });
    expect((await play()).json<PlaybackPlan>().meta.art).toBeNull();
    const res = await app.inject({
      method: 'GET',
      url: `/api/media/ytmusic:${ID}/art`,
      headers: kara,
    });
    expect(res.statusCode).toBe(404);
  });
});

describe('[M3.ytmusic/a] a song in a queue', () => {
  const add = (app: FastifyInstance, kara: object, id: string) =>
    app.inject({
      method: 'POST',
      url: '/api/sessions/this/commands',
      headers: kara as Record<string, string>,
      payload: told({ type: 'add', refs: [{ ref: { source: 'ytmusic', id } }], how: 'next' }),
    });

  it('[M3.ytmusic/a] its row is labelled from the table, with no upstream call', async () => {
    const { app, kara, play, upstreamCalls } = await server();
    await play();
    const queued = await add(app, kara, OTHER);
    expect(queued.statusCode).toBe(200);
    const queue = (
      await app.inject({ method: 'GET', url: '/api/sessions/this', headers: kara })
    ).json<SessionView>().queues.music;
    const rows = JSON.stringify(queue);
    expect(rows).toContain(`The song ${OTHER}`);
    expect(rows).toContain('An Artist, Another');
    expect(upstreamCalls).toEqual([]);
  });

  it('[M1.queue/b] what plays next lists a streamed song with a track that plays with no play opened for it', async () => {
    const { app, kara, play } = await server();
    await play();
    await add(app, kara, OTHER);
    const { upcoming } = (
      await app.inject({ method: 'GET', url: '/api/sessions/this', headers: kara })
    ).json<SessionView>();
    expect(upcoming[0]).toMatchObject({ ref: { id: OTHER }, autoplay: false, startAt: 0 });
    const [track] = upcoming[0]!.tracks!;

    const bytes = await app.inject({
      method: 'GET',
      url: track!.url,
      headers: { ...kara, range: 'bytes=0-99' },
    });

    expect(bytes.statusCode).toBe(206);
    expect(bytes.headers['content-type']).toBe(track!.mime);
  });

  it('[M3.ytmusic/a] one search and radio never named cannot be queued', async () => {
    const { app, kara, play } = await server({ tracks: [song(ID)] });
    await play();
    expect((await add(app, kara, OTHER)).json<CommandsAnswer>().results).toEqual([
      { id: expect.any(String) as string, outcome: 'dropped', reason: 'not_found' },
    ]);
  });

  it('[M3.ytmusic/a] plays next: its first two chunks are fetched ahead, once', async () => {
    const { app, kara, play, host, child } = await server();
    await play();
    await add(app, kara, OTHER);
    const plan = (await play()).json<PlaybackPlan>();
    expect(plan.next).toEqual({ source: 'ytmusic', id: OTHER });
    await vi.waitFor(() => expect(child.runs).toHaveBeenCalledWith(OTHER));
    await vi.waitFor(() => expect(host.asked).toHaveLength(2));
    expect(host.asked).toEqual([`bytes=0-${CHUNK - 1}`, `bytes=${CHUNK}-${2 * CHUNK - 1}`]);
    await play();
    await new Promise((settled) => setTimeout(settled, 20));
    expect(host.asked).toHaveLength(2);
  });

  it('[M3.ytmusic/a] a song put next while another plays has its first chunks fetched ahead at once', async () => {
    const { app, kara, play, host, child } = await server();
    await play();
    await add(app, kara, OTHER);
    await vi.waitFor(() => expect(child.runs).toHaveBeenCalledWith(OTHER));
    await vi.waitFor(() => expect(host.asked).toHaveLength(2));
    expect(host.asked).toEqual([`bytes=0-${CHUNK - 1}`, `bytes=${CHUNK}-${2 * CHUNK - 1}`]);
  });

  it('[M3.ytmusic/a] a preload failing is only logged', async () => {
    const { app, kara, play, warned } = await server({
      say: (id) => (id === OTHER ? { rc: 1, stderr: goneTrack } : { rc: 0, stdout: answerFor(id) }),
    });
    await play();
    await add(app, kara, OTHER);
    expect((await play()).statusCode).toBe(200);
    await vi.waitFor(() => expect(warned).toContain('a song could not be preloaded'));
  });
});

describe('[M3.ytmusic/a] a preload the queue moved past', () => {
  const add = (app: FastifyInstance, kara: object, id: string) =>
    app.inject({
      method: 'POST',
      url: '/api/sessions/this/commands',
      headers: kara as Record<string, string>,
      payload: told({ type: 'add', refs: [{ ref: { source: 'ytmusic', id } }], how: 'next' }),
    });

  it('[M3.ytmusic/a] stops its upstream read when the queue changes, with nothing logged', async () => {
    const aborted = vi.fn();
    let asked = 0;
    const hanging = streamHost();
    const host = {
      ...hanging,
      fetch: ((url, init) => {
        if (!init?.signal) return hanging.fetch(url, init);
        const signal = init.signal;
        asked += 1;
        return new Promise<Response>((_answer, refuse) => {
          signal.addEventListener('abort', () => {
            aborted();
            refuse(new Error('aborted'));
          });
        });
      }) as FetchLike,
    };
    const { app, kara, play, music, warned } = await server({
      host,
      tracks: [song(ID), song(OTHER), song(THIRD)],
    });
    // The played song's own row needs no bytes for its plan, so the only read is the preload's.
    await play();
    await add(app, kara, OTHER);
    const plan = (await play()).json<PlaybackPlan>();
    expect(plan.next).toEqual({ source: 'ytmusic', id: OTHER });
    await vi.waitFor(() => expect(asked).toBeGreaterThan(0));
    expect((await add(app, kara, THIRD)).statusCode).toBeLessThan(300);
    await vi.waitFor(() => expect(aborted).toHaveBeenCalled());
    await new Promise((settled) => setTimeout(settled, 20));
    expect(warned).not.toContain('a song could not be preloaded');
    expect(music).not.toBeNull();
  });
});

describe('[M3.ytmusic] a song plays without waiting for autoplay', () => {
  const radioRow = (id: string) => ({ ...song(id), type: 'ATV' as const });
  const PICK = 'ccccccccccc';
  const LATER = 'ddddddddddd';
  /** Radio held until `release`, then answering each seed as `pickFor` says. */
  const heldRadio = (pickFor: (seed: string) => string) => {
    let release = () => undefined as void;
    const open = new Promise<void>((done) => (release = done));
    const radio = async (seed: string) => {
      await open;
      return [radioRow(pickFor(seed))];
    };
    return { radio, release: () => release() };
  };

  it('[M3.ytmusic] answers at once while autoplay is still being worked out, with no next', async () => {
    const { play } = await server({
      radio: () => new Promise<YtSong[]>(() => undefined),
      autoplayWaitMs: 60_000,
    });
    const started = Date.now();
    const res = await play();
    expect(res.statusCode).toBe(200);
    expect(res.json<PlaybackPlan>().next).toBeUndefined();
    expect(Date.now() - started).toBeLessThan(5_000);
  });

  it("[M3.ytmusic] once autoplay is worked out, its pick's first chunks are fetched ahead, once", async () => {
    const held = heldRadio(() => PICK);
    const { play, child, host } = await server({ radio: held.radio, autoplayWaitMs: 60_000 });
    expect((await play()).statusCode).toBe(200);
    await new Promise((settled) => setTimeout(settled, 20));
    expect(child.runs).not.toHaveBeenCalledWith(PICK);
    held.release();
    await vi.waitFor(() => expect(child.runs).toHaveBeenCalledWith(PICK));
    await vi.waitFor(() => expect(host.asked).toHaveLength(2));
    expect(host.asked).toEqual([`bytes=0-${CHUNK - 1}`, `bytes=${CHUNK}-${2 * CHUNK - 1}`]);
    await new Promise((settled) => setTimeout(settled, 20));
    expect(host.asked).toHaveLength(2);
  });

  it('[M3.ytmusic] a device that played something else meanwhile never has the old song’s pick fetched', async () => {
    const held = heldRadio((seed) => (seed === ID ? PICK : LATER));
    const { play, child } = await server({
      radio: held.radio,
      autoplayWaitMs: 60_000,
      tracks: [song(ID), song(OTHER), song(THIRD), song(PICK), song(LATER)],
    });
    expect((await play(ID)).statusCode).toBe(200);
    expect((await play(OTHER)).statusCode).toBe(200);
    held.release();
    await vi.waitFor(() => expect(child.runs).toHaveBeenCalledWith(LATER));
    await new Promise((settled) => setTimeout(settled, 20));
    expect(child.runs).not.toHaveBeenCalledWith(PICK);
  });

  it('[M3.ytmusic] a song whose resolve fails still answers 503 streaming_unavailable', async () => {
    const { play } = await server({
      say: failing(botWall),
      radio: () => new Promise<YtSong[]>(() => undefined),
      autoplayWaitMs: 60_000,
    });
    const res = await play();
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({ error: 'streaming_unavailable' });
  });

  it('[M3.ytmusic] logs how it resolved and how long it took, with no id', async () => {
    const logged: string[] = [];
    const { play } = await server({ logged });
    expect((await play()).statusCode).toBe(200);
    const line = logged
      .map((l) => JSON.parse(l) as Record<string, unknown>)
      .find((l) => 'tier' in l);
    expect(line).toMatchObject({ tier: 'plain' });
    expect(typeof line?.resolveMs).toBe('number');
    expect(typeof line?.totalMs).toBe('number');
    expect(logged.join('\n')).not.toContain(ID);
  });
});

describe('[M3.ytmusic/a] streaming unavailable', () => {
  const clockAt = (start: number) => {
    const at = { now: start };
    return { at, now: () => at.now };
  };

  it('[M3.ytmusic/a] resolving failing answers 503 streaming_unavailable', async () => {
    const { play } = await server({ say: failing(botWall) });
    const res = await play();
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({ error: 'streaming_unavailable' });
  });

  it('[M3.ytmusic/a] three plays failing flip it, so a fourth runs nothing', async () => {
    const { play, child, music } = await server({ say: failing(botWall) });
    for (const id of [ID, OTHER, THIRD]) await play(id);
    expect(music!.state.available).toBe(false);
    child.runs.mockClear();
    expect((await play()).statusCode).toBe(503);
    expect(child.runs).not.toHaveBeenCalled();
  });

  it('[M3.ytmusic/a] ten seconds after plays flip it songs are tried again, and one more failure rests again', async () => {
    const clock = clockAt(NOW);
    const { play, child, music } = await server({ say: failing(botWall), now: clock.now });
    for (const id of [ID, OTHER, THIRD]) await play(id);
    expect(music!.state.available).toBe(false);
    clock.at.now += REST_MS;
    child.runs.mockClear();
    await play();
    expect(child.runs).toHaveBeenCalled();
    expect(music!.state.available).toBe(false);
    expect(music!.job().state).toBe('unavailable');
  });

  it('[M3.ytmusic/a] two failures, or three spread over more than five minutes, do not', async () => {
    const clock = clockAt(NOW);
    const { play, music } = await server({ say: failing(botWall), now: clock.now });
    await play(ID);
    await play(OTHER);
    expect(music!.state.available).toBe(true);
    clock.at.now += 5 * 60_000;
    await play(THIRD);
    expect(music!.state.available).toBe(true);
  });

  it("[M3.ytmusic/a] a track's own failure answers 404, and never flips it", async () => {
    const { play, music } = await server({ say: failing(goneTrack) });
    for (const id of [ID, OTHER, THIRD, ID]) expect((await play(id)).statusCode).toBe(404);
    expect(music!.state.available).toBe(true);
  });

  it('[M3.ytmusic/a] a success clears it', async () => {
    const { music } = await server();
    music!.state.playFailed('blocked', 'x');
    music!.state.playFailed('blocked', 'x');
    music!.state.succeeded();
    music!.state.playFailed('blocked', 'x');
    expect(music!.state.available).toBe(true);
  });

  it('[M3.ytmusic/a] a canary failing makes it so with its reason, and one passing clears it', async () => {
    let pass = false;
    const { music } = await server({
      canary: async () =>
        pass
          ? { passed: true, tier: 'plain', ms: 1, bytes: 1, codec: 'A_OPUS' }
          : { passed: false, reason: 'blocked', ms: 1 },
    });
    await music!.runNow();
    expect(music!.job()).toMatchObject({ state: 'unavailable', reason: 'blocked' });
    pass = true;
    // While unavailable each tick checks again, whether or not it is due: nothing else could clear it.
    await music!.tick().catch(() => undefined);
    expect(music!.job().state).toBe('ok');
  });

  it('[M3.ytmusic/a] a canary with no network says nothing', async () => {
    const { music } = await server({
      canary: async () => ({ passed: false, reason: 'unavailable', ms: 1 }),
    });
    await music!.runNow();
    expect(music!.job()).toMatchObject({ state: 'ok', reason: null });
  });
});

describe('[M3.ytmusic/a] admin sees the extractor job', () => {
  it('[M3.ytmusic/a] its state, its version and what the canary said', async () => {
    const { app, ada, music } = await server({
      canary: async () => ({ passed: true, tier: 'plain', ms: 2200, bytes: 9, codec: 'A_OPUS' }),
    });
    await music!.runNow();
    const res = await app.inject({ method: 'GET', url: '/api/admin/jobs', headers: ada });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      jobs: [
        {
          name: 'extractor',
          state: 'ok',
          current: '2026.10.26',
          versions: [{ version: '2026.10.26', source: 'image', state: 'promoted', canaryMs: 2200 }],
        },
      ],
    });
  });

  it('[M3.ytmusic/d] run now starts one, and a member may not', async () => {
    const canary = vi.fn<Canary>(async () => ({
      passed: true,
      tier: 'plain',
      ms: 1,
      bytes: 1,
      codec: 'A_OPUS',
    }));
    const { app, ada, kara } = await server({ canary });
    const url = '/api/admin/jobs/extractor/run';
    expect((await app.inject({ method: 'POST', url, headers: kara })).statusCode).toBe(403);
    expect(canary).not.toHaveBeenCalled();
    expect((await app.inject({ method: 'POST', url, headers: ada })).statusCode).toBe(200);
    await vi.waitFor(() => expect(canary).toHaveBeenCalled());
  });

  it('[M3.ytmusic/d] with no extractor named, there is no job', async () => {
    const { app, ada } = await server({ music: false });
    const res = await app.inject({ method: 'GET', url: '/api/admin/jobs', headers: ada });
    expect(res.json()).toEqual({ jobs: [] });
  });
});

describe('[M3.ytmusic/a] the server as it starts', () => {
  const started = async (extra: Record<string, string>) => {
    const dataDir = mkdtempSync(join(tmpdir(), 'auralis-start-'));
    dirs.push(dataDir);
    const calls: string[] = [];
    const server = await assembleServer(
      loadConfig({
        DATA_DIR: dataDir,
        SECRET_KEY: Buffer.alloc(32, 1).toString('base64'),
        ...extra,
      }),
      {
        fetch: async (url) => {
          calls.push(url);
          throw new Error('no network');
        },
        logger: false,
      },
    );
    return { server, calls };
  };

  it('[M3.ytmusic/a] with an extractor named and no network: starts, and /api/health asks no upstream', async () => {
    const { server, calls } = await started({ EXTRACTOR_PATH: '/opt/yt-dlp/2026.10.26/yt-dlp' });
    const res = await server.app.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    await new Promise((settled) => setTimeout(settled, 20));
    expect(calls).toEqual([]);
    await server.close();
  });

  it('[M3.ytmusic/a] with no extractor named: a song is not linked, and the rest runs as ever', async () => {
    const { server } = await started({});
    const res = await server.app.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    await server.close();
  });
});

describe("[M3.ytmusic/a] a track's own failure says nothing of streaming", () => {
  const noDuration = (id: string) => {
    const { duration: _duration, ...rest } = answerFor(id);
    return rest;
  };

  it.each([
    [
      'a live stream, which has no duration',
      (id: string) => ({ ...noDuration(id), is_live: true }),
    ],
    ['a duration of 0', (id: string) => ({ ...answerFor(id), duration: 0 })],
  ])('%s refuses that song, and three of them leave streaming up', async (_name, answer) => {
    const { play, music } = await server({ say: (id) => ({ rc: 0, stdout: answer(id) }) });
    for (const id of [ID, OTHER, THIRD]) expect((await play(id)).statusCode).toBe(404);
    expect(music!.state.available).toBe(true);
  });

  it('a live stream is named as one to its client', async () => {
    const { play } = await server({
      say: (id) => ({ rc: 0, stdout: { ...answerFor(id), is_live: true } }),
    });
    expect((await play()).json()).toEqual({ error: 'song_live' });
  });

  it.each([
    ['The uploader has not made this video available in your country', 'song_region_blocked'],
    ['Join this channel to get access to members-only content', 'song_members_only'],
    ['Premieres in 3 hours', 'song_premiere'],
  ])('%s is told as %s', async (text, error) => {
    const { play } = await server({ say: failing(`ERROR: [youtube] x: ${text}`) });
    expect((await play()).json()).toEqual({ error });
  });

  it('the same track failing three times says nothing of streaming; three tracks do', async () => {
    const { play, music } = await server({ say: failing('ERROR: something new') });
    for (let i = 0; i < 3; i += 1) expect((await play(ID)).statusCode).toBe(503);
    expect(music!.state.available).toBe(true);
    await play(OTHER);
    expect(music!.state.available).toBe(true);
    await play(THIRD);
    expect(music!.state.available).toBe(false);
  });

  it('a live stream that names a duration is refused too', async () => {
    const { play } = await server({
      say: (id) => ({ rc: 0, stdout: { ...answerFor(id), is_live: true } }),
    });
    expect((await play()).statusCode).toBe(404);
  });

  // yt-dlp's wording, from memory of its source: none of these is recorded, and each is one track's.
  it.each([
    'ERROR: [youtube] x: The uploader has not made this video available in your country',
    'ERROR: [youtube] x: Join this channel to get access to members-only content like this video',
    'ERROR: [youtube] x: This live event will begin in 3 hours.',
    'ERROR: [youtube] x: Premieres in 3 hours',
    'ERROR: [youtube] x: This video is only available to Music Premium members',
  ])('%s refuses that song, and three of them leave streaming up', async (stderr) => {
    const { play, music } = await server({ say: failing(stderr) });
    for (const id of [ID, OTHER, THIRD]) expect((await play(id)).statusCode).toBe(404);
    expect(music!.state.available).toBe(true);
  });
});

describe('[M3.ytmusic/a] over three hours or live, the track route refuses as the plan does', () => {
  it('a row over three hours is not streamed by asking for its track directly', async () => {
    const { track, host, child } = await server({
      tracks: [song(ID, { duration: 3 * 3600 + 1 })],
    });
    expect((await track()).statusCode).toBeGreaterThanOrEqual(400);
    expect(host.asked).toEqual([]);
    expect(child.runs).not.toHaveBeenCalled();
  });

  it('nor is one the extractor names as over three hours', async () => {
    const { track, host } = await server({
      say: (id) => ({ rc: 0, stdout: { ...answerFor(id), duration: 5 * 3600 } }),
    });
    expect((await track()).statusCode).toBeGreaterThanOrEqual(400);
    expect(host.asked).toEqual([]);
  });
});

describe('[M3.ytmusic/a] guards no other test reaches', () => {
  it('a track asked for while streaming is unavailable answers 503 and runs nothing', async () => {
    const { track, music, child, host } = await server();
    music!.state.canaryFailed('blocked');
    expect((await track()).statusCode).toBe(503);
    expect(child.runs).not.toHaveBeenCalled();
    expect(host.asked).toEqual([]);
  });

  it('the jobs list is for admin alone', async () => {
    const { app, kara, ada } = await server();
    const url = '/api/admin/jobs';
    expect((await app.inject({ method: 'GET', url })).statusCode).toBe(401);
    expect((await app.inject({ method: 'GET', url, headers: kara })).statusCode).toBe(403);
    expect((await app.inject({ method: 'GET', url, headers: ada })).statusCode).toBe(200);
  });

  it("a song's art with no music configured answers 404", async () => {
    const { app, kara } = await server({ music: false });
    const res = await app.inject({
      method: 'GET',
      url: `/api/media/ytmusic:${ID}/art`,
      headers: kara,
    });
    expect(res.statusCode).toBe(404);
  });

  it('two runs asked at once share one canary', async () => {
    let finish: (result: CanaryResult) => void = () => undefined;
    const canary = vi.fn<Canary>(
      () =>
        new Promise<CanaryResult>((done) => {
          finish = done;
        }),
    );
    const { music } = await server({ canary });
    const first = music!.runNow();
    const second = music!.runNow();
    expect(canary).toHaveBeenCalledTimes(1);
    finish({ passed: false, reason: 'unavailable', ms: 1 });
    expect(await first).toBe('unavailable');
    expect(await second).toBe('unavailable');
  });
});

describe('[M3.ytmusic/e] radio belongs to the person listening', () => {
  const radioRow = (id: string) => ({ ...song(id), type: 'ATV' as const });
  const PICK = 'ccccccccccc';
  const LATER = 'ddddddddddd';
  const pickOf = async (app: FastifyInstance, who: object) => {
    const view = await app.inject({
      method: 'GET',
      url: '/api/sessions/this',
      headers: who as Record<string, string>,
    });
    return view.json<SessionView>().queues.music.autoplay?.ref.id;
  };
  const playAs = (app: FastifyInstance, who: object) =>
    app.inject({
      method: 'POST',
      url: '/api/play',
      headers: who as Record<string, string>,
      payload: { ref: { source: 'ytmusic', id: ID } },
    });

  it("[M3.ytmusic/e] one person's next song is not played away from another's radio", async () => {
    const { app, kara, ada } = await server({
      radio: async () => [radioRow(PICK), radioRow(LATER)],
    });
    expect((await playAs(app, kara)).statusCode).toBe(200);
    expect((await playAs(app, ada)).statusCode).toBe(200);
    await vi.waitFor(async () => expect(await pickOf(app, kara)).toBe(PICK));
    await vi.waitFor(async () => expect(await pickOf(app, ada)).toBe(PICK));

    const stepped = await app.inject({
      method: 'POST',
      url: '/api/sessions/this/commands',
      headers: kara,
      payload: told({ type: 'next' }),
    });
    expect(stepped.statusCode).toBe(200);
    expect(stepped.json<CommandsAnswer>().session.queues.music.current?.ref.id).toBe(PICK);
    await vi.waitFor(async () => expect(await pickOf(app, kara)).toBe(LATER));
    expect(await pickOf(app, ada)).toBe(PICK);
  });
});
