import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { MediaRef, QueueItem, QueueType } from '@auralis/schema';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { AbsClient } from '../adapters/audiobookshelf/client.js';
import { chapterSchema, itemSummarySchema, meSchema } from '../adapters/audiobookshelf/schemas.js';
import { parseFeed } from '../adapters/feed/client.js';
import { type FetchLike } from '../adapters/http/fetch.js';
import { type Recording, recordingSchema } from '../adapters/http/recording.js';
import { replayFetch } from '../adapters/http/replay.js';
import { JellyfinClient } from '../adapters/jellyfin/client.js';
import { indexQueryResultSchema } from '../adapters/jellyfin/schemas.js';
import { YtMusicClient } from '../adapters/ytmusic/client.js';
import { absTree, albumRow, orderingFromFeed, trackRows } from '../libraryIndex/rows.js';
import { applyTree, emptyCounts, episodesInOrder } from '../libraryIndex/store.js';
import { SongCatalogue } from '../music/catalogue.js';
import { openDatabase, type Db } from '../store/connection.js';
import {
  emptyQueue,
  type QueueEntry,
  type SessionPlay,
  type SessionValue,
} from '../store/listening.js';
import { keepRun } from '../store/runs.js';
import { streamedTrack } from '../store/streamedTracks.js';
import {
  AUTOPLAY_STALE_MS,
  type AutoplayDeps,
  type AutoplayRadio,
  autoplayDue,
  autoplayKept,
  autoplayStale,
  followedMoved,
  indexedMix,
  isOwnPlay,
  ownPlays,
  prepareAutoplay,
  storedAutoplay,
} from './autoplay.js';
import { step, type EngineDeps, type Expansion } from './engine.js';
import { upcoming } from './upcoming.js';

const ADAPTERS = fileURLToPath(new URL('../adapters/', import.meta.url));

function recording(upstream: string, call: string): Recording {
  const file = join(ADAPTERS, upstream, 'recordings', `${call}.json`);
  return recordingSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
}

function json(r: Recording): unknown {
  if (r.response.body === null || !('json' in r.response.body)) throw new Error(r.call);
  return r.response.body.json;
}

function text(r: Recording): string {
  if (r.response.body === null || !('text' in r.response.body)) throw new Error(r.call);
  return r.response.body.text;
}

/** A copy of `r` whose answer is `edit` applied to a copy of the recorded body. */
function changed(r: Recording, edit: (body: Record<string, unknown>) => void): Recording {
  const body = structuredClone(json(r)) as Record<string, unknown>;
  edit(body);
  return { ...r, response: { ...r.response, body: { json: body } } };
}

/** The recorded Instant Mix, answered for another track. */
const changedId = (r: Recording, id: string): Recording => ({
  ...r,
  request: { ...r.request, path: `/Items/${id}/InstantMix` },
});

const show1 = itemSummarySchema.parse(json(recording('audiobookshelf', 'index-show-1')));
const show2 = itemSummarySchema.parse(json(recording('audiobookshelf', 'index-show-2')));
const books = (['series-book-1', 'series-book-2'] as const).map((c) =>
  itemSummarySchema.parse(json(recording('audiobookshelf', c))),
);
const albumsPage = recording('jellyfin', 'jf-library-albums-1');
const albums = indexQueryResultSchema.parse(json(albumsPage));
const musicLibrary = albumsPage.request.query.ParentId!;
const albumTracks = indexQueryResultSchema.parse(
  json(recording('jellyfin', 'index-album-tracks-1')),
).Items;
const album = albums.Items.find((a) => a.Id === albumTracks[0]?.AlbumId)!;
const mix = indexQueryResultSchema
  .parse(json(recording('jellyfin', 'jf-instant-mix')))
  .Items.map((t): MediaRef => ({ source: 'jellyfin', id: t.Id }));

const ME = recording('audiobookshelf', 'me');
const ME_FINISHED = recording('audiobookshelf', 'me-finished');
const INSTANT_MIX = recording('jellyfin', 'jf-instant-mix');

const abs = (id: string): MediaRef => ({ source: 'abs', id });
const jf = (id: string): MediaRef => ({ source: 'jellyfin', id });
const tracks = albumTracks.map((t) => jf(t.Id));
const albumRef = jf(album.Id);
const [book1, book2] = books.map((b) => abs(b.id)) as [MediaRef, MediaRef];
/** Each recorded series book's chapter count, from its recorded item answer. */
const chapters = new Map(
  (['series-book-1', 'series-book-2'] as const).map((c) => {
    const book = z
      .object({ id: z.string(), media: z.object({ chapters: z.array(chapterSchema) }) })
      .parse(json(recording('audiobookshelf', c)));
    return [book.id, book.media.chapters.length];
  }),
);

/** The engine's index lookup, over the recordings: a book enters as its recorded chapters. */
function expand(ref: MediaRef): Expansion | null {
  const count = chapters.get(ref.id);
  if (count === undefined) return null;
  return {
    kind: 'book',
    entries: Array.from({ length: count }, (_, chapter) => ({ ref, chapter })),
    from: { kind: 'book', ref },
  };
}

