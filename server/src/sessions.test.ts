/**
 * Listening sessions and their queues through the real routes. The library index holds the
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
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  Following,
  ItemDetail,
  ListeningSession,
  MediaRef,
  PlaybackPlan,
  ProgressAnswer,
  Queue,
  QueueView,
} from '@auralis/schema';
import { type FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { itemSummarySchema } from './adapters/audiobookshelf/schemas.js';
import { type FetchLike } from './adapters/http/fetch.js';
import { type Recording, recordingSchema } from './adapters/http/recording.js';
import { replayFetch, standInsBeside } from './adapters/http/replay.js';
import { PLACEHOLDER_ORIGIN } from './adapters/http/scrub.js';
import { parseFeed } from './adapters/feed/client.js';
import { indexQueryResultSchema } from './adapters/jellyfin/schemas.js';
import { buildApp } from './app.js';
import { AUTOPLAY_MISSED, Sessions } from './queues/sessions.js';
import { absTree, albumRow, orderingFromFeed, trackRows } from './libraryIndex/rows.js';
import { applyTree, emptyCounts, removeItem } from './libraryIndex/store.js';
import { openDatabase, type Db } from './store/connection.js';
import { createDevice } from './store/devices.js';
import { openSession, savePosition } from './store/listening.js';
import { createSession } from './store/sessions.js';
import { saveLink } from './store/upstreamLinks.js';
import { upsertUser } from './store/users.js';

const adapters = join(dirname(fileURLToPath(import.meta.url)), 'adapters');
const recording = (upstream: string, call: string) =>
  recordingSchema.parse(
    JSON.parse(readFileSync(join(adapters, upstream, 'recordings', `${call}.json`), 'utf8')),
  );
const json = (r: Recording) => (r.response.body as { json: unknown }).json;

const abs = (call: string) => recording('audiobookshelf', call);
const jf = (call: string) => recording('jellyfin', call);

const albumTracks = indexQueryResultSchema.parse(json(jf('index-album-tracks-1'))).Items;
const otherTracks = indexQueryResultSchema.parse(json(jf('index-album-tracks-2'))).Items;
const albumsPage = jf('jf-library-albums-1');
const musicLibrary = albumsPage.request.query.ParentId!;
const albumSummary = indexQueryResultSchema
  .parse(json(albumsPage))
  .Items.find((a) => a.Id === albumTracks[0]!.AlbumId)!;
const book = itemSummarySchema.parse(json(abs('multi-detail')));
const show = itemSummarySchema.parse(json(abs('index-show-1')));
const showFeed = parseFeed(
  (recording('feed', 'show-1-feed').response.body as { text: string }).text,
);
const otherShow = itemSummarySchema.parse(json(abs('index-show-2')));
const otherFeed = parseFeed(
  (recording('feed', 'show-2-feed').response.body as { text: string }).text,
);
const progressRead = json(abs('progress-read')) as { currentTime: number; lastUpdate: number };

const ref = (source: MediaRef['source'], id: string): MediaRef => ({ source, id });
const album = ref('jellyfin', albumSummary.Id);
const tracks = albumTracks.map((t) => ref('jellyfin', t.Id));
const lone = ref('jellyfin', otherTracks[0]!.Id);
const bookRef = ref('abs', book.id);
/** The serial show's second episode, the one recorded played, and the episode after it. */
const played = json(abs('episode-play')) as { episodeId: string };
const episode = ref('abs', played.episodeId);
const nextEpisode = ref('abs', 'fef398e0-ce0f-48ad-86fe-9b45c96c1911');
/** The first track of the recorded Instant Mix for the album's last track that is not that track. */
const mixPick = tracks[11]!;
/** The recorded book's chapters, from its recorded answer. */
const chapters = (
  json(abs('multi-detail')) as {
    media: { chapters: { title: string; start: number; end: number }[] };
  }
).media.chapters;
const bookChapters = chapters.length;

/** After the recorded progress read, so a position this device keeps now is the newer. */
const NOW = progressRead.lastUpdate + 60_000;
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

/** How the test server runs: upstream paths slowed down, and how long autoplay is waited for. */
interface Setup {
  /** Milliseconds each call whose path contains the key waits before it is answered. */
  slow?: Record<string, number>;
  autoplayWaitMs?: number;
  /** Recordings answered in place of the usual ones for the same call. */
  recordings?: Recording[];
}

async function appOn(db: Db, fetch: FetchLike, setup: Setup, logs: string[]) {
  const app = await buildApp({
    webDistDir: null,
    db,
    now: () => NOW,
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
    },
  });
  apps.push(app);
  return app;
}

async function server(setup: Setup = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'auralis-sessions-'));
  dirs.push(dir);
  const file = join(dir, 'auralis.db');
  const db = openDatabase(file);
  indexed(db);
  const { bearer, devices, users } = people(db);
  const sent: string[] = [];
  const logs: string[] = [];
  const replay = replayFetch([...RECORDINGS, ...(setup.recordings ?? [])], {
    readBytes: standInsBeside(adapters),
  });
  const fetch: FetchLike = async (url, init) => {
    const path = new URL(url).pathname;
    sent.push(`${init?.method ?? 'GET'} ${path}`);
    const slow = Object.entries(setup.slow ?? {}).find(([part]) => path.includes(part));
    if (slow !== undefined) await new Promise((r) => setTimeout(r, slow[1]));
    return replay(url, init);
  };
  let app = await appOn(db, fetch, setup, logs);

  const call = (who: string, method: 'GET' | 'POST' | 'PUT', url: string, payload?: object) =>
    app.inject({
      method,
      url,
      headers: { authorization: `Bearer ${bearer[who] ?? ''}` },
      ...(payload === undefined ? {} : { payload }),
    });
  const ok = async <T>(res: Promise<{ statusCode: number; body: string; json(): unknown }>) => {
    const answer = await res;
    expect(answer.statusCode, answer.body).toBe(200);
    return answer.json() as T;
  };
  const queue = (who: string, type: 'music' | 'spoken') =>
    ok<QueueView>(call(who, 'GET', `/api/queues/${type}`));
  const put = (who: string, ref: MediaRef, how: string, extra: object = {}) =>
    call(who, 'POST', `/api/queues/${ref.source === 'abs' ? 'spoken' : 'music'}/items`, {
      ref,
      how,
      ...extra,
    });
  const stepped = (who: string, direction: 'next' | 'back') =>
    ok<ListeningSession>(call(who, 'POST', '/api/sessions/this/step', { direction }));
  const play = (who: string, item: MediaRef) =>
    ok<PlaybackPlan>(call(who, 'POST', '/api/play', { ref: item }));
  const stored = (who: string) => {
    const [name] = who.split('-') as [string];
    return openSession(db, users[name]!, devices[who]!)!;
  };
  /** Waits for autoplay, worked out in the background, to have a music pick for `who`. */
  const autoplayed = (who: string) =>
    vi.waitFor(() => expect(stored(who).autoplay.music?.next).toBeTruthy());

  /** A new app on the same database file, as after a restart. */
  const restart = async () => {
    await app.close();
    db.close();
    const reopened = openDatabase(file);
    app = await appOn(reopened, fetch, setup, logs);
    return reopened;
  };
  /** Reports `position` seconds into the play `playId`, as report number `seq`. */
  const progress = (who: string, playId: string, seq: number, position: number) =>
    ok<ProgressAnswer>(
      call(who, 'POST', '/api/progress', { playId, seq, position, listened: 1, paused: false }),
    );
  return {
    db,
    sent,
    logs,
    call,
    ok,
    queue,
    put,
    stepped,
    play,
    progress,
    stored,
    autoplayed,
    restart,
  };
}

