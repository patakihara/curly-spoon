/**
 * Test-only: listening sessions and their queues through the real server. The library index holds the
 * recorded album (its fourteen tracks), a track of the second recorded album, the recorded
 * four-file book, the recorded serial show (its four episodes, ordered by its recorded feed) and
 * the second recorded show.
 * Audiobookshelf answers from the recordings of that book (its chapters, its direct-play session,
 * a sync, a close and a progress read), of one episode played and its file, and of what the user
 * has finished; Jellyfin from the recordings of the album and its first track played, and of
 * Instant Mix for the album's last track. Replay matches a call by method, path and query; a test
 * may slow an upstream path down. Autoplay works its picks out in the background, so a test
 * waits for them in the store.
 */
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  CommandsAnswer,
  MediaRef,
  PlaybackPlan,
  ProgressAnswer,
  SessionView,
} from '@auralis/schema';
import { type FastifyInstance } from 'fastify';
import { afterEach, expect, vi } from 'vitest';
import { AbsClient } from '../audiobookshelf/client.js';
import { itemSummarySchema } from '../audiobookshelf/schemas.js';
import type { Told } from './commands.js';
import { type FetchLike } from './fetch.js';
import { type Recording, recordingSchema } from './recording.js';
import { replayFetch, standInsBeside } from './replay.js';
import { PLACEHOLDER_ORIGIN } from './scrub.js';
import { parseFeed } from '../feed/client.js';
import { indexQueryResultSchema } from '../jellyfin/schemas.js';
import { buildApp } from '../../app.js';
import { absTree, albumRow, orderingFromFeed, trackRows } from '../../libraryIndex/rows.js';
import { applyTree, emptyCounts } from '../../libraryIndex/store.js';
import { openDatabase, type Db } from '../../store/connection.js';
import { createDevice } from '../../store/devices.js';
import { openSession, saveSession, type SessionValue } from '../../store/listening.js';
import { createSession } from '../../store/sessions.js';
import { saveLink } from '../../store/upstreamLinks.js';
import { upsertUser } from '../../store/users.js';

const adapters = join(dirname(fileURLToPath(import.meta.url)), '..');
const recording = (upstream: string, call: string) =>
  recordingSchema.parse(
    JSON.parse(readFileSync(join(adapters, upstream, 'recordings', `${call}.json`), 'utf8')),
  );
export const json = (r: Recording) => (r.response.body as { json: unknown }).json;

export const abs = (call: string) => recording('audiobookshelf', call);
export const jf = (call: string) => recording('jellyfin', call);

export const albumTracks = indexQueryResultSchema.parse(json(jf('index-album-tracks-1'))).Items;
export const otherTracks = indexQueryResultSchema.parse(json(jf('index-album-tracks-2'))).Items;
const albumsPage = jf('jf-library-albums-1');
const musicLibrary = albumsPage.request.query.ParentId!;
const albumSummary = indexQueryResultSchema
  .parse(json(albumsPage))
  .Items.find((a) => a.Id === albumTracks[0]!.AlbumId)!;
export const book = itemSummarySchema.parse(json(abs('multi-detail')));
export const show = itemSummarySchema.parse(json(abs('index-show-1')));
const showFeed = parseFeed(
  (recording('feed', 'show-1-feed').response.body as { text: string }).text,
);
export const otherShow = itemSummarySchema.parse(json(abs('index-show-2')));
const otherFeed = parseFeed(
  (recording('feed', 'show-2-feed').response.body as { text: string }).text,
);
export const progressRead = json(abs('progress-read')) as {
  currentTime: number;
  lastUpdate: number;
};

export const ref = (source: MediaRef['source'], id: string): MediaRef => ({ source, id });
export const album = ref('jellyfin', albumSummary.Id);
export const tracks = albumTracks.map((t) => ref('jellyfin', t.Id));
export const lone = ref('jellyfin', otherTracks[0]!.Id);
export const bookRef = ref('abs', book.id);
/** The serial show's second episode, the one recorded played, and the episode after it. */
const played = json(abs('episode-play')) as { episodeId: string };
export const episode = ref('abs', played.episodeId);
export const nextEpisode = ref('abs', 'fef398e0-ce0f-48ad-86fe-9b45c96c1911');
/** The first track of the recorded Instant Mix for the album's last track that is not that track. */
export const mixPick = tracks[11]!;
/** The recorded mix’s first track from outside the album: autoplay’s pick while the album is queued. */
export const mixed = ref(
  'jellyfin',
  indexQueryResultSchema
    .parse(json(jf('jf-instant-mix')))
    .Items.find((t) => !tracks.some((own) => own.id === t.Id))!.Id,
);
/** The recorded book's chapters, from its recorded answer. */
export const chapters = (
  json(abs('multi-detail')) as {
    media: { chapters: { title: string; start: number; end: number }[] };
  }
).media.chapters;
export const bookChapters = chapters.length;

