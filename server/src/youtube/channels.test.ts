import { type AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { YoutubeBlocked } from '../adapters/youtube/client.js';
import type { YtUpload, YtVideo } from '../adapters/youtube/schemas.js';
import { ExtractorFailure } from '../music/extractor.js';
import { StreamFailure } from '../music/streamCache.js';
import type { StreamAnswer } from '../music/streamCache.js';
import { episodesInOrder } from '../libraryIndex/store.js';
import { addClaim } from '../store/claims.js';
import { type Db, openDatabase } from '../store/connection.js';
import { keepHeld } from '../store/heldProgress.js';
import { upsertUser } from '../store/users.js';
import {
  Channels,
  FIRST_AUDIO_REST_MS,
  FIRST_REST_MS,
  LONGEST_REST_MS,
  NoSuchVideo,
  READ_EVERY_MS,
  YoutubeResting,
} from './channels.js';
import { feedServer } from './server.js';

const CHANNEL = 'UCaaaaaaaaaaaaaaaaaaaaaa';
const ORIGIN = 'http://auralis:8788';
const FEED = `${ORIGIN}/feeds/youtube/${CHANNEL}.xml`;
const SIZE = 5_000_000;
const video = (n: number) => `video000${String(n).padStart(3, '0')}`;
const upload = (n: number): YtUpload => ({ id: video(n), title: `Video ${n}`, duration: 60 + n });

let db: Db;
let at: number;
/** What the fake YouTube holds and does, changed by each test. */
let tube: {
  uploads: YtUpload[];
  live: Set<string>;
  blocked: boolean;
  audio: (id: string) => ExtractorFailure | StreamFailure | null;
  asked: string[];
};
let reindexed: string[];
/** How many episodes the feed listed each time the stubs were told. */
let told: number[];
let channels: Channels;

const page = <T>(name: string, value: () => T) => {
  tube.asked.push(name);
  return tube.blocked ? Promise.reject(new YoutubeBlocked()) : Promise.resolve(value());
};

beforeEach(() => {
  db = openDatabase(':memory:');
  at = Date.parse('2026-12-24T12:00:00Z');
  reindexed = [];
  told = [];
  tube = {
    uploads: [upload(3), upload(2), upload(1)],
    live: new Set(),
    blocked: false,
    audio: () => null,
    asked: [],
  };
  channels = new Channels({
    db,
    origin: ORIGIN,
    now: () => at,
    log: { info: () => {}, warn: () => {} },
    reindex: (id) => Promise.resolve(void reindexed.push(id)),
    tell: () => Promise.resolve(void told.push(listed().length)),
    client: {
      search: () => page('search', () => []),
      named: () => page('named', () => null),
      channel: (id) =>
        page('channel', () =>
          id === CHANNEL
            ? { id, title: 'Cats & dogs', handle: '@cats', description: 'All <cats>', art: null }
            : null,
        ),
      uploads: () => page('uploads', () => tube.uploads),
      video: (id) =>
        page(`video ${id}`, (): YtVideo | null => ({
          id,
          title: tube.uploads.find((u) => u.id === id)?.title ?? id,
          description: 'About it',
          publishedAt: Date.parse('2026-12-01T10:00:00Z') + Number(id.slice(5)) * 86_400_000,
          live: tube.live.has(id),
          art: null,
        })),
    },
    music: {
      holdsEpisode: () => false,
      openEpisode: (id, range): Promise<StreamAnswer> => {
        tube.asked.push(`audio ${id}`);
        const failure = tube.audio(id);
        if (failure !== null) return Promise.reject(failure);
        return Promise.resolve({
          status: 206,
          headers: {
            'content-type': 'audio/webm',
            'content-range': `bytes 0-3/${SIZE}`,
            'content-length': '4',
          },
          body: new Response(range ?? 'none').body!,
        });
      },
    },
  });
});

/** Makes the channel's show one the household holds and Ana follows. */
function follow() {
  const ana = upsertUser(db, { username: 'ana', role: 'member' }).id;
  db.prepare(
    `INSERT INTO index_items (source, upstream_id, kind, title, creators, series, genres,
       content_hash, version, created_at, updated_at)
     VALUES ('abs', 'show', 'show', 'Cats', '[]', '[]', '[]', 'h', 1, 1, 1)`,
  ).run();
  db.prepare(
    "INSERT INTO index_ids (source, upstream_id, scheme, value) VALUES ('abs', 'show', 'feed_url', ?)",
  ).run(FEED);
  addClaim(db, ana, { source: 'abs', id: 'show' }, 'subscribed', 0);
}

const listed = () =>
  [...(channels.feed(CHANNEL) ?? '').matchAll(/youtube:([\w-]+)</g)].map(([, id]) => id);

describe('[M3.ytshows] opening a channel', () => {
  it('readies its newest video alone, and answers its feed', async () => {
    expect(await channels.open(CHANNEL)).toBe(FEED);
    expect(listed()).toEqual([video(3)]);
    const feed = channels.feed(CHANNEL)!;
    expect(feed).toContain('<title>Cats &amp; dogs</title>');
    expect(feed).toContain(
      `<enclosure url="${ORIGIN}/feeds/youtube/${CHANNEL}/${video(3)}.webm" length="${SIZE}" type="audio/webm"/>`,
    );
    expect(tube.asked).toEqual(['channel', 'uploads', `video ${video(3)}`, `audio ${video(3)}`]);
  });

  it('passes over a stream for the next video', async () => {
    tube.live.add(video(3));
    await channels.open(CHANNEL);
    expect(listed()).toEqual([video(2)]);
  });

  it('answers null for no channel, and for one with nothing to play', async () => {
    expect(await channels.open('UCbbbbbbbbbbbbbbbbbbbbbb')).toBeNull();
    tube.uploads = [];
    expect(await channels.open(CHANNEL)).toBeNull();
  });
});

describe('[M3.ytshows] the job', () => {
  it('asks nothing for a channel nobody follows, and tells the stubs nothing', async () => {
    await channels.open(CHANNEL);
    tube.asked = [];
    await channels.turn();
    expect(tube.asked).toEqual([]);
    expect(told).toEqual([]);
  });

  it('tells the stubs of the first episode, of ten times as many each time, and of the last', async () => {
    tube.uploads = Array.from({ length: 30 }, (_, n) => upload(30 - n));
    await channels.open(CHANNEL);
    follow();
    for (let n = 0; n < 40; n += 1) await channels.turn();
    expect(told).toEqual([1, 10, 30]);

    tube.uploads = [upload(31), ...tube.uploads];
    at += READ_EVERY_MS;
    for (let n = 0; n < 5; n += 1) await channels.turn();
    expect(told).toEqual([1, 10, 30, 31]);
  });

  it('tells the stubs of what there is when YouTube turns the server away', async () => {
    tube.uploads = Array.from({ length: 9 }, (_, n) => upload(9 - n));
    await channels.open(CHANNEL);
    follow();
    await channels.turn();
    await channels.turn();
    tube.blocked = true;
    for (let n = 0; n < 4; n += 1) await channels.turn();
    expect(told).toEqual([1, 3]);
  });

  it('readies the rest one a turn, newest first, then rests until the next reading', async () => {
    await channels.open(CHANNEL);
    follow();
    await channels.turn();
    expect(listed()).toEqual([video(3), video(2)]);
    await channels.turn();
    expect(listed()).toEqual([video(3), video(2), video(1)]);
    tube.asked = [];
    await channels.turn();
    expect(tube.asked).toEqual([]);

    tube.uploads = [upload(4), ...tube.uploads];
    at += READ_EVERY_MS;
    await channels.turn();
    await channels.turn();
    expect(listed()).toEqual([video(4), video(3), video(2), video(1)]);
  });

  it('shows every video it has read of at once, each dated as it is made ready', async () => {
    await channels.open(CHANNEL);
    follow();
    const dates = () =>
      episodesInOrder(db, 'show').map(({ id, publishedAt }) => [id, publishedAt !== null]);
    await channels.turn();
    expect(dates()).toEqual([
      [`youtube-${video(3)}`, true],
      [`youtube-${video(2)}`, true],
      [`youtube-${video(1)}`, false],
    ]);
    await channels.turn();
    expect(dates().map(([, dated]) => dated)).toEqual([true, true, true]);
  });

  it('has the show read again while its feed lists more than the library, not every turn', async () => {
    await channels.open(CHANNEL);
    follow();
    // The turn that tells the stubs reads nothing: they have not listed the episode yet.
    await channels.turn();
    expect(reindexed).toEqual([]);
    at += 30_000;
    await channels.turn();
    await channels.turn();
    expect(reindexed).toEqual(['show']);
    at += 30_000;
    await channels.turn();
    expect(reindexed).toEqual(['show', 'show']);
  });

  it('leaves a video out after four refusals of its own, and carries on with the next', async () => {
    tube.audio = (id) => (id === video(3) ? new ExtractorFailure('unavailable') : null);
    await channels.open(CHANNEL);
    follow();
    for (let day = 0; day < 6; day += 1) {
      at += 86_400_000;
      for (let n = 0; n < 4; n += 1) await channels.turn();
    }
    expect(listed()).toEqual([video(2), video(1)]);
    expect(tube.asked.filter((asked) => asked === `audio ${video(3)}`)).toHaveLength(4);
  });

  it('waits twice as long after each time YouTube refuses over the same video', async () => {
    await channels.open(CHANNEL);
    follow();
    tube.audio = (id) => (id === video(2) ? new ExtractorFailure('blocked') : null);
    for (let hour = 0; hour < 30 * 24; hour += 1) {
      at += 3_600_000;
      await channels.turn();
    }
    const asked = tube.asked.filter((name) => name === `audio ${video(2)}`).length;
    expect(asked).toBeGreaterThan(5);
    expect(asked).toBeLessThan(15);
    expect(listed()).toEqual([video(3), video(1)]);
  });

  it('keeps one somebody is in the middle of, and counts no refusal against a video', async () => {
    await channels.open(CHANNEL);
    follow();
    const state = (n: number) =>
      db.prepare('SELECT state, tries FROM youtube_videos WHERE video_id = ?').get(video(n));
    tube.blocked = true;
    for (let day = 0; day < 6; day += 1) {
      at += 86_400_000;
      await channels.turn();
    }
    expect(state(2)).toEqual({ state: 'found', tries: 0 });
    tube.blocked = false;
    const ben = upsertUser(db, { username: 'ben', role: 'member' }).id;
    const half = { source: 'abs', id: `youtube-${video(2)}` } as const;
    keepHeld(db, ben, half, { position: 300, duration: 1000 }, at);
    tube.audio = () => new ExtractorFailure('unavailable');
    for (let day = 0; day < 12; day += 1) {
      at += 86_400_000;
      for (let n = 0; n < 4; n += 1) await channels.turn();
    }
    expect(state(2)).toMatchObject({ state: 'found' });
    expect(state(1)).toMatchObject({ state: 'leftOut' });
  });
});

describe('[M3.ytshows] while YouTube turns the server away', () => {
  it('asks nothing until the rest is over, and rests twice as long each time', async () => {
    tube.blocked = true;
    let length = FIRST_REST_MS;
    for (let n = 0; n < 8; n += 1) {
      const until = at + length;
      await expect(channels.open(CHANNEL)).rejects.toMatchObject({ until });
      tube.asked = [];
      await expect(channels.search('cats', false, new AbortController().signal)).rejects.toThrow(
        YoutubeResting,
      );
      expect(tube.asked).toEqual([]);
      at = until;
      length = Math.min(length * 2, LONGEST_REST_MS);
    }
    tube.blocked = false;
    expect(await channels.open(CHANNEL)).toBe(FEED);
  });

  it('rests as well when the audio is refused, and still answers the feed', async () => {
    await channels.open(CHANNEL);
    tube.audio = () => new ExtractorFailure('blocked');
    await expect(channels.audio(video(3))).rejects.toBeInstanceOf(YoutubeResting);
    expect(listed()).toEqual([video(3)]);
  });

  it('goes on after one refused address, and rests audio alone at the second in a row', async () => {
    await channels.open(CHANNEL);
    const refused = () => new StreamFailure('refused');
    for (let n = 0; n < 3; n += 1) {
      tube.audio = refused;
      await expect(channels.audio(video(3))).rejects.toBeInstanceOf(StreamFailure);
      tube.audio = () => null;
      await channels.audio(video(3));
    }
    tube.audio = refused;
    await expect(channels.audio(video(3))).rejects.toBeInstanceOf(StreamFailure);
    const until = at + FIRST_AUDIO_REST_MS;
    await expect(channels.audio(video(3))).rejects.toMatchObject({ until });
    expect(channels.audioResting()).toBe(until);
    expect(channels.resting()).toBeNull();
    expect(await channels.search('cats', false, new AbortController().signal)).toEqual([]);
  });

  it('opens a channel once the audio rest is over, reading it once and losing no video', async () => {
    tube.audio = () => new StreamFailure('refused');
    await expect(channels.open(CHANNEL)).rejects.toBeInstanceOf(YoutubeResting);
    tube.asked = [];
    await expect(channels.open(CHANNEL)).rejects.toBeInstanceOf(YoutubeResting);
    expect(tube.asked).toEqual([]);
    tube.audio = () => null;
    at += FIRST_AUDIO_REST_MS;
    expect(await channels.open(CHANNEL)).toBe(FEED);
    expect(tube.asked).toEqual([`video ${video(1)}`, `audio ${video(1)}`]);
  });

  it('answers a channel looked at before following it, asking once and keeping nothing of it', async () => {
    const looked = await channels.look(CHANNEL);
    expect(looked?.channel.title).toBe('Cats & dogs');
    expect(looked?.uploads.map(({ id }) => id)).toEqual([video(3), video(2), video(1)]);
    await channels.look(CHANNEL);
    expect(tube.asked).toEqual(['channel', 'uploads']);
    expect(channels.feed(CHANNEL)).toBeNull();
    expect(await channels.look('UCbbbbbbbbbbbbbbbbbbbbbb')).toBeNull();
  });

  it('serves only its own videos', async () => {
    await channels.open(CHANNEL);
    await expect(channels.audio(video(9))).rejects.toBeInstanceOf(NoSuchVideo);
  });
});

describe('[M3.ytshows] the feeds’ own listener', () => {
  let base: string;
  let close: () => void;
  beforeEach(async () => {
    const server = feedServer({ channels, now: () => at, log: { warn: () => {} } });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/feeds/youtube/${CHANNEL}`;
    close = () => void server.close();
    await channels.open(CHANNEL);
  });
  afterEach(() => close());

  it('serves a feed, and an episode’s range', async () => {
    const feed = await fetch(`${base}.xml`);
    expect(feed.headers.get('content-type')).toContain('application/rss+xml');
    expect(await feed.text()).toContain(video(3));
    const audio = await fetch(`${base}/${video(3)}.webm`, { headers: { range: 'bytes=0-3' } });
    expect(audio.status).toBe(206);
    expect(audio.headers.get('content-range')).toBe(`bytes 0-3/${SIZE}`);
    expect(await audio.text()).toBe('byte');
  });

  it('says when to come back while resting, and 404 for what it does not hold', async () => {
    tube.audio = () => new ExtractorFailure('blocked');
    const refused = await fetch(`${base}/${video(3)}.webm`);
    expect(refused.status).toBe(503);
    expect(refused.headers.get('retry-after')).toBe(String(FIRST_REST_MS / 1000));
    expect((await fetch(`${base}/${video(8)}.webm`)).status).toBe(404);
    expect((await fetch(new URL('/api/health', base))).status).toBe(404);
    expect((await fetch(`${base}.xml`, { method: 'POST' })).status).toBe(405);
  });
});