const refs = (items: { ref: MediaRef }[]) => items.map((i) => i.ref);

describe('[M1.sessions/a] one listening session per device, through the API', () => {
  it('[M1.sessions/a] keeps two devices of one user in separate sessions and queues, across a restart', async () => {
    const s = await server();
    await s.ok(s.put('kara-phone', album, 'now'));
    await s.ok(s.put('kara-phone', lone, 'next'));

    const phone = await s.queue('kara-phone', 'music');
    expect(phone.current?.ref).toEqual(tracks[0]);
    expect(refs(phone.user)).toEqual([lone, ...tracks.slice(1)]);
    const laptop = await s.queue('kara-laptop', 'music');
    expect(laptop.current).toBeNull();
    expect(laptop.user).toEqual([]);

    await s.ok(s.put('kara-laptop', bookRef, 'now'));
    expect((await s.queue('kara-phone', 'spoken')).current).toBeNull();

    const listed = await s.ok<{ sessions: ListeningSession[] }>(
      s.call('kara-phone', 'GET', '/api/sessions'),
    );
    expect(
      listed.sessions.map((x) => ({
        device: x.deviceName,
        thisDevice: x.thisDevice,
        active: x.active,
        music: x.currents.music?.ref ?? null,
        spoken: x.currents.spoken?.ref ?? null,
      })),
    ).toEqual([
      { device: 'phone', thisDevice: true, active: 'music', music: tracks[0], spoken: null },
      { device: 'laptop', thisDevice: false, active: 'spoken', music: null, spoken: bookRef },
    ]);

    await s.restart();
    expect(await s.queue('kara-phone', 'music')).toEqual(phone);
    expect((await s.queue('kara-laptop', 'spoken')).current?.ref).toEqual(bookRef);
    expect((await s.queue('kara-laptop', 'music')).user).toEqual([]);
  });

  it('never reaches another person’s device: their list, queues and steps are their own', async () => {
    const s = await server();
    await s.ok(s.put('kara-phone', album, 'now'));
    const before = s.stored('kara-phone');

    const theirs = await s.ok<{ sessions: ListeningSession[] }>(
      s.call('otto-phone', 'GET', '/api/sessions'),
    );
    expect(theirs.sessions.map((x) => x.deviceName)).toEqual([]);
    expect((await s.queue('otto-phone', 'music')).current).toBeNull();
    await s.stepped('otto-phone', 'next');
    await s.ok(s.call('otto-phone', 'PUT', '/api/sessions/this/active', { queue: 'spoken' }));
    await s.ok(s.call('otto-phone', 'PUT', '/api/settings', { queueStyle: 'spotify' }));

    const after = s.stored('kara-phone');
    expect({ ...after, autoplay: null, autoplayAt: null, radio: null }).toEqual({
      ...before,
      autoplay: null,
      autoplayAt: null,
      radio: null,
    });
    const ottos = await s.ok<{ sessions: ListeningSession[] }>(
      s.call('otto-phone', 'GET', '/api/sessions'),
    );
    expect(ottos.sessions.map((x) => [x.deviceName, x.thisDevice])).toEqual([['phone', true]]);
    expect(await s.ok(s.call('kara-phone', 'GET', '/api/settings'))).toMatchObject({
      queueStyle: 'youtube',
    });
  });
});

describe('[M2.settings] the queue style, one per person in PUT /api/settings', () => {
  it('[M2.settings] has every device of the person follow a change: an album played now plays from it on each', async () => {
    const s = await server();
    await s.ok(s.call('kara-phone', 'PUT', '/api/settings', { queueStyle: 'spotify' }));

    for (const who of ['kara-phone', 'kara-laptop']) {
      await s.ok(s.put(who, album, 'now'));
      const q = await s.queue(who, 'music');
      expect(q.current?.ref, who).toEqual(tracks[0]);
      expect(q.user, who).toEqual([]);
      expect(q.context?.from, who).toEqual({ kind: 'album', ref: album });
      expect(s.stored(who).queueStyle, who).toBe('spotify');
    }
    expect(s.stored('otto-phone').queueStyle).toBe('youtube');
  });

  it('[M2.settings] folds what is left of each device’s album after its queue on a move back to YouTube Music style, at a new revision', async () => {
    const refreshes = vi.spyOn(Sessions.prototype, 'refreshAutoplay');
    const s = await server();
    await s.ok(s.call('kara-laptop', 'PUT', '/api/settings', { queueStyle: 'spotify' }));
    await s.ok(s.put('kara-phone', album, 'now'));
    await s.ok(s.put('kara-phone', lone, 'end'));
    await s.ok(s.put('kara-laptop', album, 'now'));
    const before = {
      phone: await s.queue('kara-phone', 'music'),
      laptop: await s.queue('kara-laptop', 'music'),
    };
    expect(before.phone.user.map((e) => e.ref)).toEqual([lone]);
    // Every autoplay run so far is over, and none is on record: a run on record now is the move's.
    await Promise.all(refreshes.mock.results.map((r) => r.value as Promise<void>));
    refreshes.mockClear();
    s.db.prepare('UPDATE listening_sessions SET autoplay_at = NULL').run();

    await s.ok(s.call('kara-laptop', 'PUT', '/api/settings', { queueStyle: 'youtube' }));
    await Promise.all(refreshes.mock.results.map((r) => r.value as Promise<void>));
    refreshes.mockRestore();

    const phone = await s.queue('kara-phone', 'music');
    expect(phone.context).toEqual({ from: { kind: 'album', ref: album }, items: [] });
    expect(phone.user.map((e) => e.ref)).toEqual([lone, ...tracks.slice(1)]);
    expect(phone.rev).toBe(before.phone.rev + 1);
    const laptop = await s.queue('kara-laptop', 'music');
    expect(laptop.context?.items).toEqual([]);
    expect(laptop.user.map((e) => e.ref)).toEqual(tracks.slice(1));
    expect(laptop.rev).toBe(before.laptop.rev + 1);
    // Worked out again at the new revision: the folded album leaves the queue nothing to run out.
    for (const who of ['kara-phone', 'kara-laptop']) {
      expect(s.stored(who).autoplayAt, who).toBe(NOW);
      expect(s.stored(who).autoplay.music, who).toBeNull();
    }

    const stale = await s.call('kara-phone', 'PUT', '/api/queues/music', {
      rev: before.phone.rev,
      user: [],
    });
    expect(stale.statusCode, stale.body).toBe(409);
    expect(await s.queue('kara-phone', 'music')).toEqual(phone);
  });

  it('[M2.settings] keeps the stored style and every session as they were when a device fails to follow a change', async () => {
    const s = await server();
    await s.ok(s.put('kara-phone', album, 'now'));
    await s.ok(s.put('kara-laptop', album, 'now'));
    const before = {
      phone: await s.queue('kara-phone', 'music'),
      laptop: await s.queue('kara-laptop', 'music'),
    };
    const change = Sessions.prototype.change;
    let calls = 0;
    const failing = vi.spyOn(Sessions.prototype, 'change').mockImplementation(function (
      this: Sessions,
      ...args: Parameters<Sessions['change']>
    ) {
      calls += 1;
      if (calls === 2) throw new Error('the second device fails to follow');
      return change.apply(this, args);
    });

    const failed = await s.call('kara-phone', 'PUT', '/api/settings', { queueStyle: 'spotify' });
    failing.mockRestore();

    expect(failed.statusCode).toBe(500);
    expect(calls).toBe(2);
    expect(await s.ok(s.call('kara-phone', 'GET', '/api/settings'))).toMatchObject({
      queueStyle: 'youtube',
    });
    for (const who of ['kara-phone', 'kara-laptop'] as const) {
      expect(s.stored(who).queueStyle, who).toBe('youtube');
      expect(await s.queue(who, 'music'), who).toEqual(
        before[who === 'kara-phone' ? 'phone' : 'laptop'],
      );
    }
  });

  it('[M2.settings] leaves every session alone when a change keeps the queue style', async () => {
    const s = await server();
    await s.ok(s.put('kara-phone', album, 'now'));
    const before = await s.queue('kara-phone', 'music');

    await s.ok(
      s.call('kara-laptop', 'PUT', '/api/settings', { queueStyle: 'youtube', theme: 'dark' }),
    );

    expect((await s.queue('kara-phone', 'music')).rev).toBe(before.rev);
  });
});