/** After the recorded progress read, so a position this device keeps now is the newer. */
export const NOW = progressRead.lastUpdate + 60_000;
const KEY = Buffer.alloc(32, 7);

const RECORDINGS = [
  // The book's chapters, read as `GET /api/items/{id}?expanded=1`, and a listen to it.
  abs('multi-detail'),
  abs('progress-play'),
  abs('progress-sync'),
  abs('progress-close'),
  abs('progress-read'),
  // A book the index does not hold, played.
  abs('item-play'),
  abs('session-close'),
  // An episode of the serial show played, its file, its show read, and what the user finished.
  abs('episode-play'),
  abs('episode-file'),
  abs('episode-close'),
  abs('index-show-1'),
  abs('me'),
  // The album and its first track, planned and played.
  jf('jf-album'),
  jf('jf-album-tracks'),
  jf('jf-track'),
  jf('jf-playing'),
  jf('jf-progress'),
  jf('jf-stopped'),
  jf('jf-instant-mix'),
];

let dirs: string[] = [];
let apps: FastifyInstance[] = [];
afterEach(async () => {
  await Promise.all(apps.map((app) => app.close()));
  apps = [];
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  dirs = [];
});

function indexed(db: Db): void {
  const counts = emptyCounts();
  applyTree(
    db,
    {
      top: albumRow(albumSummary, musicLibrary),
      children: trackRows(album.id, musicLibrary, albumTracks),
    },
    1,
    counts,
  );
  applyTree(
    db,
    {
      top: albumRow({ ...albumSummary, Id: otherTracks[0]!.AlbumId! }, musicLibrary),
      children: trackRows(otherTracks[0]!.AlbumId!, musicLibrary, otherTracks.slice(0, 1)),
    },
    1,
    counts,
  );
  applyTree(db, absTree(book), 1, counts);
  if (show.mediaType === 'podcast')
    applyTree(db, absTree(show, orderingFromFeed(show, showFeed)), 1, counts);
  if (otherShow.mediaType === 'podcast')
    applyTree(db, absTree(otherShow, orderingFromFeed(otherShow, otherFeed)), 1, counts);
}

/** kara on her phone and her laptop, and otto on his phone, each linked to both upstreams. */
function people(db: Db) {
  const bearer: Record<string, string> = {};
  const devices: Record<string, string> = {};
  const users: Record<string, string> = {};
  for (const [name, device] of [
    ['kara', 'phone'],
    ['kara', 'laptop'],
    ['otto', 'phone'],
  ] as const) {
    const user = upsertUser(db, { username: name, role: 'member' });
    users[name] = user.id;
    for (const service of ['abs', 'jellyfin'] as const) {
      saveLink(db, KEY, {
        userId: user.id,
        service,
        upstreamUserId: `${service}-${name}`,
        token: `${service}-token-${name}`,
        state: 'linked',
      });
    }
    const made = createDevice(db, { userId: user.id, kind: 'web', name: device });
    devices[`${name}-${device}`] = made.id;
    bearer[`${name}-${device}`] = createSession(db, {
      userId: user.id,
      deviceId: made.id,
      kind: 'bearer',
    }).token;
  }
  return { bearer, devices, users };
}

/** A command, sent when it was made unless it says when that was. */
type Timed = Told & { at?: number };

/** How the test server runs: upstream paths slowed down, and how long autoplay is waited for. */
interface Setup {
  /** Milliseconds each call whose path contains the key waits before it is answered. */
  slow?: Record<string, number>;
  autoplayWaitMs?: number;
  /** Recordings answered in place of the usual ones for the same call. */
  recordings?: Recording[];
  /** Auralis has an Audiobookshelf account of its own, for people without one. */
  household?: boolean;
}

/** The database the server keeps, for a test to read. */
export interface Store {
  db: Db;
}

async function appOn(
  db: Db,
  fetch: FetchLike,
  setup: Setup,
  logs: string[],
  clock: { now: number },
) {
  const app = await buildApp({
    webDistDir: null,
    db,
    now: () => clock.now,
    ...(setup.autoplayWaitMs === undefined
      ? {}
      : { playback: { autoplayWaitMs: setup.autoplayWaitMs } }),
    logger: {
      stream: {
        write: (line: string) => {
          const entry = JSON.parse(line) as { level: number; msg: string };
          if (entry.level >= 40) logs.push(entry.msg);
        },
      },
    },
    upstreams: {
      key: KEY,
      config: { absUrl: PLACEHOLDER_ORIGIN, jellyfinUrl: 'http://jellyfin.upstream.invalid' },
      fetch,
      ...(setup.household === true
        ? {
            household: {
              abs: new AbsClient({ baseUrl: PLACEHOLDER_ORIGIN, token: 'household', fetch }),
              jellyfin: null,
            },
          }
        : {}),
    },
  });
  apps.push(app);
  return app;
}