let db: Db;
beforeEach(() => {
  db = openDatabase(':memory:');
  const counts = emptyCounts();
  for (const [show, feed] of [
    [show1, 'show-1-feed'],
    [show2, 'show-2-feed'],
  ] as const) {
    if (show.mediaType !== 'podcast') throw new Error('expected a show');
    const ordering = orderingFromFeed(show, parseFeed(text(recording('feed', feed))));
    applyTree(db, absTree(show, ordering), 1, counts);
  }
  for (const book of books) applyTree(db, absTree(book), 1, counts);
  const tree = {
    top: albumRow(album, musicLibrary),
    children: trackRows(album.Id, musicLibrary, albumTracks),
  };
  applyTree(db, tree, 1, counts);
  db.prepare(
    `INSERT INTO users (id, username, role, created_at, updated_at) VALUES ('u1', 'u1', 'member', 1, 1)`,
  ).run();
});
afterEach(() => {
  db.close();
  vi.useRealTimers();
});

const COMMON = { baseUrl: 'http://upstream.invalid', token: '<token>' };
const NOW = 5_000_000;
/** How long an adapter waits for an upstream before it gives up. */
const ONE_TIMEOUT_MS = 15_000;

/** Resolver deps on replayed recordings, counting every upstream call and every warning. */
function resolver(
  absAnswers: Recording[] | FetchLike = [ME],
  jellyfinAnswers: Recording[] | FetchLike = [INSTANT_MIX],
) {
  const calls: string[] = [];
  const warnings: string[] = [];
  const counted =
    (answers: Recording[] | FetchLike): FetchLike =>
    (url, init) => {
      calls.push(new URL(url).pathname);
      return (typeof answers === 'function' ? answers : replayFetch(answers))(url, init);
    };
  const deps: AutoplayDeps = {
    db,
    userId: 'u1',
    expand,
    entryAt: () => Promise.resolve(0),
    books: { expand, at: (_, ms) => ({ index: 0, ms }), chapters: () => null },
    abs: new AbsClient({ ...COMMON, fetch: counted(absAnswers) }),
    jellyfin: new JellyfinClient({ ...COMMON, fetch: counted(jellyfinAnswers) }),
    log: { warn: (_detail, message) => warnings.push(message) },
    now: () => NOW,
    newId: () => item({ ref: book1 }).itemId,
  };
  return { deps, calls, warnings };
}

let ids = 0;
const item = (entry: QueueEntry): QueueItem => ({
  ...entry,
  itemId: `00000000-0000-4000-8000-${String(++ids).padStart(12, '0')}`,
});

const plays = (queue: QueueType, entries: QueueEntry[]): SessionPlay[] =>
  entries.map((e, seq) => ({ seq, queue, ...e, playedAt: 1000 + seq }));

/** A session whose `queue` plays `current`, after `played`, with nothing else queued. */
function playing(
  queue: QueueType,
  current: QueueEntry | null,
  played: QueueEntry[] = [],
  from: SessionValue['queues']['music']['context'] = null,
): SessionValue {
  const idle = emptyQueue();
  return {
    active: queue,
    switchAfterCurrent: null,
    queueStyle: 'youtube',
    autoplayOn: { music: true, spoken: true },
    queues: {
      music: idle,
      spoken: idle,
      [queue]: { ...idle, current: current === null ? null : item(current), context: from },
    },
    history: plays(queue, played),
    shuffle: false,
    repeat: 'off',
    musicFrom: 0,
    autoplay: { music: null, spoken: null },
    radio: null,
    autoplayAt: null,
    spokenDigest: null,
    saved: [],
  };
}

/** What `queue`'s picks were worked out after, and the first of them. */
const kept = (s: SessionValue, queue: QueueType) => {
  const picks = s.autoplay[queue];
  if (picks === null) return null;
  const [first] = picks.picks;
  if (first === undefined) return { after: picks.after, next: null };
  const { itemId: _itemId, ...next } = first;
  return { after: picks.after, next };
};
const pick = (s: SessionValue, queue: QueueType) => kept(s, queue)?.next ?? null;

const engine = (autoplay: EngineDeps['autoplay']): EngineDeps => ({
  expand: () => null,
  autoplay,
  newId: () => item({ ref: book1 }).itemId,
  now: () => 9000,
  random: () => 0,
});