describe('changing a queue through the API', () => {
  it('answers 409 to a change made from an older revision, and keeps the newer queue', async () => {
    const s = await server();
    await s.ok(s.put('kara-phone', album, 'now'));
    const seen = await s.queue('kara-phone', 'music');
    await s.ok(s.put('kara-phone', lone, 'end', { rev: seen.rev }));
    const newer = await s.queue('kara-phone', 'music');

    const late = await s.call('kara-phone', 'PUT', '/api/queues/music', {
      rev: seen.rev,
      user: [],
    });
    expect(late.statusCode).toBe(409);
    expect(late.json()).toEqual({ error: 'stale_revision' });
    for (const [method, url, payload] of [
      ['POST', '/api/queues/music/items', { ref: lone, how: 'next', rev: seen.rev }],
      ['POST', '/api/sessions/this/step', { direction: 'next', rev: seen.rev }],
      ['PUT', '/api/sessions/this/active', { queue: 'spoken', rev: seen.rev }],
    ] as const) {
      expect((await s.call('kara-phone', method, url, payload)).statusCode, url).toBe(409);
    }
    expect(await s.queue('kara-phone', 'music')).toEqual(newer);
  });

  it('reorders and removes your queue’s entries by id, refusing an id it does not hold', async () => {
    const s = await server();
    await s.ok(s.put('kara-phone', album, 'now'));
    const q = await s.queue('kara-phone', 'music');
    const [second, third, ...rest] = q.user;
    const kept = [third!, second!, ...rest.slice(0, 2)];

    const changed = await s.ok<Queue>(
      s.call('kara-phone', 'PUT', '/api/queues/music', {
        rev: q.rev,
        user: kept.map((i) => i.itemId),
      }),
    );
    // The change answers the queue's entries without the labels the queue page shows.
    const unlabelled = ({ itemId, ref }: { itemId: string; ref: MediaRef }) => ({ itemId, ref });
    expect(changed.user).toEqual(kept.map(unlabelled));
    expect(changed.current).toEqual(unlabelled(q.current!));
    expect(changed.rev).toBe(q.rev + 1);

    const unknown = await s.call('kara-phone', 'PUT', '/api/queues/music', {
      rev: changed.rev,
      user: [q.current!.itemId],
    });
    expect(unknown.statusCode).toBe(400);
    expect(unknown.json()).toEqual({ error: 'unknown_item' });
  });

  it('puts an item only into its own queue, and refuses one the index does not hold', async () => {
    const s = await server();
    const wrong = await s.call('kara-phone', 'POST', '/api/queues/spoken/items', {
      ref: album,
      how: 'now',
    });
    expect(wrong.statusCode).toBe(400);
    expect(wrong.json()).toEqual({ error: 'wrong_queue' });
    const missing = await s.call('kara-phone', 'POST', '/api/queues/spoken/items', {
      ref: ref('abs', 'not-indexed'),
      how: 'now',
    });
    expect(missing.statusCode).toBe(404);
  });

  it('enters a book as its chapters, read from Audiobookshelf as the person', async () => {
    const s = await server();
    const q = await s.ok<Queue>(s.put('kara-phone', bookRef, 'now'));
    expect(q.current).toMatchObject({ ref: bookRef, chapter: 0 });
    expect(q.user.map((i) => i.chapter)).toEqual(
      Array.from({ length: bookChapters - 1 }, (_, n) => n + 1),
    );
    expect(s.sent).toContain(`GET /api/items/${book.id}`);
  });
});

describe('stepping through the API', () => {
  it('autoplays the rest of the album when the queue runs out', async () => {
    const s = await server();
    await s.ok(s.put('kara-phone', album, 'now'));
    const q = await s.queue('kara-phone', 'music');
    await s.ok(s.call('kara-phone', 'PUT', '/api/queues/music', { rev: q.rev, user: [] }));
    await s.autoplayed('kara-phone');

    const next = await s.stepped('kara-phone', 'next');
    expect(next.currents.music?.ref).toEqual(tracks[1]);
    const back = await s.stepped('kara-phone', 'back');
    expect(back.currents.music?.ref).toEqual(tracks[0]);
  });

  it('switches the controls to the other queue, pausing this one', async () => {
    const s = await server();
    await s.ok(s.put('kara-phone', album, 'now'));
    await s.ok(s.put('kara-phone', bookRef, 'end'));
    const switched = await s.ok<ListeningSession>(
      s.call('kara-phone', 'PUT', '/api/sessions/this/active', { queue: 'spoken' }),
    );
    expect(switched.active).toBe('spoken');
    expect(switched.currents.music?.ref).toEqual(tracks[0]);
    expect(switched.currents.spoken).toMatchObject({ ref: bookRef, chapter: 0 });
  });
});

describe('POST /api/play keeps the session', () => {
  it('makes the item current, and names the queue’s next item past what the plan plays', async () => {
    const s = await server();
    const planned = await s.play('kara-phone', album);
    expect(planned.next).toBeUndefined();
    const q = await s.queue('kara-phone', 'music');
    expect(q.current?.ref).toEqual(tracks[0]);
    expect(refs(q.user)).toEqual(tracks.slice(1));

    await s.ok(s.put('kara-phone', lone, 'end'));
    const again = await s.play('kara-phone', album);
    expect(again.next).toEqual(lone);
    expect((await s.queue('kara-phone', 'music')).current?.ref).toEqual(tracks[0]);
  });

  it('steps on to an item the queue has next, recording the one before as played', async () => {
    const s = await server();
    await s.ok(s.put('kara-phone', lone, 'now'));
    await s.ok(s.put('kara-phone', tracks[0]!, 'next'));
    await s.play('kara-phone', tracks[0]!);

    const after = s.stored('kara-phone');
    expect(after.queues.music.current?.ref).toEqual(tracks[0]);
    expect(after.queues.music.user).toEqual([]);
    expect(after.history.map((h) => h.ref)).toEqual([lone]);
  });

  it('names autoplay’s kept pick as next when the queue has nothing after the item', async () => {
    const s = await server();
    await s.ok(s.put('kara-phone', album, 'now'));
    const q = await s.queue('kara-phone', 'music');
    await s.ok(s.call('kara-phone', 'PUT', '/api/queues/music', { rev: q.rev, user: [] }));
    await s.autoplayed('kara-phone');

    expect((await s.play('kara-phone', tracks[0]!)).next).toEqual(tracks[1]);
  });

  it('starts where this device left off when that is newer than the upstream’s progress', async () => {
    const s = await server();
    const first = await s.play('kara-phone', bookRef);
    const current = s.stored('kara-phone').queues.spoken.current!;
    expect(current).toMatchObject({ ref: bookRef, chapter: 0 });
    const kara = s.stored('kara-phone');

    savePosition(s.db, kara.userId, kara.deviceId, 'spoken', current.itemId, {
      ms: 90_000,
      takenAt: progressRead.lastUpdate + 1,
    });
    expect((await s.play('kara-phone', bookRef)).startAt).toBe(90);
    savePosition(s.db, kara.userId, kara.deviceId, 'spoken', current.itemId, {
      ms: 90_000,
      takenAt: progressRead.lastUpdate - 1,
    });
    expect((await s.play('kara-phone', bookRef)).startAt).toBe(progressRead.currentTime);
    expect(first.startAt).toBe(0);
  });

  it('keeps a progress report’s position on the session; a read takes the newer of it and upstream', async () => {
    const s = await server();
    const { playId } = (await s.play('kara-phone', bookRef)).progressTarget;
    const taken = await s.ok<{ taken: boolean }>(
      s.call('kara-phone', 'POST', '/api/progress', {
        playId,
        seq: 0,
        position: 15,
        listened: 15,
        paused: false,
      }),
    );
    expect(taken.taken).toBe(true);
    expect((await s.queue('kara-phone', 'spoken')).position).toEqual({ ms: 15_000, takenAt: NOW });

    const kara = s.stored('kara-phone');
    savePosition(s.db, kara.userId, kara.deviceId, 'spoken', kara.queues.spoken.current!.itemId, {
      ms: 5_000,
      takenAt: progressRead.lastUpdate - 1,
    });
    expect((await s.queue('kara-phone', 'spoken')).position).toEqual({
      ms: progressRead.currentTime * 1000,
      takenAt: progressRead.lastUpdate,
    });
  });

  it('leaves the session alone for an item the index does not hold, naming nothing next', async () => {
    const s = await server();
    await s.ok(s.put('kara-phone', album, 'now'));
    const before = s.stored('kara-phone');

    const unindexed = ref('abs', abs('item-play').request.path.split('/')[3]!);
    const planned = await s.play('kara-phone', unindexed);
    expect(planned.next).toBeUndefined();
    const after = s.stored('kara-phone');
    expect([after.rev, after.queues]).toEqual([before.rev, before.queues]);
  });
});

