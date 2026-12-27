/**
 * A followed channel's videos before Audiobookshelf has them, on the recorded index and upstreams of
 * adapters/http/listsServer.ts with a channel's show added: nothing here is recorded for an awaited
 * episode, so any call to Audiobookshelf that names one fails.
 */
import {
  CommandsAnswer,
  ItemDetail,
  type MediaRef,
  mediaRefKey,
  PlaybackPlan,
  SessionView,
  Skips,
} from '@auralis/schema';
import { type FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AdapterError } from '../adapters/http/fetch.js';
import { type Told, told } from '../adapters/http/commands.js';
import { index, listsServer, ref } from '../adapters/http/listsServer.js';
import type { IndexRow } from '../libraryIndex/rows.js';
import { emptyCounts, episodesInOrder, indexedRow } from '../libraryIndex/store.js';
import { DIRECT_IDLE_MS } from '../routes/openPlays.js';
import { type Db, openDatabase } from '../store/connection.js';
import { heldOf, keepHeld, owedSince } from '../store/heldProgress.js';
import { keepChannel, keepUploads, videoLeftOut, videoReady } from '../store/youtube.js';
import { applyAbsTree, PLAYING_MS, showAwaited } from './awaited.js';
import { YoutubeResting } from './channels.js';
import { followedChannels } from './flag.js';
import { VideoSkips } from './skips.js';

const CHANNEL = 'UCaaaaaaaaaaaaaaaaaaaaaa';
const FEED = `http://auralis:8788/feeds/youtube/${CHANNEL}.xml`;
const SHOW = ref('cats-show');
const NOW = Date.UTC(2026, 11, 27);
const video = (n: number) => `video000${String(n).padStart(3, '0')}`;
const awaited = (n: number) => ref(`youtube-${video(n)}`);

const row = (more: Pick<IndexRow, 'id' | 'kind' | 'title'> & Partial<IndexRow>): IndexRow => ({
  source: 'abs',
  parentId: null,
  libraryId: null,
  creators: [],
  series: [],
  genres: [],
  position: null,
  disc: null,
  duration: null,
  year: null,
  publishedAt: null,
  upstreamVersion: '1',
  ids: {},
  episodeOrder: null,
  hasArt: false,
  hasLyrics: false,
  ...more,
});
/** Audiobookshelf's own episode of video `n`, by the address its feed gives it, or by nothing. */
const real = (n: number, more: Partial<IndexRow> = {}) =>
  row({
    id: `real-${n}`,
    kind: 'episode',
    title: `Video ${n}`,
    parentId: SHOW.id,
    duration: 1000 + n,
    publishedAt: Date.UTC(2026, 11, n),
    ids: { enclosure_url: `http://auralis:8788/feeds/youtube/${CHANNEL}/${video(n)}.webm` },
    ...more,
  });

let db: Db;
let apps: FastifyInstance[];

/** The show as Audiobookshelf has it, with these episodes. */
const read = (episodes: IndexRow[], now = NOW) => {
  const top = row({
    id: SHOW.id,
    kind: 'show',
    title: 'Cats',
    episodeOrder: 'episodic',
    ids: { feed_url: FEED },
  });
  applyAbsTree(db, { top, children: episodes }, now, emptyCounts());
};
const ready = (n: number) =>
  videoReady(
    db,
    {
      id: video(n),
      title: `Video ${n}`,
      description: 'Cats & dogs\nand more',
      publishedAt: Date.UTC(2026, 11, n),
      live: false,
      art: null,
    },
    { mime: 'audio/webm', size: 5 },
  );
const shown = () => episodesInOrder(db, SHOW.id).map(({ id }) => id);
const upload = (n: number) => ({ id: video(n), title: `Video ${n}`, duration: 1000 + n });

beforeEach(() => {
  db = openDatabase(':memory:');
  apps = [];
  index(db);
  keepChannel(db, { id: CHANNEL, title: 'Cats', handle: null, description: null, art: null });
  keepUploads(db, CHANNEL, [4, 3, 2, 1].map(upload));
  ready(4);
});
afterEach(async () => {
  await Promise.all(apps.map((app) => app.close()));
  db.close();
});