describe('[M1.sessions/e] autoplay on the spoken queue', () => {
  const serial = () => episodesInOrder(db, show1.id).map((e) => abs(e.id));

  /** `me` with each of `episodes` (of show 1) marked finished too. */
  const finishing = (me: Recording, episodes: MediaRef[]) =>
    changed(me, (body) => {
      const progress = body['mediaProgress'] as Record<string, unknown>[];
      const template = meSchema.parse(json(ME_FINISHED)).mediaProgress[0]!;
      for (const e of episodes) {
        progress.push({ ...template, id: `${template.id}-${e.id}`, episodeId: e.id });
      }
    });

  it('plays the episode after the current one in a serial show, oldest to newest', async () => {
    const [partOne, partTwo, partThree] = serial();
    const finished = meSchema.parse(json(ME_FINISHED)).mediaProgress[0]!;
    expect(finished).toMatchObject({ episodeId: partOne!.id, isFinished: true });

    const s = await prepareAutoplay(playing('spoken', { ref: partTwo! }), resolver().deps);
    // Part one is unfinished and older: with a newer one unplayed it is not gone back to.
    expect(pick(s, 'spoken')).toEqual({ ref: partThree });

    const fromOne = await prepareAutoplay(playing('spoken', { ref: partOne! }), resolver().deps);
    expect(pick(fromOne, 'spoken')).toEqual({ ref: partTwo });
  });

  /** kara's run of show 1, started at `startedAt` and on `at` since. */
  const running = (at: MediaRef, startedAt: number) =>
    keepRun(db, 'u1', {
      id: null,
      kind: 'show',
      title: show1.id,
      episode: at.id,
      published: null,
      began: at.id,
      chapter: null,
      ms: 0,
      direction: 'newer',
      unplayedOnly: false,
      listened: 0,
      listed: false,
      startedAt,
      heardAt: startedAt,
      endedAt: null,
    });

  it('passes over an episode finished on Audiobookshelf since the run began, not one heard before', async () => {
    const [partOne, partTwo, partThree] = serial();
    const { finishedAt } = meSchema.parse(json(ME_FINISHED)).mediaProgress[0]!;
    running(partOne!, finishedAt! - 1);
    const next = async () => {
      const { deps } = resolver([finishing(ME, [partTwo!])]);
      return pick(await prepareAutoplay(playing('spoken', { ref: partOne! }), deps), 'spoken');
    };

    expect(await next()).toEqual({ ref: partThree });
    db.prepare('UPDATE runs SET started_at = ?').run(finishedAt);
    expect(await next()).toEqual({ ref: partTwo });
  });

  it('passes over an episode this session played since the run began, even before Audiobookshelf marks it finished', async () => {
    const [partOne, partTwo, partThree] = serial();
    // Part two played here at 1000; Audiobookshelf has not caught up.
    running(partOne!, 999);
    const next = async () => {
      const s = playing('spoken', { ref: partOne! }, [{ ref: partTwo! }]);
      return pick(await prepareAutoplay(s, resolver().deps), 'spoken');
    };

    expect(await next()).toEqual({ ref: partThree });
    db.prepare('UPDATE runs SET started_at = 1000').run();
    expect(await next()).toEqual({ ref: partTwo });
  });

  it('goes on after the newest episode of a serial show from the oldest unplayed one', async () => {
    const order = serial();
    const last = { ref: order.at(-1)! };

    const s = await prepareAutoplay(playing('spoken', last), resolver().deps);
    expect(kept(s, 'spoken')).toEqual({ after: last, next: { ref: order[0] } });

    // Part one is recorded finished.
    const done = await prepareAutoplay(playing('spoken', last), resolver([ME_FINISHED]).deps);
    expect(pick(done, 'spoken')).toEqual({ ref: order[1] });
  });

  it('has nothing after the last unplayed episode of a show', async () => {
    const order = serial();
    const last = { ref: order.at(-1)! };
    const { deps } = resolver([finishing(ME, order.slice(0, -1))]);

    const s = await prepareAutoplay(playing('spoken', last), deps);

    expect(kept(s, 'spoken')).toEqual({ after: last, next: null });
  });

  it.each(['episodic', 'unknown'])(
    'goes on after the newest episode of an %s show with the next older, and after another with a newer one',
    async (kind) => {
      const { id } = kind === 'episodic' ? show2 : show1;
      db.prepare(`UPDATE index_items SET episode_order = ? WHERE upstream_id = ?`).run(kind, id);
      const order = episodesInOrder(db, id, 'newest').map((e) => abs(e.id));
      const { deps } = resolver();
      const after = async (ref: MediaRef) =>
        pick(await prepareAutoplay(playing('spoken', { ref }), deps), 'spoken');

      expect(await after(order[0]!)).toEqual({ ref: order[1] });
      expect(await after(order[1]!)).toEqual({ ref: order[0] });
      expect(await after(order.at(-1)!)).toEqual({ ref: order.at(-2) });
    },
  );

  it('plays the next chapter of a book without asking Audiobookshelf', async () => {
    const { deps, calls } = resolver();
    const s = await prepareAutoplay(playing('spoken', { ref: book1, chapter: 3 }), deps);

    expect(pick(s, 'spoken')).toEqual({ ref: book1, chapter: 4 });
    expect(calls).toEqual([]);
  });

  it('rolls the last chapter on to the next book in its series, from its first chapter', async () => {
    const last = chapters.get(book1.id)! - 1;
    const s = await prepareAutoplay(
      playing('spoken', { ref: book1, chapter: last }),
      resolver().deps,
    );

    expect(pick(s, 'spoken')).toEqual({ ref: book2, chapter: 0 });
  });

  it('has nothing to play after the last book, or when the next one is finished', async () => {
    const lastOf = (book: MediaRef) => ({ ref: book, chapter: chapters.get(book.id)! - 1 });
    const end = await prepareAutoplay(playing('spoken', lastOf(book2)), resolver().deps);
    expect(kept(end, 'spoken')).toEqual({ after: lastOf(book2), next: null });

    const book2Finished = changed(ME_FINISHED, (me) => {
      const [progress] = me['mediaProgress'] as Record<string, unknown>[];
      Object.assign(progress!, { libraryItemId: book2.id, episodeId: null });
    });
    const done = await prepareAutoplay(
      playing('spoken', lastOf(book1)),
      resolver([book2Finished]).deps,
    );
    expect(kept(done, 'spoken')).toEqual({ after: lastOf(book1), next: null });
  });

  it('rolls on past a later book with no chapters to play, to the one after it', async () => {
    // The second recorded book, copied as a third of the series.
    const copy = structuredClone(books[1]!);
    if (copy.mediaType !== 'book') throw new Error('expected a book');
    copy.id = `third-${copy.id}`;
    copy.media.metadata.series = copy.media.metadata.series.map((s) => ({ ...s, sequence: '3' }));
    applyTree(db, absTree(copy), 1, emptyCounts());
    const book3 = abs(copy.id);
    const { deps } = resolver();
    const chapterless: AutoplayDeps = {
      ...deps,
      expand: (ref) =>
        ref.id === book2.id
          ? { kind: 'book', entries: [], from: { kind: 'book', ref } }
          : ref.id === book3.id
            ? { kind: 'book', entries: [{ ref, chapter: 0 }], from: { kind: 'book', ref } }
            : expand(ref),
    };
    const last = chapters.get(book1.id)! - 1;
    const s = await prepareAutoplay(playing('spoken', { ref: book1, chapter: last }), chapterless);

    expect(pick(s, 'spoken')).toEqual({ ref: book3, chapter: 0 });
  });

  it('follows the newest spoken play when the queue has no current item', async () => {
    const [, partTwo, partThree] = serial();
    const s = await prepareAutoplay(
      playing('spoken', null, [{ ref: partTwo! }]),
      resolver([ME_FINISHED]).deps,
    );

    expect(kept(s, 'spoken')).toEqual({ after: { ref: partTwo }, next: { ref: partThree } });
  });
});