describe('a plan of many tracks or chapters, through its progress reports', () => {
  it('[M1.sessions/b] moves the spoken queue to the chapter a book’s progress falls in, recording each chapter passed once; Next plays the chapter after it', async () => {
    const s = await server();
    const plan = await s.play('kara-phone', bookRef);
    expect(plan.chapters.length).toBe(bookChapters);
    const third = plan.chapters[2]!;

    await s.progress('kara-phone', plan.progressTarget.playId, 0, third.start + 4);
    const kept = s.stored('kara-phone');
    expect(kept.queues.spoken.current).toMatchObject({ ref: bookRef, chapter: 2 });
    expect(kept.queues.spoken.position).toEqual({
      ms: Math.round((third.start + 4) * 1000),
      takenAt: NOW,
    });
    expect(kept.history.map((h) => [h.ref, h.chapter])).toEqual([
      [bookRef, 0],
      [bookRef, 1],
    ]);

    await s.progress('kara-phone', plan.progressTarget.playId, 1, third.start + 9);
    expect(s.stored('kara-phone').history).toHaveLength(2);

    const next = await s.stepped('kara-phone', 'next');
    expect(next.currents.spoken).toMatchObject({ ref: bookRef, chapter: 3 });
  });

  it('[M1.sessions/c] plays an item put next mid-album right after the track the album is on, then the album goes on from the next track', async () => {
    const s = await server();
    const plan = await s.play('kara-phone', album);
    await s.progress('kara-phone', plan.progressTarget.playId, 0, plan.tracks[2]!.offset + 5);
    expect(s.stored('kara-phone').queues.music.current?.ref).toEqual(tracks[2]);

    await s.ok(s.put('kara-phone', lone, 'next'));
    expect((await s.stepped('kara-phone', 'next')).currents.music?.ref).toEqual(lone);
    expect((await s.stepped('kara-phone', 'next')).currents.music?.ref).toEqual(tracks[3]);
    expect(s.stored('kara-phone').history.map((h) => h.ref)).toEqual([
      tracks[0],
      tracks[1],
      tracks[2],
      lone,
    ]);
  });

  it('[M1.sessions/d] goes Back from the track an album’s progress reached to the track before it', async () => {
    const s = await server();
    const plan = await s.play('kara-phone', album);
    await s.progress('kara-phone', plan.progressTarget.playId, 0, plan.tracks[2]!.offset + 5);

    expect((await s.stepped('kara-phone', 'back')).currents.music?.ref).toEqual(tracks[1]);
  });

  it('starts the album again at the track it reached, where the device left off in it', async () => {
    const s = await server();
    const plan = await s.play('kara-phone', album);
    await s.progress('kara-phone', plan.progressTarget.playId, 0, plan.tracks[2]!.offset + 5);

    const again = await s.play('kara-phone', album);
    expect(again.startAt).toBeCloseTo(plan.tracks[2]!.offset + 5, 3);
    expect(s.stored('kara-phone').queues.music.current?.ref).toEqual(tracks[2]);
  });
});

