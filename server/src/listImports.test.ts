/**
 * Importing a public Spotify playlist as a music list, through the real lists routes: the recorded
 * playlist (All Out 80s, 150 tracks) read from its recorded Spotify answers, each track searched in
 * its recorded YouTube Music answers, both on fake clocks so the 1 s and 2 s gaps take no time.
 */
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ListDetail, type MediaRef, SpotifyFileImport } from '@auralis/schema';
import { type FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type Recording, recordingSchema } from './adapters/http/recording.js';
import { told } from './adapters/http/commands.js';
import { index, listsServer, refused } from './adapters/http/listsServer.js';
import {
  MISSING_PLAYLIST,
  RECORDED_PLAYLIST,
  replayedSpotify,
  replayedYtMusic,
} from './adapters/record-spotify.js';
import { SpotifyError, type SpotifyEntry } from './adapters/spotify/client.js';
import type { SpotifyTrack } from './adapters/spotify/schemas.js';
import type { YtSong } from './adapters/ytmusic/client.js';
import type { SpotifyReader } from './lists/import/job.js';
import { type SongSource } from './music/catalogue.js';
import { Music } from './music/index.js';
import { GIVEN_EVERY, SPOTIFY_REST_MS } from './lists/import/job.js';
import { importOf } from './lists/import/state.js';
import { type IndexRow } from './libraryIndex/rows.js';
import { applyRow, emptyCounts } from './libraryIndex/store.js';
import { resolveEntries } from './music/import/resolve.js';
import { queued } from './queues/engine.js';
import { openDatabase, type Db } from './store/connection.js';
import { openSession } from './store/listening.js';

const adapters = join(dirname(fileURLToPath(import.meta.url)), 'adapters');
const read = (dir: string): Recording[] =>
  readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => recordingSchema.parse(JSON.parse(readFileSync(join(dir, f), 'utf8'))));
const spotifyRecordings = read(join(adapters, 'spotify', 'recordings'));
const ytRecordings = read(join(adapters, 'spotify', 'recordings', 'ytmusic'));

const LINK = `https://open.spotify.com/playlist/${RECORDED_PLAYLIST}?si=abc`;

/** What resolving the recorded playlist gives, worked out apart from the job: songs and the rest. */
async function expected() {
  const db = openDatabase(':memory:');
  const spotify = replayedSpotify(spotifyRecordings);
  const yt = replayedYtMusic(ytRecordings);
  const playlist = await spotify.playlist(RECORDED_PLAYLIST);
  const songs: MediaRef[] = [];
  const unmatched: number[] = [];
  const deps = {
    db,
    clock: { now: () => 1_000 },
    track: (id: string) => spotify.track(id),
    search: (q: string) => (searches++, yt.search(q)),
  };
  let searches = 0;
  for await (const r of resolveEntries(deps, playlist.entries)) {
    if (r.song === null) unmatched.push(r.position);
    else if (!songs.some((s) => s.id === r.song.id)) songs.push(r.song);
  }
  db.close();
  return { name: playlist.name, total: playlist.entries.length, songs, unmatched, searches };
}
const want = await expected();

/** A gate searches wait at once `held` is set, until it is opened. */
function gate() {
  let open: (() => void) | null = null;
  let wait: Promise<void> | null = null;
  return {
    hold() {
      wait = new Promise<void>((resolve) => {
        open = resolve;
      });
    },
    open() {
      open?.();
      wait = null;
    },
    passed: () => wait ?? Promise.resolve(),
  };
}

/** The recorded Spotify and YouTube Music, counting every call each is asked. */
function upstreams(spotify: SpotifyReader = replayedSpotify(spotifyRecordings)) {
  const yt = replayedYtMusic(ytRecordings);
  const calls = { spotify: 0, searches: 0 };
  const g = gate();
  /** Searches done before the gate holds, then each waits for it. */
  let holdAfter = Number.POSITIVE_INFINITY;
  const reader: SpotifyReader = {
    playlistHeader: (id) => (calls.spotify++, spotify.playlistHeader(id)),
    playlist: (id) => (calls.spotify++, spotify.playlist(id)),
    track: (id) => (calls.spotify++, spotify.track(id)),
  };
  let at = 0;
  const search = async (q: string): Promise<YtSong[]> => {
    calls.searches++;
    if (calls.searches > holdAfter) await g.passed();
    return yt.search(q);
  };
  releases.push(() => g.open());
  return {
    calls,
    holdAfter(n: number) {
      holdAfter = n;
      g.hold();
    },
    release: () => g.open(),
    options: {
      spotify: reader,
      search,
      available: () => true,
      clock: {
        now: () => at,
        sleep: async (ms: number) => {
          at += ms;
        },
      },
    },
  };
}

/** Opens every gate, so no import is left waiting when its app closes. */
const releases: (() => void)[] = [];
let apps: FastifyInstance[] = [];
let db: Db;
beforeEach(() => {
  db = openDatabase(':memory:');
  index(db);
});
afterEach(async () => {
  releases.splice(0).forEach((release) => release());
  await Promise.all(apps.map((app) => app.close()));
  apps = [];
  db.close();
});

async function server(
  u = upstreams(),
  options: Omit<NonNullable<Parameters<typeof listsServer>[1]>, 'spotifyImport'> = {},
) {
  const s = await listsServer(db, { ...options, spotifyImport: u.options });
  apps.push(s.app);
  return { ...s, u };
}
type Server = Awaited<ReturnType<typeof server>>;