describe('[M3.ytshows] a channel’s videos Audiobookshelf has no episode of yet', () => {
  it('all show as soon as its show is read, the undated after the dated in YouTube’s order', () => {
    read([]);
    expect(shown()).toEqual([4, 3, 2, 1].map((n) => awaited(n).id));
    expect(indexedRow(db, 'abs', awaited(3).id)).toMatchObject({
      title: 'Video 3',
      duration: 1003,
      publishedAt: null,
    });
    expect(followedChannels(db)).toEqual([]);
    ready(3);
    showAwaited(db, SHOW.id, NOW, emptyCounts());
    expect(indexedRow(db, 'abs', awaited(3).id)?.publishedAt).toBe(Date.UTC(2026, 11, 3));
    expect(shown()).toEqual([4, 3, 2, 1].map((n) => awaited(n).id));
  });

  it('leave out what will never play, and a new upload until it has its date', () => {
    keepUploads(db, CHANNEL, [5, 4, 3, 2, 1].map(upload));
    videoLeftOut(db, video(2));
    read([]);
    expect(shown()).toEqual([4, 3, 1].map((n) => awaited(n).id));
    ready(5);
    showAwaited(db, SHOW.id, NOW, emptyCounts());
    expect(shown()).toEqual([5, 4, 3, 1].map((n) => awaited(n).id));
  });

  it('give way to Audiobookshelf’s own, known by its address, its guid or its title and length', () => {
    db.prepare("UPDATE youtube_videos SET title = 'Livestream' WHERE video_id IN (?, ?)").run(
      video(1),
      video(2),
    );
    db.prepare('UPDATE youtube_videos SET duration = 7200 WHERE video_id = ?').run(video(2));
    read([]);
    read([
      real(4),
      real(3, { ids: { guid: `youtube:${video(3)}` } }),
      real(1, { title: 'Livestream', ids: {}, duration: 1001.4 }),
    ]);
    expect(new Set(shown())).toEqual(new Set(['real-4', 'real-3', 'real-1', awaited(2).id]));
  });

  it('stay where a title alone does not say which video an episode is', () => {
    const named = db.prepare('UPDATE youtube_videos SET title = ? WHERE video_id = ?');
    for (const [n, title] of [
      [1, 'Livestream'],
      [2, 'Livestream'],
      [3, '???'],
    ] as const) {
      named.run(title, video(n));
    }
    const file = (n: number, more: Partial<IndexRow>) => real(n, { ids: {}, ...more });
    const all = [4, 3, 2, 1].map((n) => awaited(n).id);
    for (const episode of [
      file(1, { title: 'Livestream', duration: 7200 }),
      file(1, { title: 'Livestream', duration: 1001.5 }),
      file(1, { title: 'Video 4', duration: null }),
      file(3, { title: '!!!' }),
    ]) {
      read([episode]);
      expect(shown()).toEqual(expect.arrayContaining([episode.id, ...all]));
    }
    // Two files of one video: neither is known to be it.
    read([file(4, {}), file(4, { id: 'copy' })]);
    expect(shown()).toEqual(expect.arrayContaining(['real-4', 'copy', ...all]));
  });

  it('stay the episode they were once matched to, until its address says it is another video', () => {
    read([real(4, { ids: {} })]);
    expect(shown()).not.toContain(awaited(4).id);
    read([real(4, { ids: {}, title: 'Renamed', duration: 9 })]);
    expect(shown()).not.toContain(awaited(4).id);
    read([real(4, { ids: real(3).ids })]);
    expect(shown()).toContain(awaited(4).id);
    expect(shown()).not.toContain(awaited(3).id);
  });

  it('are nothing to a show that is no channel', () => {
    const before = indexedRow(db, 'abs', SHOW.id);
    expect(before).toBeUndefined();
    applyAbsTree(
      db,
      { top: row({ id: 'other', kind: 'show', title: 'Other' }), children: [] },
      NOW,
      emptyCounts(),
    );
    expect(episodesInOrder(db, 'other')).toEqual([]);
  });
});

/** What YouTube was asked for, and whether it answers. */
async function server(youtube: { asked: string[]; resting?: boolean } = { asked: [] }) {
  read([]);
  const s = await listsServer(db, {
    now: NOW,
    youtube: {
      mediaDir: null,
      channels: {
        audio: (id: string, range?: string) => {
          youtube.asked.push(`${id} ${range ?? 'whole'}`);
          if (youtube.resting === true) return Promise.reject(new YoutubeResting(NOW + 1));
          return Promise.resolve({
            status: 206,
            headers: { 'content-type': 'audio/mp4', 'content-range': 'bytes 0-3/4' },
            body: new Response('cats').body!,
          });
        },
      } as never,
      skips: new VideoSkips({
        now: () => NOW,
        client: {
          segments: async (id) => {
            youtube.asked.push(`skips ${id}`);
            if (youtube.resting === true) throw new AdapterError('timeout', 'GET /', 'too slow');
            return [
              { category: 'sponsor', actionType: 'skip', segment: [30, 90], videoDuration: 1004 },
            ];
          },
        },
      }),
    },
  });
  apps.push(s.app);
  const kara = s.users.kara!;
  const play = async (at: MediaRef) =>
    s.ok(await s.call('POST', '/play', { ref: at }), PlaybackPlan);
  const tell = async (...commands: Told[]) =>
    s.ok(await s.call('POST', '/sessions/this/commands', told(...commands)), CommandsAnswer);
  const report = (playId: string, seq: number, position: number) =>
    s.call('POST', '/progress', { playId, seq, position, listened: 5, paused: false });
  const session = async () => s.ok(await s.call('GET', '/sessions/this'), SessionView);
  const page = async (at: MediaRef) =>
    s.ok(await s.call('GET', `/items/${mediaRefKey(at)}`), ItemDetail);
  return { ...s, youtube, kara, play, tell, report, session, page };
}