describe('[M2.lists/d] autoplay keeps your place in a show past what a digest played', () => {
  it('[M2.lists/d] follows your own newest play, not a later episode played in a digest', async () => {
    const [e1, e2, e3] = episodesInOrder(db, show1.id).map((e) => abs(e.id)) as [
      MediaRef,
      MediaRef,
      MediaRef,
    ];
    const s = playing('spoken', null, [{ ref: e1 }]);
    s.history.push({ seq: 1, queue: 'spoken', ref: e3, playedAt: 2000, list: 'a-digest' });

    const done = await prepareAutoplay(s, resolver([ME]).deps);

    expect(ownPlays(done).map((p) => p.ref)).toEqual([e1]);
    expect(kept(done, 'spoken')).toEqual({ after: { ref: e1 }, next: { ref: e2 } });
    expect(storedAutoplay('spoken', done)).toEqual({ itemId: expect.any(String), ref: e2 });
  });
});

describe('[M1.sessions/e] autoplay on the music queue', () => {
  const fromAlbum = { group: 'album', from: { kind: 'album' as const, ref: albumRef }, items: [] };

  it('is radio from music you own: Instant Mix for the last track, skipping what has played', async () => {
    const last = tracks.at(-1)!;
    const played = [{ ref: tracks[11]! }, { ref: tracks[12]! }];
    const s = await prepareAutoplay(
      playing('music', { ref: last }, played, fromAlbum),
      resolver().deps,
    );

    // The mix opens with the last track itself, then track 12, which has played.
    expect(mix.slice(0, 2)).toEqual([last, tracks[11]]);
    expect(pick(s, 'music')).toEqual({ ref: mix[2] });
    expect(s.radio).toEqual({ seed: last, tracks: mix });
  });

  it('keeps to the stored radio run, never fetching it again while a track of it is left', async () => {
    const last = tracks.at(-1)!;
    const { deps, calls } = resolver();
    let s = await prepareAutoplay(playing('music', { ref: last }, [], fromAlbum), deps);
    expect(pick(s, 'music')).toEqual({ ref: mix[1] });

    // Step on through the run: each pick comes from the stored run.
    for (const n of [1, 2, 3]) {
      s = step(s, 'next', engine(storedAutoplay));
      expect(s.queues.music.current?.ref).toEqual(mix[n]);
      s = await prepareAutoplay(s, deps);
    }
    // A radio track from the album played from continues the radio, not the album.
    expect(s.queues.music.current?.ref).toEqual(mix[3]);
    expect(pick(s, 'music')).toEqual({ ref: mix[4] });
    expect(calls.filter((c) => c.endsWith('/InstantMix'))).toHaveLength(1);
  });

  it('fetches the run again once every track of it has played', async () => {
    const last = tracks.at(-1)!;
    const run = mix.slice(0, 3);
    const s = playing(
      'music',
      { ref: last },
      run.map((ref) => ({ ref })),
      fromAlbum,
    );
    s.radio = { seed: last, tracks: run };
    const { deps, calls } = resolver();

    const next = await prepareAutoplay(s, deps);

    expect(calls).toEqual([`/Items/${last.id}/InstantMix`]);
    expect(pick(next, 'music')).toEqual({ ref: mix[3] });
    expect(next.radio).toEqual({ seed: last, tracks: mix });
  });

  it('keeps no radio run that has nothing left to play: the next pass asks Instant Mix again', async () => {
    const last = tracks.at(-1)!;
    const emptyMix = changed(INSTANT_MIX, (body) => {
      body['Items'] = [];
      body['TotalRecordCount'] = 0;
    });
    const { deps, calls } = resolver([ME], [emptyMix]);

    const once = await prepareAutoplay(playing('music', { ref: last }, [], fromAlbum), deps);
    expect(kept(once, 'music')).toEqual({ after: { ref: last }, next: null });
    expect(once.radio).toBeNull();

    const again = await prepareAutoplay(once, resolver().deps);
    expect(pick(again, 'music')).toEqual({ ref: mix[1] });
    expect(calls.filter((c) => c.endsWith('/InstantMix'))).toHaveLength(1);
  });

  it('[M1.queue/b] follows the last entry queued while others are still to play, and picks none of them', async () => {
    const { deps } = resolver();
    const s = playing('music', { ref: tracks[3]! }, [], fromAlbum);
    s.queues.music.user = [mix[2]!, mix[0]!].map((ref) => item({ ref }));

    const prepared = await prepareAutoplay(s, deps);

    expect(prepared.autoplay.music?.after).toEqual({ ref: mix[0] });
    expect(prepared.autoplay.music?.picks.map((p) => p.ref)).toEqual([mix[1], ...mix.slice(3, 12)]);
  });

  it('goes on from a shuffled album to radio, not back over the songs shuffled ahead of its last', async () => {
    const s = playing('music', { ref: tracks[12]! }, [{ ref: tracks[13]! }], fromAlbum);
    s.queues.music.user = [item({ ref: tracks[11]! })];
    s.queues.music.context = { ...fromAlbum!, items: [] };
    const { deps } = resolver([ME], [changedId(INSTANT_MIX, tracks[11]!.id)]);

    const prepared = await prepareAutoplay(s, deps);

    const own = new Set(tracks.slice(11).map((t) => t.id));
    const picked = prepared.autoplay.music!.picks;
    expect(picked).toHaveLength(10);
    expect(picked.some((p) => own.has(p.ref.id))).toBe(false);
  });

  it('is due only for a queue that follows another entry, or once its last run is stale', async () => {
    const s = playing('music', { ref: mix[0]! }, [], fromAlbum);
    expect(autoplayDue(s, NOW)).toEqual(['music', 'spoken']);

    const kept = await prepareAutoplay(s, resolver().deps);
    expect(autoplayDue(kept, NOW)).toEqual([]);
    const front = structuredClone(kept);
    front.queues.music.user = [item({ ref: tracks[0]! })];
    expect(autoplayDue(front, NOW)).toEqual(['music']);
    expect(followedMoved(kept, front)).toEqual(['music']);

    const { deps } = resolver([ME], [changedId(INSTANT_MIX, tracks[0]!.id)]);
    const anew = await prepareAutoplay(front, deps, ['music']);
    expect(anew.autoplayAt).toBe(NOW);
    anew.queues.music.user.unshift(item({ ref: tracks[1]! }));
    expect(autoplayDue(anew, NOW)).toEqual([]);
    expect(autoplayDue(anew, NOW + AUTOPLAY_STALE_MS + 1)).toEqual(['music', 'spoken']);
  });
});