describe('[M1.sessions/d] a seek back within a plan, and reports from a play no longer current', () => {
  it('[M1.sessions/d] moves a book back to the chapter a seek lands in, keeping the position and leaving history alone; Next plays the chapter after it', async () => {
    const s = await server();
    const plan = await s.play('kara-phone', bookRef);
    const { playId } = plan.progressTarget;
    await s.progress('kara-phone', playId, 0, plan.chapters[3]!.start + 6);
    const history = s.stored('kara-phone').history;
    expect(history.map((h) => h.chapter)).toEqual([0, 1, 2]);

    await s.progress('kara-phone', playId, 1, 30);
    const kept = s.stored('kara-phone');
    expect(kept.queues.spoken.current).toMatchObject({ ref: bookRef, chapter: 1 });
    expect(kept.queues.spoken.position).toEqual({ ms: 30_000, takenAt: NOW });
    expect(kept.history).toEqual(history);
    const queued = await s.queue('kara-phone', 'spoken');
    expect(queued.current).toMatchObject({ ref: bookRef, chapter: 1 });
    expect(queued.position).toEqual({ ms: 30_000, takenAt: NOW });

    expect((await s.play('kara-phone', bookRef)).startAt).toBe(30);
    expect((await s.stepped('kara-phone', 'next')).currents.spoken).toMatchObject({
      ref: bookRef,
      chapter: 2,
    });
  });

  it('[M1.sessions/d] moves an album back to the track a seek lands in, keeping the position in it; Next plays the track after it', async () => {
    const s = await server();
    const plan = await s.play('kara-phone', album);
    const { playId } = plan.progressTarget;
    await s.progress('kara-phone', playId, 0, plan.tracks[9]!.offset + 5);
    const history = s.stored('kara-phone').history;
    expect(history.map((h) => h.ref)).toEqual(tracks.slice(0, 9));

    await s.progress('kara-phone', playId, 1, 30);
    const kept = s.stored('kara-phone');
    expect(kept.queues.music.current?.ref).toEqual(tracks[0]);
    expect(kept.queues.music.position).toEqual({ ms: 30_000, takenAt: NOW });
    expect(kept.history).toEqual(history);

    expect((await s.play('kara-phone', album)).startAt).toBeCloseTo(30, 3);
    expect((await s.stepped('kara-phone', 'next')).currents.music?.ref).toEqual(tracks[1]);
  });

  it('[M1.sessions/d] follows a book resumed at the upstream’s newer position: later reports are kept and Next plays the following chapter', async () => {
    const s = await server();
    const plan = await s.play('kara-phone', bookRef);
    await s.progress('kara-phone', plan.progressTarget.playId, 0, plan.chapters[3]!.start + 6);
    const kara = s.stored('kara-phone');
    // Another device listened since: the upstream's progress is newer than this device's.
    savePosition(s.db, kara.userId, kara.deviceId, 'spoken', kara.queues.spoken.current!.itemId, {
      ms: Math.round((plan.chapters[3]!.start + 6) * 1000),
      takenAt: progressRead.lastUpdate - 1,
    });

    const resumed = await s.play('kara-phone', bookRef);
    expect(resumed.startAt).toBe(progressRead.currentTime);
    const at = progressRead.currentTime + 2;
    const chapter = resumed.chapters.findLastIndex((c) => c.start <= at);
    await s.progress('kara-phone', resumed.progressTarget.playId, 0, at);
    const kept = s.stored('kara-phone');
    expect(kept.queues.spoken.current).toMatchObject({ ref: bookRef, chapter });
    expect(kept.queues.spoken.position).toEqual({ ms: at * 1000, takenAt: NOW });

    expect((await s.stepped('kara-phone', 'next')).currents.spoken).toMatchObject({
      ref: bookRef,
      chapter: chapter + 1,
    });
  });

  it('[M1.sessions/d] ignores a late report from a play a Next moved the session off', async () => {
    const s = await server();
    const plan = await s.play('kara-phone', bookRef);
    const { playId } = plan.progressTarget;
    await s.progress('kara-phone', playId, 0, 30);
    await s.stepped('kara-phone', 'next');
    const before = s.stored('kara-phone');
    expect(before.queues.spoken.current).toMatchObject({ ref: bookRef, chapter: 2 });

    expect((await s.progress('kara-phone', playId, 1, 31)).taken).toBe(true);
    const after = s.stored('kara-phone');
    expect([after.rev, after.queues, after.history]).toEqual([
      before.rev,
      before.queues,
      before.history,
    ]);
  });

  it('[M1.sessions/d] ignores a late report from a play a Back moved the session off; the play planned after it is followed', async () => {
    const s = await server();
    const plan = await s.play('kara-phone', bookRef);
    await s.progress('kara-phone', plan.progressTarget.playId, 0, 90);
    expect((await s.stepped('kara-phone', 'back')).currents.spoken).toMatchObject({
      ref: bookRef,
      chapter: 1,
    });
    const before = s.stored('kara-phone');

    await s.progress('kara-phone', plan.progressTarget.playId, 1, 91);
    const after = s.stored('kara-phone');
    expect([after.rev, after.queues, after.history]).toEqual([
      before.rev,
      before.queues,
      before.history,
    ]);

    const again = await s.play('kara-phone', bookRef);
    await s.progress('kara-phone', again.progressTarget.playId, 0, plan.chapters[2]!.start + 1);
    expect(s.stored('kara-phone').queues.spoken.current).toMatchObject({
      ref: bookRef,
      chapter: 2,
    });
  });

  it('[M1.sessions/d] ignores a late report from a play a Play now replaced', async () => {
    const s = await server();
    const plan = await s.play('kara-phone', bookRef);
    const { playId } = plan.progressTarget;
    await s.progress('kara-phone', playId, 0, 30);
    await s.ok(s.put('kara-phone', bookRef, 'now'));
    const before = s.stored('kara-phone');
    expect(before.queues.spoken.current).toMatchObject({ ref: bookRef, chapter: 0 });

    await s.progress('kara-phone', playId, 1, 90);
    const after = s.stored('kara-phone');
    expect([after.rev, after.queues, after.history]).toEqual([
      before.rev,
      before.queues,
      before.history,
    ]);
  });
});

describe('[M1.sessions/d] within one play, and where a step lands', () => {
  it('[M1.sessions/d] records a chapter at most once within one play, however a seek goes back and forward again; Back returns to the chapter before', async () => {
    const s = await server();
    const plan = await s.play('kara-phone', bookRef);
    const { playId } = plan.progressTarget;
    await s.progress('kara-phone', playId, 0, plan.chapters[3]!.start + 6);
    await s.progress('kara-phone', playId, 1, 30);
    await s.progress('kara-phone', playId, 2, plan.chapters[3]!.start + 6);

    const kept = s.stored('kara-phone');
    expect(kept.queues.spoken.current).toMatchObject({ ref: bookRef, chapter: 3 });
    expect(kept.history.map((h) => h.chapter)).toEqual([0, 1, 2]);
    expect((await s.stepped('kara-phone', 'back')).currents.spoken).toMatchObject({
      ref: bookRef,
      chapter: 2,
    });
  });

  it('[M1.sessions/d] records a track at most once within one play, however a seek goes back and forward again; Back returns to the track before', async () => {
    const s = await server();
    const plan = await s.play('kara-phone', album);
    const { playId } = plan.progressTarget;
    await s.progress('kara-phone', playId, 0, plan.tracks[9]!.offset + 5);
    await s.progress('kara-phone', playId, 1, 30);
    await s.progress('kara-phone', playId, 2, plan.tracks[9]!.offset + 5);

    const kept = s.stored('kara-phone');
    expect(kept.queues.music.current?.ref).toEqual(tracks[9]);
    expect(kept.history.map((h) => h.ref)).toEqual(tracks.slice(0, 9));
    expect((await s.stepped('kara-phone', 'back')).currents.music?.ref).toEqual(tracks[8]);
  });

  it('[M1.sessions/d] starts the plan after a Back at the start of the chapter Back returned to', async () => {
    const s = await server();
    const plan = await s.play('kara-phone', bookRef);
    await s.progress('kara-phone', plan.progressTarget.playId, 0, plan.chapters[2]!.start + 7);
    await s.stepped('kara-phone', 'back');

    const again = await s.play('kara-phone', bookRef);
    expect(again.startAt).toBeCloseTo(plan.chapters[1]!.start, 2);
    await s.progress('kara-phone', again.progressTarget.playId, 0, again.startAt);
    expect(s.stored('kara-phone').queues.spoken.current).toMatchObject({
      ref: bookRef,
      chapter: 1,
    });
  });

  it('[M1.sessions/d] starts the plan after a Back at the start of the track Back returned to', async () => {
    const s = await server();
    const plan = await s.play('kara-phone', album);
    await s.progress('kara-phone', plan.progressTarget.playId, 0, plan.tracks[2]!.offset + 5);
    await s.stepped('kara-phone', 'back');

    expect((await s.play('kara-phone', album)).startAt).toBeCloseTo(plan.tracks[1]!.offset, 3);
  });

  it('[M1.sessions/d] starts the plan after a Next within a book at the start of the chapter it reached', async () => {
    const s = await server();
    const plan = await s.play('kara-phone', bookRef);
    await s.progress('kara-phone', plan.progressTarget.playId, 0, 30);
    await s.stepped('kara-phone', 'next');

    expect((await s.play('kara-phone', bookRef)).startAt).toBeCloseTo(plan.chapters[2]!.start, 2);
  });

  it('[M1.sessions/d] resumes the entry it left off in where this device kept its position', async () => {
    const s = await server();
    const plan = await s.play('kara-phone', bookRef);
    await s.progress('kara-phone', plan.progressTarget.playId, 0, plan.chapters[2]!.start + 7);
    await s.stepped('kara-phone', 'back');
    const again = await s.play('kara-phone', bookRef);
    await s.progress('kara-phone', again.progressTarget.playId, 0, plan.chapters[1]!.start + 3);

    expect((await s.play('kara-phone', bookRef)).startAt).toBeCloseTo(
      plan.chapters[1]!.start + 3,
      3,
    );
  });
});