const importIt = async (s: Server, from = LINK, name = 'kara') =>
  s.call('POST', '/lists/import', { from }, name);

/** The list once its import is no longer running, asking again between turns of the job. */
async function finished(s: Server, id: string, name = 'kara'): Promise<ListDetail> {
  for (let n = 0; n < 10_000; n++) {
    const list = await s.detail(id, name);
    if (list.import?.state === 'done' || list.import?.state === 'stopped') return list;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error('the import never finished');
}

/** The list once at least `n` places are handled. */
async function handled(s: Server, id: string, n: number): Promise<ListDetail> {
  for (let i = 0; i < 10_000; i++) {
    const list = await s.detail(id);
    if ((list.import?.done ?? 0) >= n) return list;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error(`the import never handled ${n}`);
}

describe('[M3.spotify] importing a public Spotify playlist', { timeout: 30_000 }, () => {
  it('answers at once with the music list, named as the playlist, its import reading', async () => {
    const s = await server();
    s.u.holdAfter(0);
    const answer = await importIt(s);
    const list = s.ok(answer, ListDetail);
    expect(list).toMatchObject({ kind: 'music', name: want.name, items: [] });
    expect(list.import).toMatchObject({ source: 'spotify', state: 'reading', done: 0 });
    s.u.release();
  });

  it('fills the list in Spotify’s order as tracks match, and reports where it stands', async () => {
    const s = await server();
    s.u.holdAfter(20);
    const { id } = s.ok(await importIt(s), ListDetail);
    const midway = await handled(s, id, 10);
    expect(midway.import).toMatchObject({ state: 'matching', total: want.total });
    const done = midway.import!.done;
    expect(s.refs(midway.items)).toEqual(want.songs.slice(0, midway.items.length));
    expect(midway.items.length).toBeLessThanOrEqual(done);
    s.u.release();
    const list = await finished(s, id);
    expect(s.refs(list.items)).toEqual(want.songs);
    expect(list.import).toMatchObject({ state: 'done', done: want.total, total: want.total });
    expect(list.import!.unmatched.map((u) => u.position)).toEqual(want.unmatched);
    expect(want.unmatched.length).toBe(5);
    for (const u of list.import!.unmatched) {
      expect(u.reason).toBe('noMatch');
      expect(u.title).not.toBeNull();
      expect(u.artists.length).toBeGreaterThan(0);
    }
    expect(list.items.length + list.import!.unmatched.length + list.import!.duplicates).toBe(
      want.total,
    );
  });

  it('goes on after a restart from where it was, ending with each song once', async () => {
    const first = await server();
    first.u.holdAfter(30);
    const { id } = first.ok(await importIt(first), ListDetail);
    await handled(first, id, 20);
    const closing = first.app.close();
    // The job is told to stop while its search is held, so it stops after that place.
    await new Promise((resolve) => setTimeout(resolve, 20));
    first.u.release();
    await closing;
    expect(importOf(db, id)).toMatchObject({ state: 'matching' });
    apps = apps.filter((a) => a !== first.app);

    const second = await server();
    const list = await finished(second, id);
    expect(second.refs(list.items)).toEqual(want.songs);
    expect(list.import).toMatchObject({ state: 'done', done: want.total });
    // The places handled before the restart were not searched again.
    expect(second.u.calls.searches).toBeLessThanOrEqual(want.searches - 20);
  });

  it('after a restart, goes on by track, not by place, when the playlist’s order changed', async () => {
    const first = await server();
    first.u.holdAfter(30);
    const { id } = first.ok(await importIt(first), ListDetail);
    await handled(first, id, 20);
    const closing = first.app.close();
    // The job is told to stop while its search is held, so it stops after that place.
    await new Promise((resolve) => setTimeout(resolve, 20));
    first.u.release();
    await closing;
    expect(importOf(db, id)).toMatchObject({ state: 'matching' });
    apps = apps.filter((a) => a !== first.app);

    // Spotify's order now opens with a track from further on, every other place one later.
    const real = replayedSpotify(spotifyRecordings);
    const moved: SpotifyReader = {
      playlistHeader: (pid) => real.playlistHeader(pid),
      track: (tid) => real.track(tid),
      playlist: async (pid) => {
        const p = await real.playlist(pid);
        const order = [p.entries[140]!, ...p.entries.filter((_, n) => n !== 140)];
        return { ...p, entries: order.map((e, position) => ({ ...e, position })) };
      },
    };
    const second = await server(upstreams(moved));
    const list = await finished(second, id);
    expect(list.import).toMatchObject({ state: 'done', done: want.total });
    const ids = second.refs(list.items).map((r) => r.id);
    expect(new Set(ids)).toEqual(new Set(want.songs.map((r) => r.id)));
    expect(ids).toHaveLength(want.songs.length);
  });

  it('runs a second import behind the first, never both at once', async () => {
    const s = await server();
    s.u.holdAfter(5);
    const kara = s.ok(await importIt(s), ListDetail);
    await handled(s, kara.id, 3);
    const otto = s.ok(await importIt(s, LINK, 'otto'), ListDetail);
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect((await s.detail(otto.id, 'otto')).import).toMatchObject({ state: 'reading', done: 0 });
    s.u.release();
    await finished(s, kara.id);
    const ottos = await finished(s, otto.id, 'otto');
    expect(s.refs(ottos.items)).toEqual(want.songs);
  });

  it('a list deleted while it imports stops its import before the next track', async () => {
    const s = await server();
    s.u.holdAfter(6);
    const { id } = s.ok(await importIt(s), ListDetail);
    await handled(s, id, 3);
    expect((await s.call('DELETE', `/lists/${id}`)).status).toBe(200);
    const asked = { ...s.u.calls };
    s.u.release();
    // Once nothing more is asked for 100 ms, the job is over.
    for (let last = -1; last !== s.u.calls.spotify + s.u.calls.searches;) {
      last = s.u.calls.spotify + s.u.calls.searches;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    // Only the track under way was finished: its search held, and perhaps its ISRC's.
    expect(s.u.calls.searches - asked.searches).toBeLessThanOrEqual(1);
    expect(s.u.calls.spotify).toBe(asked.spotify);
  });

  it('refuses a second import of the same playlist while the first runs: 409 importing', async () => {
    const s = await server();
    s.u.holdAfter(1);
    const { id } = s.ok(await importIt(s), ListDetail);
    expect(await importIt(s)).toEqual(refused(409, 'importing'));
    expect(await s.call('POST', `/lists/${id}/import`)).toEqual(refused(409, 'importing'));
    expect(await s.call('PUT', `/lists/${id}/items`, { refs: [] })).toEqual(
      refused(409, 'importing'),
    );
    s.u.release();
    await finished(s, id);
  });

  it('re-importing replaces the songs with Spotify’s order, keeping the list’s id and name', async () => {
    const s = await server();
    const { id } = s.ok(await importIt(s), ListDetail);
    await finished(s, id);
    await s.call('PATCH', `/lists/${id}`, { name: 'My 80s' });
    await s.call('PUT', `/lists/${id}/items`, { refs: want.songs.slice(0, 3).reverse() });

    const again = s.ok(await s.call('POST', `/lists/${id}/import`), ListDetail);
    expect(again).toMatchObject({ id, name: 'My 80s', items: [] });
    expect(again.import).toMatchObject({ state: 'reading', done: 0, unmatched: [] });
    const list = await finished(s, id);
    expect(list).toMatchObject({ id, name: 'My 80s' });
    expect(s.refs(list.items)).toEqual(want.songs);

    // Pasting the link again is the same re-import of the same list.
    const pasted = s.ok(await importIt(s), ListDetail);
    expect(pasted.id).toBe(id);
    await finished(s, id);
    expect((await s.lists()).filter((l) => l.kind === 'music')).toHaveLength(1);
  });

  /** What this device's music queue plays and holds, by where each song is in Spotify's order. */
  const queue = (s: Server, device = 'kara') => {
    const { music } = openSession(db, s.users.kara!, s.devices[device]!)!.queues;
    return [music.current, ...queued(music)].flatMap((item) =>
      item === null ? [] : [want.songs.findIndex(({ id }) => id === item.ref.id)],
    );
  };
  const revOf = (s: Server) => openSession(db, s.users.kara!, s.devices.kara!)!.rev;
  const upTo = (n: number, from = 0) => Array.from({ length: n - from }, (_, at) => from + at);
  const play = async (s: Server, id: string, start?: MediaRef) => {
    const body = start === undefined ? {} : { start };
    expect((await s.call('POST', `/lists/${id}/play`, body)).status).toBe(200);
  };

  it('[M2.layers/e] a queue playing the list is given its songs as they come, some at a time, all by the end', async () => {
    const s = await server();
    s.u.holdAfter(6);
    const { id } = s.ok(await importIt(s), ListDetail);
    const { length } = (await handled(s, id, 5)).items;
    await play(s, id, want.songs[2]);
    expect(queue(s)).toEqual(upTo(length, 2));
    const before = revOf(s);
    s.u.release();
    await finished(s, id);
    expect(queue(s)).toEqual(upTo(want.songs.length, 2));
    const left = want.songs.length - length;
    expect(revOf(s) - before).toBeLessThanOrEqual(Math.ceil(left / GIVEN_EVERY));
    expect(revOf(s) - before).toBeGreaterThan(2);
  });

  it('[M2.layers/e] a queue is given the songs found before a restart too, and those found before a stop', async () => {
    const first = await server();
    first.u.holdAfter(6);
    const { id } = first.ok(await importIt(first), ListDetail);
    await handled(first, id, 5);
    await play(first, id);
    first.u.release();
    first.u.holdAfter(36);
    await handled(first, id, 30);
    const closing = first.app.close();
    await new Promise((resolve) => setTimeout(resolve, 20));
    first.u.release();
    await closing;
    apps = apps.filter((a) => a !== first.app);
    expect(queue(first).length).toBeLessThan((importOf(db, id)?.done ?? 0) - 1);

    const real = replayedSpotify(spotifyRecordings);
    let read = 0;
    const flaky: SpotifyReader = {
      playlistHeader: (one) => real.playlistHeader(one),
      playlist: (one) => real.playlist(one),
      track: async (one) => {
        if (++read > 5) throw new SpotifyError('spotify_unavailable', 503);
        return real.track(one);
      },
    };
    const second = await server(upstreams(flaky));
    const { items } = await finished(second, id);
    expect(queue(first)).toEqual(upTo(items.length));
  });

  it('[M2.layers/e] running again, it takes a song out of the queue only once it has ended without it', async () => {
    const s = await server();
    const { id } = s.ok(await importIt(s), ListDetail);
    await finished(s, id);
    const gone: MediaRef = { source: 'ytmusic', id: want.songs[0]!.id };
    db.prepare(
      "INSERT INTO streamed_tracks SELECT 'gone', title, artists, album, duration, art_url, seen_at FROM streamed_tracks WHERE id = ?",
    ).run(gone.id);
    const own = { ...gone, id: 'gone' };
    await s.call('PUT', `/lists/${id}/items`, { refs: [...want.songs.slice(0, 40), own] });
    await play(s, id, want.songs[1]);
    await s.call('POST', '/sessions/this/commands', told({ type: 'repeat', mode: 'queue' }));
    expect(queue(s)).toEqual([...upTo(40, 1), -1]);

    const { searches } = s.u.calls;
    s.u.holdAfter(searches + 5);
    s.ok(await s.call('POST', `/lists/${id}/import`), ListDetail);
    await handled(s, id, 3);
    expect(queue(s)).toEqual([...upTo(40, 1), -1]);
    // What plays meanwhile comes round again, found yet or not.
    await s.call(
      'POST',
      '/sessions/this/commands',
      told(...upTo(30).map(() => ({ type: 'next' as const }))),
    );
    expect(queue(s)).toEqual([...upTo(40, 31), -1, ...upTo(31, 1)]);
    // Played meanwhile, it plays what was found, then the rest of what it had.
    expect((await s.call('POST', `/lists/${id}/play`, {}, 'kara-phone')).status).toBe(200);
    expect(queue(s, 'kara-phone')).toEqual([...upTo(40), -1]);
    s.u.release();
    await finished(s, id);
    const all = want.songs.length;
    expect(queue(s)).toEqual([...upTo(all, 31), ...upTo(31, 1)]);
    expect(queue(s, 'kara-phone')).toEqual(upTo(all));
    expect(importOf(db, id)).toMatchObject({ waiting: [], replaced: [] });
  });

  it('[M2.layers/e] set by hand while stopped, the list is all its queue has', async () => {
    const s = await server();
    const { id } = s.ok(await importIt(s), ListDetail);
    await finished(s, id);
    await play(s, id);
    db.prepare("UPDATE list_imports SET state = 'stopped', replaced = ? WHERE list_id = ?").run(
      JSON.stringify(want.songs),
      id,
    );
    await s.call('PUT', `/lists/${id}/items`, { refs: want.songs.slice(0, 5) });
    expect(queue(s)).toEqual(upTo(5));
    expect(importOf(db, id)).toMatchObject({ replaced: [] });
  });

  it('reports places past the most a list holds as listFull, reading none of them', async () => {
    const entries: SpotifyEntry[] = Array.from({ length: 1002 }, (_, position) => ({
      position,
      kind: 'notASong' as const,
      uri: `spotify:episode:${String(position).padStart(22, '0')}`,
    }));
    const standIn: SpotifyReader = {
      playlistHeader: async () => ({ name: 'Long', cover: null }),
      playlist: async (id) => ({ id, name: 'Long', cover: null, length: 1002, entries }),
      track: async () => {
        throw new Error('no track is read');
      },
    };
    const s = await server(upstreams(standIn));
    const { id } = s.ok(await importIt(s), ListDetail);
    const list = await finished(s, id);
    expect(list.import).toMatchObject({ state: 'done', done: 1002, total: 1002 });
    const reasons = list.import!.unmatched.map((u) => u.reason);
    expect(reasons.filter((r) => r === 'notASong')).toHaveLength(1000);
    expect(list.import!.unmatched.slice(1000)).toMatchObject([
      { position: 1000, reason: 'listFull' },
      { position: 1001, reason: 'listFull' },
    ]);
  });

  it('stops, never fails, when Spotify keeps refusing, and runs again from where it stopped', async () => {
    const real = replayedSpotify(spotifyRecordings);
    let read = 0;
    let refusing = true;
    const flaky: SpotifyReader = {
      playlistHeader: (id) => real.playlistHeader(id),
      playlist: (id) => real.playlist(id),
      track: async (id) => {
        if (refusing && ++read > 30) throw new SpotifyError('spotify_unavailable', 503);
        return real.track(id);
      },
    };
    const s = await server(upstreams(flaky));
    const { id } = s.ok(await importIt(s), ListDetail);
    const stopped = await finished(s, id);
    expect(stopped.import).toMatchObject({ state: 'stopped', stopped: 'spotify_unavailable' });
    const kept = stopped.items.length;
    expect(kept).toBeGreaterThan(20);
    const searched = s.u.calls.searches;
    refusing = false;
    const again = s.ok(await s.call('POST', `/lists/${id}/import`), ListDetail);
    expect(again.items).toHaveLength(kept);
    expect(again.import).toMatchObject({ state: 'reading', done: stopped.import!.done });
    const list = await finished(s, id);
    expect(list.import).toMatchObject({ state: 'done', stopped: null, done: want.total });
    expect(s.refs(list.items)).toEqual(want.songs);
    expect(list.import!.unmatched.map((u) => u.position)).toEqual(want.unmatched);
    // The places handled before the stop were not searched again.
    expect(searched).toBeGreaterThan(0);
    expect(s.u.calls.searches).toBe(want.searches);
  });

  it('a playlist that is gone is 404 playlist_not_found, and no list is made', async () => {
    const s = await server();
    expect(await importIt(s, `spotify:playlist:${MISSING_PLAYLIST}`)).toEqual(
      refused(404, 'playlist_not_found'),
    );
    expect((await s.lists()).filter((l) => l.kind === 'music')).toEqual([]);
  });

  it('a link that names no Spotify playlist is 400 not_a_spotify_playlist', async () => {
    const s = await server();
    expect(await importIt(s, 'https://open.spotify.com/album/4aawyAB9vmqN3uQ7FjRGTy')).toEqual(
      refused(400, 'not_a_spotify_playlist'),
    );
    expect(s.u.calls.spotify).toBe(0);
  });

  it('is off while YouTube Music streaming is: 409 medium_unavailable', async () => {
    const u = upstreams();
    const s = await server({ ...u, options: { ...u.options, available: () => false } });
    expect(await importIt(s)).toEqual(refused(409, 'medium_unavailable'));
    expect(u.calls).toEqual({ spotify: 0, searches: 0 });
  });

  it('asks nothing upstream at start', async () => {
    const s = await server();
    await s.app.ready();
    await s.lists();
    expect(s.u.calls).toEqual({ spotify: 0, searches: 0 });
  });

  it('a list never imported shows no import', async () => {
    const s = await server();
    const list = await s.create({ kind: 'music', name: 'Mine' });
    expect(list.import).toBeNull();
  });
});

/** YouTube Music's own search as the server wires it: the import given no search of its own. */
describe(
  '[M3.spotify] an import searching through YouTube Music’s song search',
  { timeout: 30_000 },
  () => {
    const dirs: string[] = [];
    afterEach(() => {
      for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
    });

    /** The server with `music` built over `client`, its search given up after `limitMs`. */
    async function wired(client: SongSource, limitMs: number) {
      const dataDir = mkdtempSync(join(tmpdir(), 'auralis-list-imports-'));
      dirs.push(dataDir);
      const music = new Music({
        db,
        log: { warn: () => undefined, error: () => undefined },
        now: () => 1_000,
        dataDir,
        capBytes: 1024,
        imagePath: '/opt/yt-dlp/2026.10.26/yt-dlp',
        streamFetch: () => Promise.reject(new Error('no stream host')),
        canary: async () => ({ passed: false, reason: 'unavailable', ms: 1 }),
        client,
        searchLimitMs: limitMs,
      });
      music.prepare();
      const u = upstreams();
      const s = await listsServer(db, {
        music,
        spotifyImport: { spotify: u.options.spotify, clock: u.options.clock },
      });
      apps.push(s.app);
      return { ...s, u };
    }

    it('stops as medium_unavailable when YouTube Music fails, keeping no track as unmatched', async () => {
      const yt = replayedYtMusic(ytRecordings);
      let failing = true;
      const client: SongSource = {
        search: async (q) => {
          if (failing) throw new Error('YouTube Music answered 503');
          return yt.search(q);
        },
        radio: async () => [],
      };
      const s = await wired(client, 1_000);
      const { id } = s.ok(await s.call('POST', '/lists/import', { from: LINK }), ListDetail);
      const stopped = await finished(s, id);
      expect(stopped.import).toMatchObject({ state: 'stopped', stopped: 'medium_unavailable' });
      expect(stopped.import!.unmatched).toEqual([]);
      expect(db.prepare('SELECT COUNT(*) AS n FROM spotify_matches').get()).toEqual({ n: 0 });

      failing = false;
      s.ok(await s.call('POST', `/lists/${id}/import`), ListDetail);
      const list = await finished(s, id);
      expect(list.import).toMatchObject({ state: 'done', stopped: null });
      expect(s.refs(list.items)).toEqual(want.songs);
    });

    it('waits for a slow answer past the search route’s limit, one search at a time', async () => {
      const yt = replayedYtMusic(ytRecordings);
      let asking = 0;
      let most = 0;
      const client: SongSource = {
        search: async (q) => {
          most = Math.max(most, ++asking);
          await new Promise((resolve) => setTimeout(resolve, 3));
          asking--;
          return yt.search(q);
        },
        radio: async () => [],
      };
      const s = await wired(client, 1);
      const { id } = s.ok(await s.call('POST', '/lists/import', { from: LINK }), ListDetail);
      const list = await finished(s, id);
      expect(list.import).toMatchObject({ state: 'done' });
      expect(s.refs(list.items)).toEqual(want.songs);
      expect(most).toBe(1);
    });
  },
);

/** The recorded playlist's tracks: the ids, and what Spotify's metadata names, an export file is built of. */
const recorded = await (async () => {
  const spotify = replayedSpotify(spotifyRecordings);
  const { entries } = await spotify.playlist(RECORDED_PLAYLIST);
  const tracks: { uri: string; meta: SpotifyTrack }[] = [];
  for (const entry of entries.slice(0, 12)) {
    if (entry.kind !== 'track') throw new Error('not a track');
    tracks.push({ uri: entry.uri, meta: (await spotify.track(entry.id))! });
  }
  return tracks;
})();

/** One entry of Spotify's `Playlist1.json`, a track as the export writes it. */
const fileTrack = ({ uri, meta }: (typeof recorded)[number]) => ({
  track: {
    trackName: meta.title,
    artistName: meta.artists[0]!,
    albumName: meta.album,
    trackUri: uri,
  },
  episode: null,
  audiobook: null,
  localTrack: null,
  addedDate: '2024-05-01',
});
const fileEpisode = {
  track: null,
  episode: {
    episodeName: 'An episode',
    showName: 'A show',
    episodeUri: `spotify:episode:${'0'.repeat(22)}`,
  },
  audiobook: null,
  localTrack: null,
  addedDate: '2024-05-02',
};
const filePlaylist = (name: string, items: object[]) => ({
  name,
  lastModifiedDate: '2024-05-03',
  collaborators: [],
  items,
  numberOfFollowers: 0,
});

const sendFile = async (s: Server, playlists: object[], name = 'kara') =>
  s.ok(await s.call('POST', '/lists/import/spotify-file', { playlists }, name), SpotifyFileImport);

/** What a track is on YouTube Music, by the rules alone. */
const songAt = (n: number): MediaRef => want.songs[n]!;

const MUSIC_LIBRARY = '7e64e319657a9516ec78490da03edccb';
/** The person's own copy of a recorded track, in the index with its album. */
function ownTrack(
  id: string,
  { meta }: (typeof recorded)[number],
  { libraryId = MUSIC_LIBRARY, ...change }: Partial<IndexRow> & { album?: string } = {},
): MediaRef {
  const { album = meta.album!, ...fields } = change;
  const row: IndexRow = {
    source: 'jellyfin',
    id,
    kind: 'track',
    parentId: `album-of-${id}`,
    libraryId,
    title: meta.title,
    creators: meta.artists.map((name) => ({ name, role: 'artist' })),
    series: [],
    genres: [],
    position: 1,
    disc: null,
    duration: meta.durationMs / 1000,
    year: null,
    publishedAt: null,
    upstreamVersion: null,
    ids: {},
    episodeOrder: null,
    hasArt: false,
    hasLyrics: false,
    ...fields,
  };
  const albumRow: IndexRow = { ...row, id: row.parentId!, kind: 'album', parentId: null };
  applyRow(db, { ...albumRow, title: album, creators: [] }, 1, emptyCounts());
  applyRow(db, row, 1, emptyCounts());
  return { source: 'jellyfin', id };
}

/** The recorded Spotify, its tracks answered by `track`, its playlists never asked. */
const tracksOnly = (track: SpotifyReader['track']): SpotifyReader => ({
  playlistHeader: () => Promise.reject(new Error('a file import reads no playlist')),
  playlist: () => Promise.reject(new Error('a file import reads no playlist')),
  track,
});
const metadata = async (id: string) =>
  recorded.find((t) => t.uri === `spotify:track:${id}`)?.meta ?? null;
const viewsRecording = recordingSchema.parse(
  JSON.parse(readFileSync(join(adapters, 'jellyfin', 'recordings', 'jf-user-views.json'), 'utf8')),
);

describe('[M3.spotifyfile] importing Spotify’s account data export', { timeout: 30_000 }, () => {
  it('[M3.spotifyfile/a] makes one music list per playlist that holds songs, each in its order, and none for one of episodes alone', async () => {
    const s = await server();
    const [a, b, c, d] = recorded.map(fileTrack);
    const answer = await sendFile(s, [
      filePlaylist('Evening', [a!, fileEpisode, c!, b!]),
      filePlaylist('Talks', [fileEpisode]),
      filePlaylist('Nothing', []),
      filePlaylist('Morning', [d!, a!]),
    ]);
    expect(answer.lists.map((l) => [l.kind, l.name, l.importedFrom])).toEqual([
      ['music', 'Evening', 'spotify'],
      ['music', 'Morning', 'spotify'],
    ]);
    expect(answer.skipped).toEqual([
      { name: 'Talks', reason: 'noSongs' },
      { name: 'Nothing', reason: 'noSongs' },
    ]);
    const evening = await finished(s, answer.lists[0]!.id);
    const morning = await finished(s, answer.lists[1]!.id);
    expect(s.refs(evening.items)).toEqual([songAt(0), songAt(2), songAt(1)]);
    expect(evening.import).toMatchObject({ state: 'done', done: 4, total: 4, duplicates: 0 });
    expect(evening.import!.unmatched).toMatchObject([{ position: 1, reason: 'notASong' }]);
    expect(s.refs(morning.items)).toEqual([songAt(3), songAt(0)]);
    expect((await s.lists()).filter((l) => l.kind === 'music')).toHaveLength(2);
  });

  it('[M3.spotifyfile/a] asks Spotify for no playlist', async () => {
    const s = await server(upstreams(tracksOnly(metadata)));
    const { lists } = await sendFile(s, [filePlaylist('Evening', [fileTrack(recorded[0]!)])]);
    const list = await finished(s, lists[0]!.id);
    expect(s.refs(list.items)).toEqual([songAt(0)]);
    expect(s.u.calls.spotify).toBe(1);
  });

  it('[M3.spotifyfile/b] takes a song in the library as its Jellyfin track with no search, any other from YouTube Music, and requests nothing', async () => {
    const own = ownTrack('own-1', recorded[1]!);
    const s = await server(upstreams(), { householdJellyfin: true });
    const { lists } = await sendFile(s, [
      filePlaylist('Evening', recorded.slice(0, 2).map(fileTrack)),
      filePlaylist('Owned', [fileTrack(recorded[1]!)]),
    ]);
    const evening = await finished(s, lists[0]!.id);
    expect(s.refs(evening.items)).toEqual([songAt(0), own]);
    const searched = s.u.calls.searches;
    expect(s.refs((await finished(s, lists[1]!.id)).items)).toEqual([own]);
    expect(s.u.calls.searches).toBe(searched);
    const rows = (table: string) => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get();
    expect(rows('requests')).toEqual({ n: 0 });
    // The cache everyone shares holds the YouTube Music match alone.
    expect(rows('spotify_matches')).toEqual({ n: 1 });
  });

  it('[M3.spotifyfile/b] an import of a link takes the library’s songs too', async () => {
    const own = ownTrack('own-1', recorded[3]!);
    const s = await server(upstreams(), { householdJellyfin: true });
    const { id } = s.ok(await importIt(s), ListDetail);
    const list = await finished(s, id);
    expect(s.refs(list.items)).toEqual(want.songs.map((ref, n) => (n === 3 ? own : ref)));
    expect(s.u.calls.searches).toBeLessThan(want.searches);
  });

  it('[M3.spotifyfile/b] of several copies prefers the one on the same album, and takes none of another artist or length', async () => {
    const track = recorded[1]!;
    ownTrack('a-best-of', track, { album: 'Greatest Hits' });
    const same = ownTrack('b-album', track);
    ownTrack('c-cover', recorded[0]!, {
      album: 'Covers',
      creators: [{ name: 'Someone Else', role: 'artist' }],
    });
    ownTrack('d-long', recorded[0]!, { duration: 2_000 });
    const s = await server(upstreams(), { householdJellyfin: true });
    const { lists } = await sendFile(s, [
      filePlaylist('Evening', recorded.slice(0, 2).map(fileTrack)),
    ]);
    const list = await finished(s, lists[0]!.id);
    expect(s.refs(list.items)).toEqual([songAt(0), same]);
  });

  it('[M3.spotifyfile/b] takes no song in a Jellyfin library the person may not open', async () => {
    const own = ownTrack('own-1', recorded[0]!);
    ownTrack('hidden', recorded[1]!, { libraryId: 'someone-elses' });
    const s = await server(upstreams(), { views: viewsRecording });
    const { lists } = await sendFile(s, [
      filePlaylist('Evening', recorded.slice(0, 2).map(fileTrack)),
    ]);
    const list = await finished(s, lists[0]!.id);
    expect(s.refs(list.items)).toEqual([own, songAt(1)]);
  });

  it('[M3.spotifyfile/b] with YouTube Music streaming off, gives owned songs up to the first the library lacks, then stops, and goes on once it is back', async () => {
    const own = [0, 1, 3].map((n) => ownTrack(`own-${n}`, recorded[n]!));
    const u = upstreams();
    let on = false;
    const s = await server(
      { ...u, options: { ...u.options, available: () => on } },
      { householdJellyfin: true },
    );
    const { lists } = await sendFile(s, [
      filePlaylist('Owned', recorded.slice(0, 2).map(fileTrack)),
      filePlaylist('Mixed', recorded.slice(0, 4).map(fileTrack)),
    ]);
    const owned = await finished(s, lists[0]!.id);
    expect(owned.import).toMatchObject({ state: 'done' });
    expect(s.refs(owned.items)).toEqual(own.slice(0, 2));
    const mixed = await finished(s, lists[1]!.id);
    expect(mixed.import).toMatchObject({ state: 'stopped', stopped: 'medium_unavailable' });
    expect(s.refs(mixed.items)).toEqual(own.slice(0, 2));
    expect(u.calls.searches).toBe(0);

    on = true;
    s.ok(await s.call('POST', `/lists/${mixed.id}/import`), ListDetail);
    const list = await finished(s, mixed.id);
    expect(list.import).toMatchObject({ state: 'done', done: 4 });
    expect(s.refs(list.items)).toEqual([own[0], own[1], songAt(2), own[2]]);
  });

  it('[M3.spotifyfile/c] the same file again adds and changes no list, even one edited since', async () => {
    const s = await server();
    const file = [
      filePlaylist('Evening', recorded.slice(0, 3).map(fileTrack)),
      filePlaylist('Morning', recorded.slice(3, 5).map(fileTrack)),
    ];
    const { lists } = await sendFile(s, file);
    for (const { id } of lists) await finished(s, id);
    const [evening] = lists;
    await s.call('PATCH', `/lists/${evening!.id}`, { name: 'Mine now' });
    await s.call('PUT', `/lists/${evening!.id}/items`, { refs: [songAt(2)] });
    const before = await Promise.all(lists.map(({ id }) => s.detail(id)));
    const asked = { ...s.u.calls };

    expect(await sendFile(s, file)).toEqual({
      lists: [],
      skipped: [
        { name: 'Evening', reason: 'alreadyImported' },
        { name: 'Morning', reason: 'alreadyImported' },
      ],
    });
    expect(await Promise.all(lists.map(({ id }) => s.detail(id)))).toEqual(before);
    expect((await s.lists()).filter((l) => l.kind === 'music')).toHaveLength(2);
    expect(s.u.calls).toEqual(asked);
    // Another person's file is their own.
    const otto = await sendFile(s, file, 'otto');
    expect(otto.lists).toHaveLength(2);
    await finished(s, otto.lists[1]!.id, 'otto');
  });

  it('[M3.spotifyfile/c] a playlist changed since, in its songs, its order or its name, is a new list', async () => {
    const s = await server();
    const [a, b, c] = recorded.map(fileTrack);
    const first = await sendFile(s, [filePlaylist('Evening', [a!, b!])]);
    const old = await finished(s, first.lists[0]!.id);
    const { lists, skipped } = await sendFile(s, [
      filePlaylist('Evening', [a!, b!, c!]),
      filePlaylist('Evening', [b!, a!]),
      filePlaylist('Late evening', [a!, b!]),
      filePlaylist('Evening', [a!, b!]),
    ]);
    expect(lists).toHaveLength(3);
    expect(skipped).toEqual([{ name: 'Evening', reason: 'alreadyImported' }]);
    const made = [];
    for (const { id } of lists) made.push(s.refs((await finished(s, id)).items));
    expect(made).toEqual([
      [songAt(0), songAt(1), songAt(2)],
      [songAt(1), songAt(0)],
      [songAt(0), songAt(1)],
    ]);
    expect(await s.detail(old.id)).toEqual(old);
  });

  it('[M3.spotifyfile/d] matches a track Spotify has no metadata for by the file’s title, artist and album, keeping nothing in the shared cache', async () => {
    const own = ownTrack('own-2', recorded[2]!);
    const s = await server(upstreams(tracksOnly(async () => null)), { householdJellyfin: true });
    const { lists } = await sendFile(s, [
      filePlaylist('Evening', recorded.slice(0, 3).map(fileTrack)),
    ]);
    const list = await finished(s, lists[0]!.id);
    expect(list.import).toMatchObject({ state: 'done', unmatched: [] });
    expect(list.items.map((i) => i.title)).toEqual(recorded.slice(0, 3).map((t) => t.meta.title));
    expect(list.items.slice(0, 2).map((i) => i.ref.source)).toEqual(['ytmusic', 'ytmusic']);
    expect(list.items[2]!.ref).toEqual(own);
    expect(db.prepare('SELECT COUNT(*) AS n FROM spotify_matches').get()).toEqual({ n: 0 });
  });

  it('[M3.spotifyfile/d] a track neither Spotify nor the file names is unavailable, one nothing matches is noMatch under the file’s names', async () => {
    const u = upstreams(tracksOnly(async () => null));
    const s = await server({ ...u, options: { ...u.options, search: async () => [] } });
    const nameless = fileTrack(recorded[0]!);
    const { lists } = await sendFile(s, [
      filePlaylist('Evening', [
        { ...nameless, track: { ...nameless.track, trackName: '', artistName: '' } },
        fileTrack(recorded[1]!),
      ]),
    ]);
    const list = await finished(s, lists[0]!.id);
    const { meta } = recorded[1]!;
    expect(list.import!.unmatched).toEqual([
      { position: 0, reason: 'unavailable', title: null, artists: [], album: null, duration: null },
      {
        position: 1,
        reason: 'noMatch',
        title: meta.title,
        artists: [meta.artists[0]],
        album: meta.album,
        duration: null,
      },
    ]);
  });

  it('[M3.spotifyfile/d] goes on by the file’s names while Spotify refuses, asking it again only after a rest', async () => {
    const refusing = tracksOnly(async () => {
      throw new SpotifyError('spotify_unavailable', 503);
    });
    const s = await server(upstreams(refusing));
    const { lists } = await sendFile(s, [
      filePlaylist('Evening', recorded.slice(0, 5).map(fileTrack)),
    ]);
    const list = await finished(s, lists[0]!.id);
    expect(list.import).toMatchObject({ state: 'done', stopped: null, done: 5 });
    expect(list.items.length).toBeGreaterThan(0);
    // Five searches, 2 s apart, end long before the rest does.
    expect(SPOTIFY_REST_MS).toBeGreaterThan(5 * 2_000);
    expect(s.u.calls.spotify).toBe(1);
  });

  it('goes on after a restart from the file’s own entries, one import at a time', async () => {
    const first = await server();
    first.u.holdAfter(3);
    const { lists } = await sendFile(first, [
      filePlaylist('Evening', recorded.slice(0, 8).map(fileTrack)),
      filePlaylist('Morning', recorded.slice(8, 10).map(fileTrack)),
    ]);
    const [evening, morning] = lists;
    await handled(first, evening!.id, 2);
    expect((await first.detail(morning!.id)).import).toMatchObject({ state: 'reading', done: 0 });
    const closing = first.app.close();
    await new Promise((resolve) => setTimeout(resolve, 20));
    first.u.release();
    await closing;
    apps = apps.filter((a) => a !== first.app);
    expect(importOf(db, evening!.id)).toMatchObject({ state: 'matching' });

    const second = await server(upstreams(tracksOnly(metadata)));
    expect(second.refs((await finished(second, evening!.id)).items)).toEqual(
      want.songs.slice(0, 8),
    );
    expect(second.refs((await finished(second, morning!.id)).items)).toEqual(
      want.songs.slice(8, 10),
    );
  });

  it('refuses to import a finished file again, its songs kept: 409 imported_from_file', async () => {
    const s = await server();
    s.u.holdAfter(0);
    const { lists } = await sendFile(s, [
      filePlaylist('Evening', recorded.slice(0, 2).map(fileTrack)),
    ]);
    const { id } = lists[0]!;
    expect(await s.call('POST', `/lists/${id}/import`)).toEqual(refused(409, 'importing'));
    s.u.release();
    const list = await finished(s, id);
    expect(await s.call('POST', `/lists/${id}/import`)).toEqual(refused(409, 'imported_from_file'));
    expect(await s.detail(id)).toEqual(list);
  });

  it('takes a real file’s size and more, and refuses one past 8 MiB: 413', async () => {
    const s = await server();
    const padded = (bytes: number) => [
      { ...filePlaylist('Talks', [fileEpisode]), description: 'x'.repeat(bytes) },
    ];
    expect((await sendFile(s, padded(4 * 1024 * 1024))).skipped).toHaveLength(1);
    expect(
      await s.call('POST', '/lists/import/spotify-file', { playlists: padded(8 * 1024 * 1024) }),
    ).toEqual(refused(413, 'payload_too_large'));
  });

  it('refuses what is not an export: 400 bad_request', async () => {
    const s = await server();
    expect(await s.call('POST', '/lists/import/spotify-file', { songs: [] })).toEqual(
      refused(400, 'bad_request'),
    );
  });
});