describe('[M1.sessions/e] the stored pick', () => {
  it('answers a step from the session alone, never waiting on an upstream', async () => {
    const { deps, calls } = resolver([ME_FINISHED]);
    const [, partTwo, partThree] = episodesInOrder(db, show1.id).map((e) => abs(e.id));
    const prepared = await prepareAutoplay(playing('spoken', { ref: partTwo! }), deps);
    const before = calls.length;

    const s = step(prepared, 'next', engine(storedAutoplay));

    expect(s.queues.spoken.current?.ref).toEqual(partThree);
    expect(calls).toHaveLength(before);
  });

  it('is worked out afresh on every pass, seeing what another device finished meanwhile', async () => {
    const [, partTwo, partThree, partFour] = episodesInOrder(db, show1.id).map((e) => abs(e.id));
    keepRun(db, 'u1', {
      id: null,
      kind: 'show',
      title: show1.id,
      episode: partTwo!.id,
      published: null,
      began: partTwo!.id,
      chapter: null,
      ms: 0,
      direction: 'newer',
      unplayedOnly: false,
      listened: 0,
      listed: false,
      startedAt: 1,
      heardAt: 1,
      endedAt: null,
    });
    const first = await prepareAutoplay(
      playing('spoken', { ref: partTwo! }),
      resolver([ME_FINISHED]).deps,
    );
    expect(pick(first, 'spoken')).toEqual({ ref: partThree });

    // Another device finishes part three; the same item, prepared again, reads it.
    const elsewhere = changed(ME_FINISHED, (me) => {
      const progress = me['mediaProgress'] as Record<string, unknown>[];
      progress.push({ ...progress[0], id: 'elsewhere', episodeId: partThree!.id });
    });
    const { deps, calls } = resolver([elsewhere]);
    const again = await prepareAutoplay(first, deps);

    expect(calls).toEqual(['/api/me']);
    expect(pick(again, 'spoken')).toEqual({ ref: partFour });
  });

  it('records when it was worked out, and is stale once that is over two minutes old', async () => {
    const s = await prepareAutoplay(playing('music', null), resolver().deps);

    expect(s.autoplayAt).toBe(NOW);
    expect(AUTOPLAY_STALE_MS).toBe(2 * 60_000);
    expect(autoplayStale(playing('music', null), NOW)).toBe(true);
    expect(autoplayStale(s, NOW + AUTOPLAY_STALE_MS)).toBe(false);
    expect(autoplayStale(s, NOW + AUTOPLAY_STALE_MS + 1)).toBe(true);
  });

  it('is not used for an item it was not worked out for', () => {
    const s = playing('music', null, [{ ref: tracks[0]! }]);
    s.autoplay.music = { after: { ref: tracks[5]! }, picks: [item({ ref: tracks[6]! })] };

    expect(storedAutoplay('music', s)).toBeNull();
    s.autoplay.music = { after: { ref: tracks[0]! }, picks: [item({ ref: tracks[6]! })] };
    expect(storedAutoplay('music', s)).toEqual({ itemId: expect.any(String), ref: tracks[6] });
  });
});