describe('autoplay, as a play or a Next meets it', () => {
  it('[M1.sessions/e] names the next episode on a first play, waiting for autoplay to work it out', async () => {
    const s = await server({ slow: { '/api/me': 100 } });
    const plan = await s.play('kara-phone', episode);
    expect(plan.next).toEqual(nextEpisode);
    expect(s.sent).toContain(`POST /api/items/${show.id}/play/${episode.id}`);
  });

  it('goes on in the order the person chose for the show, on a play under way too', async () => {
    const s = await server();
    const page = async (who: string) =>
      s.ok<ItemDetail>(s.call(who, 'GET', `/api/items/abs:${show.id}`));
    const sort = (order: 'oldest' | 'newest' | null, id = show.id) =>
      s.call('kara-phone', 'PUT', `/api/items/abs:${id}/sort`, { sort: order });
    const picked = (next: MediaRef) =>
      vi.waitFor(() => expect(s.stored('kara-phone').autoplay.spoken?.next).toEqual({ ref: next }));
    const following = async () =>
      (await s.ok<Following>(s.call('kara-phone', 'GET', `/api/items/abs:${episode.id}/following`)))
        .items;
    const own = await page('kara-phone');
    expect(own.sort).toBe('oldest');
    const before = own.episodes[own.episodes.findIndex((e) => e.ref.id === episode.id) - 1]!.ref;

    expect((await s.play('kara-phone', episode)).next).toEqual(nextEpisode);
    const after = await following();
    expect(after.map((e) => e.ref)).toContainEqual(nextEpisode);
    expect(after[0]).toMatchObject({ ref: nextEpisode, kind: 'episode', sub: own.title });
    await s.ok(sort('newest'));
    expect((await following()).map((e) => e.ref)).toEqual([before]);
    await picked(before);
    const turned = await page('kara-laptop');
    expect(turned.sort).toBe('newest');
    expect(turned.episodes.map((e) => e.ref)).toEqual(own.episodes.map((e) => e.ref).reverse());
    expect((await s.play('kara-phone', episode)).next).toEqual(before);

    await s.ok(sort(null));
    await picked(nextEpisode);
    expect((await page('kara-phone')).sort).toBe('oldest');
    expect((await sort('newest', episode.id)).statusCode).toBe(404);
  });

  it('answers a play with nothing next once the wait is over, and keeps the pick worked out after', async () => {
    const s = await server({ slow: { '/api/me': 300 }, autoplayWaitMs: 30 });
    const plan = await s.play('kara-phone', episode);
    expect(plan.next).toBeUndefined();
    await vi.waitFor(() =>
      expect(s.stored('kara-phone').autoplay.spoken?.next).toEqual({ ref: nextEpisode }),
    );
  });

  it('never waits for autoplay when the queue has an item next', async () => {
    const s = await server({ slow: { '/api/me': 2_000 } });
    // A paused episode with nothing after it keeps every autoplay run waiting on Audiobookshelf.
    await s.ok(s.put('kara-phone', episode, 'now'));
    await s.ok(s.put('kara-phone', tracks[0]!, 'now'));
    await s.ok(s.put('kara-phone', lone, 'next'));
    const started = Date.now();
    expect((await s.play('kara-phone', tracks[0]!)).next).toEqual(lone);
    expect(Date.now() - started).toBeLessThan(1_000);
  });

  it('[M1.sessions/e] lets a Next at the queue’s end wait for the radio autoplay is still working out', async () => {
    const s = await server({ slow: { '/InstantMix': 200 } });
    await s.ok(s.put('kara-phone', tracks[13]!, 'now'));

    const next = await s.stepped('kara-phone', 'next');
    expect(next.currents.music?.ref).toEqual(mixPick);
  });

  it('works autoplay out again on a session that changed meanwhile, and logs a second miss', async () => {
    const s = await server({ slow: { '/InstantMix': 300 } });
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    await s.ok(s.put('kara-phone', tracks[13]!, 'now'));
    await wait(100);
    await s.ok(s.call('kara-phone', 'PUT', '/api/sessions/this/active', { queue: 'spoken' }));
    await wait(350);
    await s.ok(s.call('kara-phone', 'PUT', '/api/sessions/this/active', { queue: 'music' }));

    await vi.waitFor(() => expect(s.logs).toContain(AUTOPLAY_MISSED), { timeout: 2_000 });
    await vi.waitFor(() =>
      expect(s.stored('kara-phone').autoplay.music?.next).toEqual({ ref: mixPick }),
    );
  });
});

describe('[M1.shell/e] Play now on an episode while another show plays', () => {
  it('[M1.shell/e] autoplays the next episode of the show played now, not the show it replaced', async () => {
    const s = await server();
    const other = ref(
      'abs',
      (json(abs('index-show-2')) as { media: { episodes: { id: string }[] } }).media.episodes[0]!
        .id,
    );
    await s.ok(s.put('kara-phone', other, 'now'));
    await vi.waitFor(() => expect(s.stored('kara-phone').autoplay.spoken).toBeTruthy());

    const plan = await s.play('kara-phone', episode);
    expect(plan.next).toEqual(nextEpisode);
    expect(s.stored('kara-phone').queues.spoken.current?.ref).toEqual(episode);

    const next = await s.stepped('kara-phone', 'next');
    expect(next.currents.spoken?.ref).toEqual(nextEpisode);
  });
});

/**
 * [recorded], the episode play recorded for the serial show, as Audiobookshelf would answer it
 * for `episodeId` of `showId` under session `id`; with its close and a sync under that session.
 */
function episodePlayOf(showId: string, episodeId: string, id: string): Recording[] {
  const played = structuredClone(abs('episode-play'));
  played.call = `episode-play-${id}`;
  played.request.path = `/api/items/${showId}/play/${episodeId}`;
  Object.assign((played.response.body as { json: object }).json, {
    id,
    libraryItemId: showId,
    episodeId,
  });
  const closed = structuredClone(abs('episode-close'));
  closed.call = `episode-close-${id}`;
  closed.request.path = `/api/session/${id}/close`;
  return [played, closed, ...syncsFor([id])];
}

/** The recorded sync, answered under each of `ids`' sessions. */
function syncsFor(ids: string[]): Recording[] {
  return ids.map((id) => {
    const synced = structuredClone(abs('progress-sync'));
    synced.call = `sync-${id}`;
    synced.request.path = `/api/session/${id}/sync`;
    return synced;
  });
}

describe('[M1.shell/e] Play now on an episode while another show plays, as the web shell sends it', () => {
  const otherEpisode = ref(
    'abs',
    (json(abs('index-show-2')) as { media: { episodes: { id: string }[] } }).media.episodes[0]!.id,
  );
  const OTHER_SESSION = '00000000-0000-4000-8000-000000000002';
  const recordings = [
    ...episodePlayOf(otherShow.id, otherEpisode.id, OTHER_SESSION),
    ...syncsFor([(json(abs('episode-play')) as { id: string }).id]),
  ];
  const report = (seq: number, position: number, paused = false) => ({
    seq,
    position,
    listened: 1,
    paused,
  });

  it('[M1.shell/e] plays the next episode of the show played now once it ends, whatever lands late from the play it replaced', async () => {
    const s = await server({ recordings });
    const other = await s.play('kara-phone', otherEpisode);
    const otherId = other.progressTarget.playId;
    await s.progress('kara-phone', otherId, 0, 10);
    await s.progress('kara-phone', otherId, 1, 20);

    // Play now: the store closes the play it had, with a last report, then plans the episode.
    await s.ok(s.call('kara-phone', 'POST', `/api/play/${otherId}/close`, report(2, 21, true)));
    const plan = await s.play('kara-phone', episode);
    const playId = plan.progressTarget.playId;
    expect(plan.next).toEqual(nextEpisode);

    // A report from the replaced play, landing late, changes nothing.
    await s.call('kara-phone', 'POST', '/api/progress', { playId: otherId, ...report(3, 22) });
    await s.progress('kara-phone', playId, 0, 3);
    expect(s.stored('kara-phone').queues.spoken.current?.ref).toEqual(episode);

    // The episode ends: the store closes its play at its end, then steps on.
    const end = plan.tracks[0]!.duration;
    await s.ok(s.call('kara-phone', 'POST', `/api/play/${playId}/close`, report(1, end, true)));
    const next = await s.stepped('kara-phone', 'next');
    expect(next.currents.spoken?.ref).toEqual(nextEpisode);
  });
});