export async function server(setup: Setup = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'auralis-sessions-'));
  dirs.push(dir);
  const file = join(dir, 'auralis.db');
  const db = openDatabase(file);
  indexed(db);
  const { bearer, devices, users } = people(db);
  const clock = { now: NOW };
  const sent: string[] = [];
  /** What each call that carried a JSON body sent, by its method and path. */
  const bodies: { call: string; body: unknown }[] = [];
  const logs: string[] = [];
  /** Parts of upstream paths that answer 503 while they are here. */
  const down = new Set<string>();
  const replay = replayFetch([...RECORDINGS, ...(setup.recordings ?? [])], {
    readBytes: standInsBeside(adapters),
  });
  const fetch: FetchLike = async (url, init) => {
    const path = new URL(url).pathname;
    const made = `${init?.method ?? 'GET'} ${path}`;
    sent.push(made);
    if (typeof init?.body === 'string') {
      bodies.push({ call: made, body: JSON.parse(init.body) as unknown });
    }
    const slow = Object.entries(setup.slow ?? {}).find(([part]) => path.includes(part));
    if (slow !== undefined) await new Promise((r) => setTimeout(r, slow[1]));
    if ([...down].some((part) => path.includes(part))) return new Response('', { status: 503 });
    return replay(url, init);
  };
  let app = await appOn(db, fetch, setup, logs, clock);

  const call = (
    who: string,
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    url: string,
    payload?: object,
  ) =>
    app.inject({
      method,
      url,
      headers: { authorization: `Bearer ${bearer[who] ?? ''}` },
      ...(payload === undefined ? {} : { payload }),
    });
  const get = (who: string, url: string, headers: Record<string, string>) =>
    app.inject({
      method: 'GET',
      url,
      headers: { ...headers, authorization: `Bearer ${bearer[who] ?? ''}` },
    });
  const ok = async <T>(res: Promise<{ statusCode: number; body: string; json(): unknown }>) => {
    const answer = await res;
    expect(answer.statusCode, answer.body).toBe(200);
    return answer.json() as T;
  };
  const session = (who: string) => ok<SessionView>(call(who, 'GET', '/api/sessions/this'));
  const queue = async (who: string, type: 'music' | 'spoken') => (await session(who)).queues[type];
  /** Sends commands as they happen: each made now, with an id of its own. */
  const send = (who: string, commands: Timed[], extra: { rev?: number } = {}) =>
    call(who, 'POST', '/api/sessions/this/commands', {
      ...extra,
      sentAt: clock.now,
      commands: commands.map((command) => ({ id: randomUUID(), at: clock.now, ...command })),
    });
  /** The session after commands that all apply. */
  const tell = async (who: string, ...commands: Timed[]) => {
    const { session: after, results } = await ok<CommandsAnswer>(send(who, commands));
    expect(results.map(({ outcome }) => outcome)).toEqual(commands.map(() => 'applied'));
    return after;
  };
  const put = (
    who: string,
    ref: MediaRef,
    how: 'now' | 'next' | 'end' | 'default',
    extra: { rev?: number } = {},
  ) => send(who, [{ type: 'add', refs: [{ ref }], how }], extra);
  const stepped = (who: string, direction: 'next' | 'back') => tell(who, { type: direction });
  const play = (who: string, item: MediaRef) =>
    ok<PlaybackPlan>(call(who, 'POST', '/api/play', { ref: item }));
  const stored = (who: string) => {
    const [name] = who.split('-') as [string];
    return openSession(db, users[name]!, devices[who]!)!;
  };
  /** Saves a change no route here makes yet to `who`'s session. */
  const change = (who: string, to: (value: SessionValue) => SessionValue) => {
    const from = stored(who);
    saveSession(db, from.userId, from.deviceId, from.rev, to(from), NOW);
  };
  /** Waits for autoplay, worked out in the background, to have a music pick for `who`. */
  const autoplayed = (who: string) =>
    vi.waitFor(() => expect(stored(who).autoplay.music?.picks[0]).toBeTruthy());

  /** A new app on the same database file, as after a restart. */
  const restart = async () => {
    await app.close();
    db.close();
    const reopened = openDatabase(file);
    app = await appOn(reopened, fetch, setup, logs, clock);
  };
  /** Reports `position` seconds into the play `playId`, as report number `seq`. */
  const progress = (who: string, playId: string, seq: number, position: number) =>
    ok<ProgressAnswer>(
      call(who, 'POST', '/api/progress', { playId, seq, position, listened: 1, paused: false }),
    );
  const store: Store = { db };
  return Object.assign(store, {
    clock,
    sent,
    bodies,
    logs,
    down,
    call,
    get,
    ok,
    session,
    queue,
    send,
    tell,
    put,
    stepped,
    play,
    progress,
    stored,
    change,
    autoplayed,
    restart,
  });
}

export const refs = (items: { ref: MediaRef }[]) => items.map((i) => i.ref);