describe('[M1.sessions/e] an upstream that fails', () => {
  const down: FetchLike = () => Promise.reject(new TypeError('fetch failed'));
  const unavailable: FetchLike = () => Promise.resolve(new Response('', { status: 503 }));

  it('leaves music with nothing for this step when Jellyfin is down, logged, and asks again next time', async () => {
    const last = tracks.at(-1)!;
    const fromAlbum = {
      group: 'album',
      from: { kind: 'album' as const, ref: albumRef },
      items: [],
    };
    const { deps, calls, warnings } = resolver([ME], down);

    const s = await prepareAutoplay(playing('music', { ref: last }, [], fromAlbum), deps);

    expect(s.autoplay.music).toBeNull();
    expect(warnings).toHaveLength(1);
    expect(step(s, 'next', engine(storedAutoplay)).queues.music.current).toBeNull();
    await prepareAutoplay(s, deps);
    expect(calls.filter((c) => c.endsWith('/InstantMix'))).toHaveLength(2);
  });

  it('leaves spoken with nothing for this step when Audiobookshelf answers an error', async () => {
    const [, partTwo] = episodesInOrder(db, show1.id).map((e) => abs(e.id));
    const { deps, warnings } = resolver(unavailable);

    const s = await prepareAutoplay(playing('spoken', { ref: partTwo! }), deps);

    expect(s.autoplay.spoken).toBeNull();
    expect(warnings).toHaveLength(1);
  });

  it('leaves spoken with nothing when Audiobookshelf never answers, once the call times out', async () => {
    vi.useFakeTimers();
    const [, partTwo] = episodesInOrder(db, show1.id).map((e) => abs(e.id));
    const hangs: FetchLike = (_url, init) =>
      new Promise((_, reject) =>
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted'))),
      );
    const { deps, warnings } = resolver(hangs);

    const pending = prepareAutoplay(playing('spoken', { ref: partTwo! }), deps);
    await vi.advanceTimersByTimeAsync(60_000);
    const s = await pending;

    expect(s.autoplay.spoken).toBeNull();
    expect(warnings).toHaveLength(1);
  });

  it('reads both upstreams at once, so when both hang the pass costs one timeout, not two', async () => {
    vi.useFakeTimers();
    const hangs: FetchLike = (_url, init) =>
      new Promise((_, reject) =>
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted'))),
      );
    const [, partTwo] = episodesInOrder(db, show1.id).map((e) => abs(e.id));
    const s = playing('music', { ref: tracks.at(-1)! }, [], {
      group: 'album',
      from: { kind: 'album', ref: albumRef },
      items: [],
    });
    s.queues.spoken.current = item({ ref: partTwo! });
    const { deps, warnings } = resolver(hangs, hangs);

    let done: SessionValue | undefined;
    void prepareAutoplay(s, deps).then((value) => (done = value));
    await vi.advanceTimersByTimeAsync(ONE_TIMEOUT_MS);

    expect(done?.autoplay).toEqual({ music: null, spoken: null });
    expect(warnings).toHaveLength(2);
  });
});

describe('[M2.sorting] a play of your own', () => {
  it('is any play but one made in a digest’s queue', () => {
    const own: SessionPlay = { seq: 0, queue: 'spoken', ref: abs('episode'), playedAt: 1 };
    expect(isOwnPlay(own)).toBe(true);
    expect(isOwnPlay({ ...own, list: 'digest' })).toBe(false);
  });
});