describe('[M1.shell/e] Play now after a Back while another show plays', () => {
  it('[M1.shell/e] plays the next episode of the show played now, not the episode Back left', async () => {
    const s = await server();
    const eps = (json(abs('index-show-2')) as { media: { episodes: { id: string }[] } }).media
      .episodes;
    const left = ref('abs', eps[0]!.id);
    await s.ok(s.put('kara-phone', ref('abs', eps[1]!.id), 'now'));
    await s.ok(s.put('kara-phone', left, 'now'));
    await s.stepped('kara-phone', 'back');

    const plan = await s.play('kara-phone', episode);
    expect(plan.next).toEqual(nextEpisode);
    expect(s.stored('kara-phone').queues.spoken.user).toEqual([]);
    expect(s.stored('kara-phone').history.map((h) => h.ref)).toContainEqual(left);

    const next = await s.stepped('kara-phone', 'next');
    expect(next.currents.spoken?.ref).toEqual(nextEpisode);
  });
});

describe('an episode plays through its show', () => {
  it('opens the episode’s session on its show, and streams the episode’s own file', async () => {
    const s = await server();
    const plan = await s.play('kara-phone', episode);
    expect(plan.tracks.map((t) => t.url)).toEqual([`/api/media/abs:${episode.id}/tracks/0`]);

    const streamed = await s.call('kara-phone', 'GET', plan.tracks[0]!.url);
    expect(streamed.statusCode).toBe(200);
    expect(s.sent).toContain(`GET ${abs('episode-file').request.path}`);
    expect(s.stored('kara-phone').queues.spoken.current?.ref).toEqual(episode);
  });
});

/** A recorded Jellyfin track's label: its title, its artists and its length in seconds. */
const trackLabel = (t: (typeof albumTracks)[number]) => ({
  title: t.Name,
  sub: (t.ArtistItems ?? []).map((a) => a.Name).join(', '),
  duration: t.RunTimeTicks! / 10_000_000,
});

describe('[M1.shell] what a plan names', () => {
  it('names a book by its title and author, with its art, as spoken', async () => {
    const s = await server();
    expect((await s.play('kara-phone', bookRef)).meta).toEqual({
      title: 'Three Poems from “Wild Angels”',
      sub: 'Ursula K. Le Guin',
      art: `/api/media/abs:${book.id}/art`,
      variant: 'spoken',
    });
  });

  it('names an episode by its title and its show, with the show’s art, as spoken', async () => {
    const s = await server();
    expect((await s.play('kara-phone', episode)).meta).toEqual({
      title: 'The Marshall Islands, Part Two: For the Good of Humanity and to End All Wars',
      sub: 'Marshall Islands: After the Bomb Dropped',
      art: `/api/media/abs:${show.id}/art`,
      variant: 'spoken',
    });
  });

  it('names a Jellyfin track by its title and artist, with its album’s art, as music', async () => {
    const s = await server();
    expect((await s.play('kara-phone', tracks[0]!)).meta).toEqual({
      title: 'Femininomenon',
      sub: 'Chappell Roan',
      art: `/api/media/jellyfin:${album.id}/art`,
      variant: 'music',
    });
  });

  it('names an album by its title and album artist, with its art, as music', async () => {
    const s = await server();
    expect((await s.play('kara-phone', album)).meta).toEqual({
      title: 'The Rise and Fall of a Midwest Princess',
      sub: 'Chappell Roan',
      art: `/api/media/jellyfin:${album.id}/art`,
      variant: 'music',
    });
  });

  it('names a book the index does not hold, with no art, since the art route would not serve it', async () => {
    const s = await server();
    const unindexed = ref('abs', abs('item-play').request.path.split('/')[3]!);
    expect((await s.play('kara-phone', unindexed)).meta).toEqual({
      title: 'Exhalation - Stories',
      sub: 'Ted Chiang',
      art: null,
      variant: 'spoken',
    });
  });
});

describe('[M1.shell] GET /api/queues/{type} answers the queue page', () => {
  it('labels the current entry and your queue from the index: title, artists and length', async () => {
    const s = await server();
    await s.ok(s.put('kara-phone', album, 'now'));
    await s.ok(s.put('kara-phone', lone, 'next'));

    const view = await s.queue('kara-phone', 'music');
    expect(view.current).toMatchObject({ ref: tracks[0], ...trackLabel(albumTracks[0]!) });
    expect(view.user[0]).toMatchObject({ ref: lone, ...trackLabel(otherTracks[0]!) });
    expect(view.user.slice(1)).toEqual(
      albumTracks.slice(1).map((t) => expect.objectContaining({ ...trackLabel(t) })),
    );
    expect(view.autoplay).toBeNull();
    expect(view.played).toEqual([]);
  });

  it('labels a book’s chapter entries with the chapter, under the book’s title', async () => {
    const s = await server();
    await s.ok(s.put('kara-phone', bookRef, 'now'));

    const view = await s.queue('kara-phone', 'spoken');
    const [first, second] = chapters;
    expect(view.current).toMatchObject({
      ref: bookRef,
      chapter: 0,
      title: first!.title,
      sub: 'Three Poems from “Wild Angels”',
      duration: first!.end - first!.start,
    });
    expect(view.user[0]).toMatchObject({ chapter: 1, title: second!.title });
  });

  it('labels an episode with its show', async () => {
    const s = await server();
    await s.ok(s.put('kara-phone', episode, 'now'));

    expect((await s.queue('kara-phone', 'spoken')).current).toMatchObject({
      ref: episode,
      title: 'The Marshall Islands, Part Two: For the Good of Humanity and to End All Wars',
      sub: 'Marshall Islands: After the Bomb Dropped',
    });
  });

  it('names autoplay’s kept pick, labelled, without asking an upstream for it again', async () => {
    const s = await server();
    await s.ok(s.put('kara-phone', album, 'now'));
    const q = await s.queue('kara-phone', 'music');
    await s.ok(s.call('kara-phone', 'PUT', '/api/queues/music', { rev: q.rev, user: [] }));
    await s.autoplayed('kara-phone');

    const asked = s.sent.length;
    const view = await s.queue('kara-phone', 'music');
    expect(view.autoplay).toEqual({ ref: tracks[1], ...trackLabel(albumTracks[1]!) });
    expect(s.sent.slice(asked)).toEqual([]);
  });

  it('lists the session’s newest 20 plays, newest last, each labelled', async () => {
    const s = await server();
    await s.ok(s.put('kara-phone', album, 'now'));
    for (let n = 0; n < 13; n += 1) await s.stepped('kara-phone', 'next');
    await s.ok(s.put('kara-phone', album, 'now'));
    for (let n = 0; n < 13; n += 1) await s.stepped('kara-phone', 'next');
    const history = s.stored('kara-phone').history;
    expect(history.length).toBeGreaterThan(20);

    const view = await s.queue('kara-phone', 'music');
    expect(view.played.map((p) => p.seq)).toEqual(history.slice(-20).map((h) => h.seq));
    const last = history.at(-1)!;
    const track = albumTracks.find((t) => t.Id === last.ref.id)!;
    expect(view.played.at(-1)).toEqual({
      seq: last.seq,
      queue: 'music',
      ref: last.ref,
      playedAt: last.playedAt,
      ...trackLabel(track),
    });
  });

  it('labels a track the index does not hold from Jellyfin, as the person', async () => {
    const s = await server();
    await s.ok(s.put('kara-phone', album, 'now'));
    removeItem(s.db, 'jellyfin', tracks[0]!.id, emptyCounts());

    const view = await s.queue('kara-phone', 'music');
    expect(view.current).toMatchObject({ ref: tracks[0], ...trackLabel(albumTracks[0]!) });
    expect(s.sent).toContain(`GET /Items/${tracks[0]!.id}`);
  });

  it('labels a book the index does not hold, chapter by chapter, from Audiobookshelf as the person', async () => {
    const s = await server();
    await s.ok(s.put('kara-phone', bookRef, 'now'));
    removeItem(s.db, 'abs', book.id, emptyCounts());

    const view = await s.queue('kara-phone', 'spoken');
    const [first, second] = chapters;
    expect(view.current).toMatchObject({
      ref: bookRef,
      chapter: 0,
      title: first!.title,
      sub: 'Three Poems from “Wild Angels”',
      duration: first!.end - first!.start,
    });
    expect(view.user[0]).toMatchObject({ chapter: 1, title: second!.title });
    expect(s.sent).toContain(`GET /api/items/${book.id}`);
  });

  it('labels an episode the index does not hold with its show, finding the show from the person’s progress on Audiobookshelf', async () => {
    const s = await server({ recordings: [abs('me-finished')] });
    const first = show.mediaType === 'podcast' ? show.media.episodes[0]! : undefined;
    const ref1 = ref('abs', first!.id);
    await s.ok(s.put('kara-phone', ref1, 'now'));
    removeItem(s.db, 'abs', first!.id, emptyCounts());

    const view = await s.queue('kara-phone', 'spoken');
    expect(view.current).toMatchObject({
      ref: ref1,
      title: first!.title,
      sub: show.media.metadata.title,
      duration: first!.audioFile?.duration ?? null,
    });
    expect(s.sent).toEqual(expect.arrayContaining(['GET /api/me', `GET /api/items/${show.id}`]));
  });
});