describe('[M3.ytshows] an episode Audiobookshelf does not have yet', () => {
  it('plays from YouTube, keeps its place here, and names itself on its page', async () => {
    const s = await server();
    const plan = await s.play(awaited(4));
    expect(plan).toMatchObject({
      meta: { title: 'Video 4', sub: 'Cats', youtube: true },
      tracks: [{ url: `/api/media/abs:youtube-${video(4)}/tracks/0`, mime: 'audio/mp4' }],
      startAt: 0,
    });
    s.clock.now += 60_000;
    expect(await s.report(plan.progressTarget.playId, 1, 300)).toMatchObject({ status: 200 });
    expect((await s.play(awaited(4))).startAt).toBe(300);
    const page = await s.page(awaited(4));
    expect(page.episode?.description).toBe('Cats &amp; dogs<br/>and more');
    expect(page.progress).toBeCloseTo(300 / 1004);
    const { episodes } = await s.page(SHOW);
    expect(episodes.map(({ title }) => title)).toEqual([
      'Video 4',
      'Video 3',
      'Video 2',
      'Video 1',
    ]);
    expect(s.sent.filter((call) => !call.startsWith('GET /api/me'))).toEqual([]);
  });

  it('has the same notes once it is Audiobookshelf’s own, which has none', async () => {
    const s = await server();
    read([real(4)]);
    expect((await s.page(ref('real-4'))).episode?.description).toBe('Cats &amp; dogs<br/>and more');
    expect(s.sent.filter((call) => call.includes(SHOW.id))).toEqual([]);
  });

  it('says that YouTube is resting before anything plays', async () => {
    const s = await server({ asked: [], resting: true });
    expect(await s.call('POST', '/play', { ref: awaited(4) })).toEqual({
      status: 503,
      body: { error: 'youtube_resting' },
    });
  });

  it('is marked played and unplayed here', async () => {
    const s = await server();
    const path = `/played/abs:youtube-${video(3)}`;
    expect(await s.call('PUT', path)).toMatchObject({ status: 200 });
    expect((await s.page(awaited(3))).episode).toMatchObject({ finished: true, played: true });
    expect(await s.call('DELETE', path)).toMatchObject({ status: 200 });
    expect((await s.page(awaited(3))).episode).toMatchObject({ finished: false, played: false });
    expect(s.sent.filter((call) => !call.startsWith('GET /api/me'))).toEqual([]);
  });

  it('gives its place in the queue and in itself to Audiobookshelf’s, once nobody plays it', async () => {
    const s = await server();
    await s.tell({ type: 'add', refs: [{ ref: awaited(4) }], how: 'now' });
    const { current } = (await s.session()).queues.spoken;
    expect(current?.ref).toEqual(awaited(4));
    const plan = await s.play(awaited(4));
    s.clock.now += 60_000;
    await s.report(plan.progressTarget.playId, 1, 300);

    // Audiobookshelf has it, but the player is in the middle of it.
    read([real(4)], s.clock.now);
    expect(shown()).toContain(awaited(4).id);
    expect(shown()).not.toContain('real-4');

    s.clock.now += PLAYING_MS;
    read([real(4)], s.clock.now);
    expect(shown()).toEqual(['real-4', ...[3, 2, 1].map((n) => awaited(n).id)]);
    expect((await s.session()).queues.spoken.current).toMatchObject({
      itemId: current!.itemId,
      ref: ref('real-4'),
    });
    expect(heldOf(db, s.kara, ref('real-4'))?.position).toBe(300);
    expect(owedSince(db, s.kara, s.clock.now)).toEqual([ref('real-4')]);

    // An app that still knows it by the old id reaches the new one, and its audio goes on.
    expect((await s.page(awaited(4))).ref).toEqual(ref('real-4'));
    s.youtube.asked = [];
    const audio = await s.app.inject({
      url: `/api/media/abs:youtube-${video(4)}/tracks/0`,
      headers: s.as('kara'),
    });
    expect([audio.statusCode, audio.body]).toEqual([206, 'cats']);
    expect(s.youtube.asked).toEqual([`${video(4)} whole`]);
  });

  it('takes its place and its mark back when Audiobookshelf has it no more, and on to a new id', async () => {
    const s = await server();
    const place = (at: MediaRef) => heldOf(db, s.kara, at)?.position;
    const hold = (at: MediaRef, position: number, when: number) =>
      keepHeld(db, s.kara, at, { position, duration: 1004 }, when);
    hold(awaited(4), 300, NOW - 2 * PLAYING_MS);
    await s.call('PUT', `/played/abs:youtube-${video(3)}`);
    s.clock.now += PLAYING_MS;
    read([real(4), real(3)], s.clock.now);
    expect(place(ref('real-4'))).toBe(300);

    read([], s.clock.now);
    expect(place(awaited(4))).toBe(300);
    expect((await s.page(awaited(3))).episode).toMatchObject({ played: true });

    // Listened on meanwhile: the newest place wins over one still held of the old episode.
    hold(ref('real-4'), 300, NOW - 2 * PLAYING_MS);
    hold(awaited(4), 700, s.clock.now);
    s.clock.now += PLAYING_MS;
    read([real(4)], s.clock.now);
    expect(place(ref('real-4'))).toBe(700);

    read([real(4, { id: 'again-4' })], s.clock.now);
    expect(place(ref('again-4'))).toBe(700);
    expect(place(ref('real-4'))).toBeUndefined();
  });

  it('moves what is held of each video with it when episodes turn out to be one another’s', async () => {
    const s = await server();
    const place = (at: MediaRef) => heldOf(db, s.kara, at)?.position;
    const hold = (at: MediaRef, position: number) =>
      keepHeld(db, s.kara, at, { position, duration: 1004 }, NOW - 2 * PLAYING_MS);
    // Audiobookshelf's first episode is taken for video 3 by its title, and is video 4, the newer one.
    read([real(3, { id: 'one', ids: {} })]);
    hold(ref('one'), 300);
    hold(awaited(4), 400);
    await s.tell({ type: 'add', refs: [{ ref: ref('one') }, { ref: awaited(4) }], how: 'end' });
    const queued = async () => {
      const { current, user } = (await s.session()).queues.spoken;
      return [...(current === null ? [] : [current]), ...user].map((entry) => entry.ref.id);
    };
    expect(await queued()).toEqual(['one', awaited(4).id]);
    read([real(4, { id: 'one' }), real(3, { id: 'two' })]);
    expect([place(ref('two')), place(ref('one'))]).toEqual([300, 400]);
    expect(await queued()).toEqual(['two', 'one']);

    read([real(3, { id: 'one' }), real(4, { id: 'two' })]);
    expect([place(ref('one')), place(ref('two'))]).toEqual([300, 400]);
    expect(await queued()).toEqual(['one', 'two']);
  });

  it('says what to pass over in it, before Audiobookshelf has it and after, to who may open it', async () => {
    const s = await server();
    const skips = (at: MediaRef, name?: string) =>
      s.call('GET', `/skips/${mediaRefKey(at)}`, undefined, name);
    const sponsor = [{ kind: 'sponsor', start: 30, end: 90 }];
    expect(s.ok(await skips(awaited(4)), Skips)).toEqual({ ref: awaited(4), skips: sponsor });
    read([real(4)]);
    expect(s.ok(await skips(ref('real-4')), Skips).skips).toEqual(sponsor);
    expect(s.youtube.asked).toEqual([`skips ${video(4)}`]);
    // The show itself is no episode, and costs no question.
    expect(s.ok(await skips(SHOW), Skips).skips).toEqual([]);
    expect(await skips(ref('nothing'))).toMatchObject({ status: 404 });
    expect(await skips(ref('real-4'), 'otto')).toMatchObject({ status: 404 });
    s.youtube.resting = true;
    expect(await skips(awaited(3))).toMatchObject({ status: 502 });
  });

  it('is found by its old id in a query too', async () => {
    const s = await server();
    read([real(4)]);
    const old = await s.call('GET', `/bookmarks?ref=${mediaRefKey(awaited(4))}`);
    expect(old).toEqual(await s.call('GET', '/bookmarks?ref=abs:real-4'));
  });

  it('is still played by a play open when it could move, which its session follows', async () => {
    const s = await server();
    await s.tell({ type: 'add', refs: [{ ref: awaited(4) }], how: 'now' });
    const plan = await s.play(awaited(4));
    s.clock.now += 60_000;
    await s.report(plan.progressTarget.playId, 1, 300);
    s.clock.now += DIRECT_IDLE_MS;
    read([real(4)], s.clock.now);
    await s.report(plan.progressTarget.playId, 2, 360);
    expect(db.prepare('SELECT position_ms FROM runs').pluck().all()).toEqual([360_000]);
  });
});