describe('[M3.ytmusic/e] radio from YouTube Music joins autoplay after the album', () => {
  const fromAlbum = { group: 'album', from: { kind: 'album' as const, ref: albumRef }, items: [] };
  const SEED = 'seedseedsee';
  const log = { warn: () => undefined };

  /** The radio as recorded, through the catalogue that remembers each row and owns what it should. */
  function youTubeMusic(
    over: { available?: boolean; seed?: string | null; answers?: Recording[] } = {},
  ) {
    const client = new YtMusicClient({
      baseUrl: 'http://upstream.invalid',
      fetch: replayFetch(over.answers ?? [recording('ytmusic', 'next-radio')]),
      now: () => NOW,
    });
    const catalogue = new SongCatalogue({ client, db, now: () => NOW, log });
    const radio = vi.fn((id: string) => catalogue.radio(id));
    const seedFor = vi.fn(async () => (over.seed === undefined ? SEED : over.seed));
    const ytmusic: AutoplayRadio = {
      available: () => over.available ?? true,
      radio,
      seedFor,
    };
    return { ytmusic, radio, seedFor, client };
  }

  const withRadio = (ytmusic: AutoplayRadio) => {
    const made = resolver();
    return { ...made, deps: { ...made.deps, ytmusic } };
  };

  const recordedRadio = async () =>
    new YtMusicClient({
      baseUrl: 'http://upstream.invalid',
      fetch: replayFetch([recording('ytmusic', 'next-radio')]),
      now: () => NOW,
    }).radio('none');

  const refsOf = (ids: string[]) => ids.map((id): MediaRef => ({ source: 'ytmusic', id }));

  it('[M3.ytmusic/e] after the album, Instant Mix and the radio take turns, owned first', async () => {
    const last = tracks.at(-1)!;
    const { ytmusic } = youTubeMusic();
    const s = await prepareAutoplay(
      playing('music', { ref: last }, [], fromAlbum),
      withRadio(ytmusic).deps,
    );
    const songs = (await recordedRadio()).map(({ id }) => id);
    expect(songs.length).toBeGreaterThan(1);
    const run = s.radio!.tracks;
    expect(s.radio!.seed).toEqual(last);
    expect(run.slice(0, 4)).toEqual([
      mix[0],
      ...refsOf(songs.slice(0, 1)),
      mix[1],
      ...refsOf(songs.slice(1, 2)),
    ]);
    // Nothing follows itself: the mix opens with the last track, so the pick is the radio's first.
    expect(pick(s, 'music')).toEqual({ ref: { source: 'ytmusic', id: songs[0] } });
  });

  it("[M3.ytmusic/e] through Auralis's own key, only mix tracks the index holds are picked; with none, the radio carries on", async () => {
    const last = tracks.at(-1)!;
    const indexed = new Set(tracks.map((t) => t.id));
    const recorded = indexQueryResultSchema.parse(json(INSTANT_MIX)).Items;
    const songs = (await recordedRadio()).map(({ id }) => id);
    const run = async (items: typeof recorded) => {
      const made = withRadio(youTubeMusic().ytmusic);
      const household = { getInstantMix: async () => items };
      return prepareAutoplay(playing('music', { ref: last }, [], fromAlbum), {
        ...made.deps,
        jellyfin: indexedMix(household, db),
      });
    };
    const all = await run(recorded);
    expect(recorded.some((t) => !indexed.has(t.Id))).toBe(true);
    const owned = all.radio!.tracks.filter((t) => t.source === 'jellyfin');
    expect(owned.length).toBeGreaterThan(0);
    expect(owned.every((t) => indexed.has(t.id))).toBe(true);

    const none = await run(recorded.filter((t) => !indexed.has(t.Id)));
    expect(none.radio!.tracks).toEqual(refsOf(songs));
    expect(pick(none, 'music')).toEqual({ ref: { source: 'ytmusic', id: songs[0] } });
  });

  it('[M3.ytmusic/e] each radio song can play, as its row was remembered', async () => {
    const { ytmusic } = youTubeMusic();
    await prepareAutoplay(
      playing('music', { ref: tracks.at(-1)! }, [], fromAlbum),
      withRadio(ytmusic).deps,
    );
    const [first] = await recordedRadio();
    expect(streamedTrack(db, first!.id)).toMatchObject({ title: first!.title });
  });

  it('[M3.ytmusic/e] the seed itself is never a pick', async () => {
    const songs = await recordedRadio();
    const { ytmusic } = youTubeMusic();
    const refs = await ytmusic.radio(SEED);
    expect(refs).not.toContainEqual({ source: 'ytmusic', id: SEED });
    expect(refs.length).toBeGreaterThanOrEqual(songs.length - 1);
  });

  it('[M3.ytmusic/e] a radio track the index holds plays as Jellyfin', async () => {
    const [first] = await recordedRadio();
    const counts = emptyCounts();
    const row = trackRows(album.Id, musicLibrary, albumTracks)[0]!;
    applyTree(
      db,
      {
        top: albumRow(album, musicLibrary),
        children: [
          {
            ...row,
            title: first!.title,
            creators: first!.artists.map((name) => ({ name, role: 'artist' as const })),
          },
        ],
      },
      2,
      counts,
    );
    const { ytmusic } = youTubeMusic();
    const refs = await ytmusic.radio('none');
    expect(refs[0]).toEqual({ source: 'jellyfin', id: row.id });
  });

  it('[M3.ytmusic/e] after a song from YouTube Music, its radio alone, with no seed search', async () => {
    const { ytmusic, seedFor } = youTubeMusic();
    const made = withRadio(ytmusic);
    const song: MediaRef = { source: 'ytmusic', id: SEED };
    const s = await prepareAutoplay(playing('music', { ref: song }), made.deps);
    const [first] = await recordedRadio();
    expect(pick(s, 'music')).toEqual({ ref: { source: 'ytmusic', id: first!.id } });
    expect(seedFor).not.toHaveBeenCalled();
    expect(made.calls).toEqual([]);
  });

  it('[M3.ytmusic/e] a Jellyfin track with no match on YouTube Music uses the mix alone', async () => {
    const { ytmusic, radio } = youTubeMusic({ seed: null });
    const s = await prepareAutoplay(
      playing('music', { ref: tracks.at(-1)! }, [], fromAlbum),
      withRadio(ytmusic).deps,
    );
    expect(s.radio!.tracks).toEqual(mix);
    expect(radio).not.toHaveBeenCalled();
  });

  it('[M3.ytmusic/e] the radio failing is logged and leaves the mix', async () => {
    const { ytmusic } = youTubeMusic({ answers: [] });
    const made = withRadio(ytmusic);
    const s = await prepareAutoplay(
      playing('music', { ref: tracks.at(-1)! }, [], fromAlbum),
      made.deps,
    );
    expect(s.radio!.tracks).toEqual(mix);
    expect(made.warnings).toContain('radio from YouTube Music failed');
  });

  it('[M3.ytmusic/e] the mix failing is logged and leaves the radio', async () => {
    const { ytmusic } = youTubeMusic();
    const made = resolver([ME], async () => new Response(null, { status: 500 }));
    const s = await prepareAutoplay(playing('music', { ref: tracks.at(-1)! }, [], fromAlbum), {
      ...made.deps,
      ytmusic,
    });
    const [first] = await recordedRadio();
    expect(pick(s, 'music')).toEqual({ ref: { source: 'ytmusic', id: first!.id } });
    expect(made.warnings).toContain('Instant Mix failed');
  });

  it('[M3.ytmusic/e] while streaming is unavailable, no pick is a streamed song', async () => {
    const { ytmusic, seedFor, radio } = youTubeMusic({ available: false });
    const last = tracks.at(-1)!;
    const fresh = await prepareAutoplay(
      playing('music', { ref: last }, [], fromAlbum),
      withRadio(ytmusic).deps,
    );
    expect(fresh.radio!.tracks).toEqual(mix);
    expect(seedFor).not.toHaveBeenCalled();
    expect(radio).not.toHaveBeenCalled();

    const kept = playing('music', { ref: mix[2]! });
    kept.radio = {
      seed: last,
      tracks: [mix[2]!, { source: 'ytmusic', id: 'aaaaaaaaaaa' }, mix[3]!],
    };
    const again = await prepareAutoplay(kept, withRadio(ytmusic).deps);
    expect(pick(again, 'music')).toEqual({ ref: mix[3] });

    const onSong = playing('music', { ref: { source: 'ytmusic', id: SEED } });
    expect(pick(await prepareAutoplay(onSong, withRadio(ytmusic).deps), 'music')).toBeNull();
  });
});