describe('[M1.shell] a progress answer cuts the plan where the session plays something else next', () => {
  it('says nothing while the album plays on, and the end of its track once an item is put next', async () => {
    const s = await server();
    const plan = await s.play('kara-phone', album);
    const { playId } = plan.progressTarget;
    const before = await s.progress('kara-phone', playId, 0, plan.tracks[2]!.offset + 5);
    expect(before.endAt).toBeUndefined();

    await s.ok(s.put('kara-phone', lone, 'next'));
    const after = await s.progress('kara-phone', playId, 1, plan.tracks[2]!.offset + 6);
    expect(after.endAt).toBe(plan.tracks[3]!.offset);
  });

  it('cuts a book at the end of its chapter once an episode is put next', async () => {
    const s = await server();
    const plan = await s.play('kara-phone', bookRef);
    const { playId } = plan.progressTarget;
    await s.progress('kara-phone', playId, 0, plan.chapters[1]!.start + 3);
    await s.ok(s.put('kara-phone', episode, 'next'));

    const answer = await s.progress('kara-phone', playId, 1, plan.chapters[1]!.start + 4);
    expect(answer.endAt).toBe(plan.chapters[2]!.start);
  });

  it('stops an album at once when a report is already past the end of its track', async () => {
    const s = await server();
    const plan = await s.play('kara-phone', album);
    const { playId } = plan.progressTarget;
    await s.progress('kara-phone', playId, 0, plan.tracks[2]!.offset + 5);
    await s.ok(s.put('kara-phone', lone, 'next'));
    await s.progress('kara-phone', playId, 1, plan.tracks[2]!.offset + 6);

    const late = plan.tracks[3]!.offset + 3;
    const answer = await s.progress('kara-phone', playId, 2, late);
    expect(answer.endAt).toBe(late);
  });

  it('stops a book at once when a report is already past the end of its chapter', async () => {
    const s = await server();
    const plan = await s.play('kara-phone', bookRef);
    const { playId } = plan.progressTarget;
    await s.progress('kara-phone', playId, 0, plan.chapters[1]!.start + 3);
    await s.ok(s.put('kara-phone', episode, 'next'));
    await s.progress('kara-phone', playId, 1, plan.chapters[1]!.start + 4);

    const late = plan.chapters[2]!.start + 2;
    const answer = await s.progress('kara-phone', playId, 2, late);
    expect(answer.endAt).toBe(late);
  });

  it('says nothing on the plan’s last entry, where the plan ends anyway', async () => {
    const s = await server();
    const plan = await s.play('kara-phone', album);
    const last = plan.tracks.at(-1)!;
    await s.progress('kara-phone', plan.progressTarget.playId, 0, last.offset + 5);
    await s.ok(s.put('kara-phone', lone, 'next'));

    const answer = await s.progress('kara-phone', plan.progressTarget.playId, 1, last.offset + 6);
    expect(answer.endAt).toBeUndefined();
  });
});

describe('[M1.shell] a Next or Back inside an album plans the rest of it as one gapless plan', () => {
  const urls = (refs: MediaRef[]) => refs.map((t) => `/api/media/jellyfin:${t.id}/tracks/0`);

  it('plans tracks 2 to the last, in order, starting at track 2, after a Next from track 1', async () => {
    const s = await server();
    const whole = await s.play('kara-phone', album);
    expect((await s.stepped('kara-phone', 'next')).currents.music?.ref).toEqual(tracks[1]);

    const plan = await s.play('kara-phone', tracks[1]!);
    expect(plan.tracks.map((t) => t.url)).toEqual(urls(tracks.slice(1)));
    expect(plan.startAt).toBe(plan.tracks[0]!.offset);
    expect(plan.tracks[1]!.offset).toBeCloseTo(plan.tracks[0]!.duration, 6);
    expect(plan.meta).toEqual(whole.meta);
  });

  it('moves the session on through the album as the plan reports from a later track', async () => {
    const s = await server();
    await s.play('kara-phone', album);
    await s.stepped('kara-phone', 'next');
    const plan = await s.play('kara-phone', tracks[1]!);

    await s.progress('kara-phone', plan.progressTarget.playId, 0, plan.tracks[1]!.offset + 5);
    expect(s.stored('kara-phone').queues.music.current?.ref).toEqual(tracks[2]);
    expect(s.stored('kara-phone').history.map((h) => h.ref)).toEqual(tracks.slice(0, 2));
  });

  it('plans from the track Back returned to on to the album’s last', async () => {
    const s = await server();
    const whole = await s.play('kara-phone', album);
    await s.progress('kara-phone', whole.progressTarget.playId, 0, whole.tracks[2]!.offset + 5);
    expect((await s.stepped('kara-phone', 'back')).currents.music?.ref).toEqual(tracks[1]);

    const plan = await s.play('kara-phone', tracks[1]!);
    expect(plan.tracks.map((t) => t.url)).toEqual(urls(tracks.slice(1)));
    expect(plan.startAt).toBe(0);
  });

  it('plans the track alone when the session plays something else after it', async () => {
    const s = await server();
    await s.play('kara-phone', album);
    await s.ok(s.put('kara-phone', lone, 'next'));

    const plan = await s.play('kara-phone', tracks[0]!);
    expect(plan.tracks.map((t) => t.url)).toEqual(urls([tracks[0]!]));
  });
});