describe('autoplay keeps a list of picks', () => {
  const picks = (s: SessionValue, queue: QueueType) => s.autoplay[queue]?.picks ?? [];
  const refsOf = (s: SessionValue, queue: QueueType) => picks(s, queue).map((p) => p.ref);

  it('of ten songs, each under its id from one run to the next, and played on through', async () => {
    const { deps } = resolver();
    const first = await prepareAutoplay(playing('music', { ref: mix[0]! }), deps);
    expect(refsOf(first, 'music')).toEqual(mix.slice(1, 11));

    const again = await prepareAutoplay(first, deps);
    expect(picks(again, 'music')).toEqual(picks(first, 'music'));

    // Two Nexts with nothing worked out in between.
    const e = engine(storedAutoplay);
    const second = step(step(first, 'next', e), 'next', e);
    expect(second.queues.music.current).toMatchObject(picks(first, 'music')[1]!);
    expect(picks(second, 'music')).toEqual(picks(first, 'music').slice(2));
    const later = await prepareAutoplay(second, deps);
    expect(refsOf(later, 'music')).toEqual(mix.slice(3, 13));
    expect(picks(later, 'music').slice(0, 8)).toEqual(picks(first, 'music').slice(2));
  });

  it('of a show’s next episodes, or the rest of a book', async () => {
    const order = episodesInOrder(db, show2.id).map((e) => abs(e.id));
    const s = await prepareAutoplay(playing('spoken', { ref: order[0]! }), resolver().deps);
    expect(refsOf(s, 'spoken')).toEqual(order.slice(1, 11));

    const book = await prepareAutoplay(
      playing('spoken', { ref: book1, chapter: 1 }),
      resolver().deps,
    );
    const left = chapters.get(book1.id)! - 2;
    expect(picks(book, 'spoken').map((p) => p.chapter)).toEqual(
      Array.from({ length: Math.min(left, 10) }, (_, n) => n + 2),
    );
  });

  it('keeps its place past what a jump skipped: an episode is offered still, a song is not', async () => {
    const order = episodesInOrder(db, show2.id).map((e) => abs(e.id));
    const show = playing('spoken', null, [{ ref: order[0]! }, { ref: order[2]! }]);
    show.history[1]!.skipped = true;
    const s = await prepareAutoplay(show, resolver().deps);
    expect(s.autoplay.spoken?.after).toEqual({ ref: order[0] });
    expect(refsOf(s, 'spoken').slice(0, 2)).toEqual([order[1], order[2]]);

    const music = playing('music', { ref: mix[3]! }, [{ ref: mix[1]! }, { ref: mix[2]! }]);
    for (const play of music.history) play.skipped = true;
    music.radio = { seed: mix[0]!, tracks: mix };
    const next = await prepareAutoplay(music, resolver().deps);
    expect(refsOf(next, 'music').slice(0, 2)).toEqual([mix[0], mix[4]]);
  });

  it('has none for music while its whole queue repeats, and never waits for one', async () => {
    const { deps, calls } = resolver();
    const s = await prepareAutoplay(
      { ...playing('music', { ref: mix[0]! }), repeat: 'queue' },
      deps,
    );
    expect(s.autoplay.music).toBeNull();
    expect(calls).toEqual([]);
    expect(autoplayKept('music', s)).toBe(true);
    expect(storedAutoplay('music', s)).toBeNull();
  });
});

describe('[M2.layers/a] autoplay behind what was put last from the other queue', () => {
  const after = (s: SessionValue) => (s.autoplay.spoken?.picks ?? []).map((p) => p.ref);
  it('follows the queue’s own last entry, which plays after what is called over', async () => {
    const [first, second, third, fourth, called] = episodesInOrder(db, show2.id).map((e) =>
      abs(e.id),
    );
    const s = playing('spoken', { ref: first! });
    s.active = 'music';
    s.queues.music = { ...emptyQueue(), current: item({ ref: mix[0]! }) };
    s.queues.spoken.line = [{ ...item({ ref: called! }), asked: 'last', called: true }];
    const ready = await prepareAutoplay(s, resolver().deps);

    expect(ready.autoplay.spoken?.after).toEqual({ ref: first });
    expect(after(ready).slice(0, 3)).toEqual([second, third, fourth]);
    expect(after(ready)).not.toContainEqual(called);
    const e = engine(storedAutoplay);
    const shown = upcoming(ready, e).map((entry) => entry.item.ref);
    expect(shown.slice(0, 3)).toEqual([called, first, second]);
    let stepped = ready;
    for (const ref of shown.slice(0, 3)) {
      stepped = step(stepped, 'next', e);
      expect(stepped.queues.spoken.current?.ref).toEqual(ref);
    }
  });

  it('follows the called one with nothing else in the queue', async () => {
    const [first, second] = episodesInOrder(db, show2.id).map((e) => abs(e.id));
    const s = playing('music', { ref: mix[0]! });
    s.queues.spoken = {
      ...emptyQueue(),
      user: [{ ...item({ ref: first! }), asked: 'last', called: true }],
    };
    const ready = await prepareAutoplay(s, resolver().deps);
    expect(after(ready)[0]).toEqual(second);
  });
});
