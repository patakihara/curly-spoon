import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { MediaRef, QueueItem, QueueType } from '@auralis/schema';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { itemSummarySchema, playSessionSchema } from '../adapters/audiobookshelf/schemas.js';
import { recordingSchema } from '../adapters/http/recording.js';
import { indexQueryResultSchema } from '../adapters/jellyfin/schemas.js';
import { emptyQueue, type QueueEntry, type SessionValue } from '../store/listening.js';
import {
  add,
  addEntries,
  type Block,
  clear,
  defaultAction,
  enterDigest,
  jump,
  move,
  queued,
  remove,
  resumeSaved,
  setQueueStyle,
  setRepeat,
  shuffle,
  step,
  switchTo,
  type EngineDeps,
  type Expansion,
} from './engine.js';
import { upcoming } from './upcoming.js';

const ADAPTERS = fileURLToPath(new URL('../adapters/', import.meta.url));

function recordedJson(upstream: 'audiobookshelf' | 'jellyfin', call: string): unknown {
  const file = join(ADAPTERS, upstream, 'recordings', `${call}.json`);
  const { response } = recordingSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
  if (response.body === null || !('json' in response.body)) throw new Error(call);
  return response.body.json;
}

/** A recorded album's tracks, in the order the index plays them. */
function recordedAlbum(call: string): { album: MediaRef; tracks: MediaRef[] } {
  const { Items } = indexQueryResultSchema.parse(recordedJson('jellyfin', call));
  const albumId = Items[0]?.AlbumId;
  if (albumId == null) throw new Error(call);
  return {
    album: { source: 'jellyfin', id: albumId },
    tracks: Items.map((t) => ({ source: 'jellyfin' as const, id: t.Id })),
  };
}

const first = recordedAlbum('index-album-tracks-1');
const second = recordedAlbum('index-album-tracks-2');
const [trackX, trackY] = [second.tracks[0]!, second.tracks[1]!];

const show2 = itemSummarySchema.parse(recordedJson('audiobookshelf', 'index-show-2'));
if (show2.mediaType !== 'podcast') throw new Error('index-show-2 is a show');
const show: MediaRef = { source: 'abs', id: show2.id };
const episodes: MediaRef[] = show2.media.episodes.map((e) => ({ source: 'abs', id: e.id }));
const [episodeE, episodeF] = [episodes[0]!, episodes[1]!];

const played = playSessionSchema
  .extend({ libraryItemId: z.string() })
  .parse(recordedJson('audiobookshelf', 'item-play'));
const book: MediaRef = { source: 'abs', id: played.libraryItemId };
const chapterCount = played.chapters?.length ?? 0;

const key = (ref: MediaRef) => `${ref.source}:${ref.id}`;

/** The index lookup, over the recordings. */
const index = new Map<string, Expansion>([
  ...[first, second].map(({ album, tracks }): [string, Expansion] => [
    key(album),
    { kind: 'album', entries: tracks.map((ref) => ({ ref })), from: { kind: 'album', ref: album } },
  ]),
  ...second.tracks.map((ref): [string, Expansion] => [
    key(ref),
    { kind: 'track', entries: [{ ref }], from: null },
  ]),
  ...first.tracks.map((ref): [string, Expansion] => [
    key(ref),
    { kind: 'track', entries: [{ ref }], from: null },
  ]),
  ...episodes.map((ref): [string, Expansion] => [
    key(ref),
    { kind: 'episode', entries: [{ ref }], from: { kind: 'show', ref: show } },
  ]),
  [
    key(book),
    {
      kind: 'book',
      entries: Array.from({ length: chapterCount }, (_, chapter) => ({ ref: book, chapter })),
      from: { kind: 'book', ref: book },
    },
  ],
]);

function deps(autoplay: EngineDeps['autoplay'] = () => null): EngineDeps {
  let id = 0;
  let clock = 1000;
  return {
    expand: (ref) => index.get(key(ref)) ?? null,
    autoplay,
    newId: () => `00000000-0000-4000-8000-${String(++id).padStart(12, '0')}`,
    now: () => (clock += 1000),
    random: () => 0,
  };
}

const empty = (queueStyle: SessionValue['queueStyle'] = 'youtube'): SessionValue => ({
  active: 'music',
  switchAfterCurrent: null,
  queueStyle,
  autoplayOn: { music: true, spoken: true },
  queues: {
    music: emptyQueue(),
    spoken: emptyQueue(),
  },
  history: [],
  shuffle: false,
  repeat: 'off',
  musicFrom: 0,
  autoplay: { music: null, spoken: null },
  radio: null,
  autoplayAt: null,
  spokenDigest: null,
  saved: [],
});

/** Runs each change in turn, failing on a ref the index does not hold. */
function run(session: SessionValue, ...changes: ((s: SessionValue) => SessionValue | null)[]) {
  return changes.reduce((s, change) => {
    const next = change(s);
    if (next === null) throw new Error('the index does not hold that ref');
    return next;
  }, session);
}

const refOf = (item: QueueItem | null) =>
  item === null
    ? null
    : item.chapter === undefined
      ? item.ref
      : { ...item.ref, chapter: item.chapter };
const refs = (items: readonly QueueItem[]) => items.map(refOf);
const order = (s: SessionValue, queue: QueueType) => [
  refOf(s.queues[queue].current),
  ...refs(queued(s.queues[queue])),
];

describe('[M1.sessions/b] the music and spoken queues', () => {
  it('advance independently, and the meta-queue switch changes which one the controls drive', () => {
    const d = deps();
    let s = run(
      empty(),
      (s) => add(s, first.album, 'now', d),
      (s) => add(s, episodeE, 'end', d),
      (s) => add(s, episodeF, 'end', d),
    );
    expect(s.active).toBe('music');
    expect(s.queues.spoken.current).toBeNull();

    s = step(s, 'next', d);
    expect(refOf(s.queues.music.current)).toEqual(first.tracks[1]);
    expect(refs(s.queues.spoken.user)).toEqual([episodeE, episodeF]);

    s = switchTo(s, 'spoken', d);
    expect(s.active).toBe('spoken');
    expect(refOf(s.queues.spoken.current)).toEqual(episodeE);
    expect(refOf(s.queues.music.current)).toEqual(first.tracks[1]);

    s = step(s, 'next', d);
    expect(refOf(s.queues.spoken.current)).toEqual(episodeF);
    expect(refOf(s.queues.music.current)).toEqual(first.tracks[1]);
    expect(refs(s.queues.music.user)).toEqual(first.tracks.slice(2));

    s = switchTo(s, 'music', d);
    s = step(s, 'next', d);
    expect(refOf(s.queues.music.current)).toEqual(first.tracks[2]);
    expect(refOf(s.queues.spoken.current)).toEqual(episodeF);
  });

  it('plays an episode put next during a song right after that song, then on the spoken queue', () => {
    const d = deps();
    let s = run(
      empty(),
      (s) => add(s, first.album, 'now', d),
      (s) => add(s, episodeE, 'next', d),
    );
    expect(s.active).toBe('music');
    expect(refOf(s.queues.music.current)).toEqual(first.tracks[0]);
    expect(s.switchAfterCurrent).toBe('spoken');

    s = step(s, 'next', d);

    expect(s.active).toBe('spoken');
    expect(refOf(s.queues.spoken.current)).toEqual(episodeE);
    expect(s.history.map((h) => h.ref)).toEqual([first.tracks[0]]);
    expect(s.switchAfterCurrent).toBeNull();
    expect(order(s, 'music')).toEqual([null, ...first.tracks.slice(1)]);
  });

  it('pauses, not clears, the other queue when one starts, and keeps a paused episode queued', () => {
    const d = deps();
    let s = run(
      empty(),
      (s) => add(s, episodeE, 'now', d),
      (s) => add(s, first.album, 'now', d),
    );
    expect(s.active).toBe('music');
    expect(refOf(s.queues.spoken.current)).toEqual(episodeE);

    s = run(s, (s) => add(s, episodeF, 'next', d));
    s = step(s, 'next', d);

    expect(refOf(s.queues.spoken.current)).toEqual(episodeF);
    expect(refs(s.queues.spoken.user)).toEqual([episodeE]);
  });

  it("keeps a book put next on a paused queue whole, and the paused episode's place in it", () => {
    const d = deps();
    let s = run(empty(), (s) => add(s, episodeE, 'now', d));
    s = {
      ...s,
      queues: { ...s.queues, spoken: { ...s.queues.spoken, position: { ms: 61_000, takenAt: 5 } } },
    };
    s = run(
      s,
      (s) => add(s, first.album, 'now', d),
      (s) => add(s, book, 'next', d),
    );
    const chapters = Array.from({ length: chapterCount }, (_, chapter) => ({ ...book, chapter }));

    s = step(s, 'next', d);
    expect(order(s, 'spoken')).toEqual([...chapters, episodeE]);
    expect(s.queues.spoken.position).toBeNull();

    chapters.forEach(() => (s = step(s, 'next', d)));
    expect(refOf(s.queues.spoken.current)).toEqual(episodeE);
    expect(s.queues.spoken.position).toEqual({ ms: 61_000, takenAt: 5 });
  });

  it('starts autoplay when the switch lands on a queue with nothing left', () => {
    const d = deps((queue) => (queue === 'spoken' ? { ref: episodeF } : null));
    const s = switchTo(
      run(empty(), (s) => add(s, trackX, 'now', d)),
      'spoken',
      d,
    );

    expect(s.active).toBe('spoken');
    expect(refOf(s.queues.spoken.current)).toEqual(episodeF);
    expect(refOf(s.queues.music.current)).toEqual(trackX);
  });

  it('asks the injected autoplay for the queue that ran out, and stops when it has nothing', () => {
    const asked: QueueType[] = [];
    const next: QueueEntry = { ref: first.tracks[5]! };
    const d = deps((queue) => {
      asked.push(queue);
      return queue === 'music' ? next : null;
    });
    let s = run(empty(), (s) => add(s, trackX, 'now', d));

    s = step(s, 'next', d);
    expect(refOf(s.queues.music.current)).toEqual(first.tracks[5]);

    s = run(s, (s) => add(s, episodeE, 'now', d));
    s = step(s, 'next', d);
    expect(s.queues.spoken.current).toBeNull();
    expect(asked).toEqual(['music', 'spoken']);
  });
});

describe('[M1.sessions/c] Play next and Add to queue', () => {
  it('YouTube Music style: Play next right after the current item, Add to queue after everything', () => {
    const d = deps();
    const s = run(
      empty('youtube'),
      (s) => add(s, first.album, 'now', d),
      (s) => add(s, trackX, 'next', d),
      (s) => add(s, trackY, 'end', d),
    );

    expect(order(s, 'music')).toEqual([first.tracks[0], trackX, ...first.tracks.slice(1), trackY]);
    expect(s.queues.music.context).toEqual({
      group: expect.any(String),
      from: { kind: 'album', ref: first.album },
      items: [],
    });
  });

  it('YouTube Music style: an album put next goes in whole, in order, ahead of the queue', () => {
    const d = deps();
    const s = run(
      empty('youtube'),
      (s) => add(s, trackX, 'now', d),
      (s) => add(s, trackY, 'end', d),
      (s) => add(s, first.album, 'next', d),
    );

    expect(order(s, 'music')).toEqual([trackX, ...first.tracks, trackY]);
  });

  it('YouTube Music style: Play on an album keeps the rest of the queue after it', () => {
    const d = deps();
    const s = run(
      empty('youtube'),
      (s) => add(s, trackX, 'now', d),
      (s) => add(s, trackY, 'end', d),
      (s) => add(s, first.album, 'now', d),
    );

    expect(order(s, 'music')).toEqual([...first.tracks, trackY]);
    expect(s.history.map((h) => h.ref)).toEqual([trackX]);
  });

  it('Spotify style: current, your queue with Play next at its front, then the playing-from album', () => {
    const d = deps();
    const s = run(
      empty('spotify'),
      (s) => add(s, first.album, 'now', d),
      (s) => add(s, trackY, 'end', d),
      (s) => add(s, trackX, 'next', d),
    );

    expect(refOf(s.queues.music.current)).toEqual(first.tracks[0]);
    expect(refs(s.queues.music.user)).toEqual([trackX, trackY]);
    expect(s.queues.music.context).toEqual({
      group: expect.any(String),
      from: { kind: 'album', ref: first.album },
      items: expect.any(Array),
    });
    expect(order(s, 'music')).toEqual([first.tracks[0], trackX, trackY, ...first.tracks.slice(1)]);
  });

  it('Spotify style: playing on steps through your queue before the album', () => {
    const d = deps();
    let s = run(
      empty('spotify'),
      (s) => add(s, first.album, 'now', d),
      (s) => add(s, trackX, 'end', d),
    );

    s = step(s, 'next', d);
    expect(refOf(s.queues.music.current)).toEqual(trackX);
    s = step(s, 'next', d);
    expect(refOf(s.queues.music.current)).toEqual(first.tracks[1]);
  });

  it("Spotify style: Play on a second album plays from it, the first album's rest after it", () => {
    const d = deps();
    const s = run(
      empty('spotify'),
      (s) => add(s, first.album, 'now', d),
      (s) => add(s, trackX, 'end', d),
      (s) => add(s, second.album, 'now', d),
    );

    expect(refs(s.queues.music.user)).toEqual([trackX]);
    expect(s.queues.music.context?.from).toEqual({ kind: 'album', ref: second.album });
    expect(order(s, 'music')).toEqual([
      second.tracks[0],
      trackX,
      ...second.tracks.slice(1),
      ...first.tracks.slice(1),
    ]);
  });

  it('a style change to YouTube Music style folds what is left of the album into the queue', () => {
    const d = deps();
    const spotify = run(
      empty('spotify'),
      (s) => add(s, first.album, 'now', d),
      (s) => add(s, trackX, 'end', d),
    );

    const s = setQueueStyle(spotify, 'youtube');

    expect(s.queueStyle).toBe('youtube');
    expect(order(s, 'music')).toEqual(order(spotify, 'music'));
    expect(s.queues.music.context).toEqual({
      group: expect.any(String),
      from: { kind: 'album', ref: first.album },
      items: [],
    });
  });

  it('a style change to Auralis style keeps everything queued, in order, and again changes nothing', () => {
    const d = deps();
    const spotify = run(
      empty('spotify'),
      (s) => add(s, first.album, 'now', d),
      (s) => add(s, trackX, 'end', d),
    );

    const s = setQueueStyle(spotify, 'auralis');

    expect(s.queueStyle).toBe('auralis');
    expect(order(s, 'music')).toEqual(order(spotify, 'music'));
    // The autoplay switches bring it here too, with the style as it was.
    expect(setQueueStyle(s, 'auralis')).toEqual(s);
  });
});

describe('[M1.sessions/d] Back and Forward', () => {
  it('Back returns to the previously played item across both queues, and Forward to the one it left', () => {
    const d = deps();
    let s = run(
      empty(),
      (s) => add(s, trackX, 'now', d),
      (s) => add(s, episodeE, 'next', d),
    );
    s = step(s, 'next', d);
    expect(refOf(s.queues.spoken.current)).toEqual(episodeE);

    s = step(s, 'back', d);
    expect(s.active).toBe('music');
    expect(refOf(s.queues.music.current)).toEqual(trackX);
    expect(refs(s.queues.spoken.user)[0]).toEqual(episodeE);
    expect(s.history.map((h) => h.ref)).toEqual([trackX]);

    s = step(s, 'next', d);
    expect(s.active).toBe('spoken');
    expect(refOf(s.queues.spoken.current)).toEqual(episodeE);
    expect(s.history.map((h) => h.ref)).toEqual([trackX]);
  });

  it('walks back several plays over both queues and forward again in the order they played', () => {
    const d = deps();
    let s = run(
      empty(),
      (s) => add(s, first.album, 'now', d),
      (s) => add(s, episodeE, 'next', d),
    );
    s = step(s, 'next', d);
    s = step(s, 'next', d);
    s = run(s, (s) => add(s, trackX, 'now', d));
    s = step(s, 'next', d);
    const walkedFrom = refOf(s.queues.music.current);
    expect(s.history.map((h) => h.ref)).toEqual([first.tracks[0], episodeE, trackX]);

    const backs = [1, 2, 3].map(() => (s = step(s, 'back', d)));
    expect(backs.map((b) => [b.active, refOf(b.queues[b.active].current)])).toEqual([
      ['music', trackX],
      ['spoken', episodeE],
      ['music', first.tracks[0]],
    ]);
    expect(step(s, 'back', d)).toEqual(s);

    const forwards = [1, 2, 3].map(() => (s = step(s, 'next', d)));
    expect(forwards.map((f) => [f.active, refOf(f.queues[f.active].current)])).toEqual([
      ['spoken', episodeE],
      ['music', trackX],
      ['music', walkedFrom],
    ]);
    expect(s.history.map((h) => h.ref)).toEqual([first.tracks[0], episodeE, trackX]);
  });

  it('never takes a play out of history, and a new play ends the walk without queuing its plays', () => {
    const d = deps();
    let s = run(empty(), (s) => add(s, first.album, 'now', d));
    s = step(s, 'next', d);
    s = step(s, 'next', d);
    const history = s.history;

    s = step(s, 'back', d);
    s = step(s, 'back', d);
    expect(s.history).toEqual(history);
    // Put next during the walk: queued by you, so it stays queued once the walk ends.
    s = run(s, (s) => add(s, trackY, 'next', d));

    s = run(s, (s) => add(s, trackX, 'now', d));
    // The track Back first left goes to history as played; the replays it stepped over are there.
    expect(s.history.map((h) => h.ref)).toEqual([...history.map((h) => h.ref), first.tracks[2]]);
    expect(order(s, 'music')).toEqual([trackX, trackY, ...first.tracks.slice(3)]);

    s = step(s, 'next', d);
    expect(refOf(s.queues.music.current)).toEqual(trackY);
    s = step(s, 'next', d);
    expect(refOf(s.queues.music.current)).toEqual(first.tracks[3]);
    expect(s.history.map((h) => h.ref)).toEqual([
      ...history.map((h) => h.ref),
      first.tracks[2],
      trackX,
      trackY,
    ]);
  });

  it('plays a song put next during a walk right after the replay, and records each play once', () => {
    const d = deps();
    let s = run(empty(), (s) => add(s, first.album, 'now', d));
    s = step(s, 'next', d);
    s = step(s, 'next', d);
    s = step(s, 'back', d);
    s = step(s, 'back', d);
    expect(refOf(s.queues.music.current)).toEqual(first.tracks[0]);

    s = run(s, (s) => add(s, trackX, 'next', d));
    const heard = [1, 2, 3].map(() => refOf((s = step(s, 'next', d)).queues.music.current));

    expect(heard).toEqual([trackX, first.tracks[1], first.tracks[2]]);
    s = step(s, 'next', d);
    expect(s.history.map((h) => h.ref)).toEqual([
      first.tracks[0],
      first.tracks[1],
      trackX,
      first.tracks[2],
    ]);
  });

  it('keeps a walk over both queues in order around a song put next, recording each play once', () => {
    const d = deps();
    let s = run(
      empty(),
      (s) => add(s, first.album, 'now', d),
      (s) => add(s, episodeE, 'next', d),
    );
    s = step(s, 'next', d);
    s = step(s, 'next', d);
    s = switchTo(s, 'music', d);
    s = step(s, 'next', d);
    expect(s.history.map((h) => h.ref)).toEqual([first.tracks[0], episodeE, first.tracks[1]]);
    [1, 2, 3].forEach(() => (s = step(s, 'back', d)));
    expect(refOf(s.queues.music.current)).toEqual(first.tracks[0]);

    s = step(s, 'next', d);
    expect(refOf(s.queues.spoken.current)).toEqual(episodeE);
    s = run(s, (s) => add(s, trackX, 'next', d));
    const heard = [1, 2, 3].map(() => {
      s = step(s, 'next', d);
      return [s.active, refOf(s.queues[s.active].current)];
    });

    expect(heard).toEqual([
      ['music', trackX],
      ['music', first.tracks[1]],
      ['music', first.tracks[2]],
    ]);
    s = step(s, 'next', d);
    expect(s.history.map((h) => h.ref)).toEqual([
      first.tracks[0],
      episodeE,
      first.tracks[1],
      trackX,
      first.tracks[2],
    ]);
  });

  it('Back retraces what actually played after a song put next during a walk', () => {
    const d = deps();
    let s = run(empty(), (s) => add(s, first.album, 'now', d));
    s = step(s, 'next', d);
    s = step(s, 'next', d);
    s = step(s, 'back', d);
    s = step(s, 'back', d);
    s = run(s, (s) => add(s, trackX, 'next', d));
    [1, 2, 3].forEach(() => (s = step(s, 'next', d)));
    expect(refOf(s.queues.music.current)).toEqual(first.tracks[2]);

    const backs = [1, 2, 3].map(() => refOf((s = step(s, 'back', d)).queues.music.current));

    expect(backs).toEqual([first.tracks[1], trackX, first.tracks[0]]);
    expect(step(s, 'back', d)).toEqual(s);
  });

  it('Back from a song played now during a walk walks the track Back first left, then what played before it', () => {
    const d = deps();
    let s = run(empty(), (s) => add(s, first.album, 'now', d));
    s = step(s, 'next', d);
    s = step(s, 'next', d);
    s = step(s, 'back', d);
    s = step(s, 'back', d);
    s = run(s, (s) => add(s, trackX, 'now', d));

    const walked = [1, 2, 3].map(() => refOf((s = step(s, 'back', d)).queues.music.current));

    expect(walked).toEqual([first.tracks[2], first.tracks[1], first.tracks[0]]);
    expect(step(s, 'back', d)).toEqual(s);
    const forward = [1, 2, 3].map(() => refOf((s = step(s, 'next', d)).queues.music.current));
    expect(forward).toEqual([first.tracks[1], first.tracks[2], trackX]);
  });

  it('Back from a play now after a walk walks history in play order: a song played during the walk sits where it played', () => {
    const d = deps();
    let s = run(empty(), (s) => add(s, first.album, 'now', d));
    s = step(s, 'next', d);
    s = step(s, 'next', d);
    s = step(s, 'back', d);
    s = step(s, 'back', d);
    s = run(s, (s) => add(s, trackY, 'next', d));
    s = step(s, 'next', d);
    expect(refOf(s.queues.music.current)).toEqual(trackY);
    s = run(s, (s) => add(s, trackX, 'now', d));

    const walked = [1, 2, 3, 4].map(() => refOf((s = step(s, 'back', d)).queues.music.current));

    // trackY followed the replay of the first track, so it sits right after it.
    expect(walked).toEqual([first.tracks[2], first.tracks[1], trackY, first.tracks[0]]);
    expect(step(s, 'back', d)).toEqual(s);
  });

  it('Back from an episode played now during a walk over another show walks that show back', () => {
    const d = deps();
    let s = run(
      empty(),
      (s) => add(s, episodeE, 'now', d),
      (s) => add(s, episodeF, 'now', d),
    );
    s = step(s, 'back', d);
    const other = episodes[2]!;
    s = run(s, (s) => add(s, other, 'now', d));
    expect(order(s, 'spoken')).toEqual([other]);

    const walked = [1, 2].map(() => refOf((s = step(s, 'back', d)).queues.spoken.current));

    expect(walked).toEqual([episodeF, episodeE]);
  });

  it('pauses the other queue’s walk whole when a new play starts in one queue, either way', () => {
    const d = deps();
    // A walk in the spoken queue, then a song played now: the episode Back left waits, unrecorded.
    let spoken = run(
      empty(),
      (s) => add(s, episodeE, 'now', d),
      (s) => add(s, episodeF, 'now', d),
    );
    spoken = step(spoken, 'back', d);
    const heard = spoken.history.map((h) => h.ref);
    spoken = run(spoken, (s) => add(s, trackX, 'now', d));
    expect(spoken.history.map((h) => h.ref)).toEqual(heard);
    expect(order(spoken, 'spoken')).toEqual([episodeE, episodeF]);

    // A walk in the music queue, then an episode played now: the track Back left waits too.
    let music = run(
      empty(),
      (s) => add(s, trackX, 'now', d),
      (s) => add(s, trackY, 'now', d),
    );
    music = step(music, 'back', d);
    const played = music.history.map((h) => h.ref);
    music = run(music, (s) => add(s, episodeE, 'now', d));
    expect(music.history.map((h) => h.ref)).toEqual(played);
    expect(order(music, 'music')).toEqual([trackX, trackY]);
  });

  it('Forward follows the queue: a walk reordered in the queue plays in its new order', () => {
    const d = deps();
    let s = run(empty(), (s) => add(s, first.album, 'now', d));
    s = step(s, 'next', d);
    s = step(s, 'next', d);
    s = step(s, 'back', d);
    s = step(s, 'back', d);
    const [walkA2, walkA3, ...rest] = s.queues.music.user;
    expect(refs([walkA2!, walkA3!])).toEqual([first.tracks[1], first.tracks[2]]);
    s = { ...s, queues: { ...s.queues, music: { ...s.queues.music } } };
    s.queues.music.user = [walkA3!, walkA2!, ...rest];

    const heard = [1, 2].map(() => refOf((s = step(s, 'next', d)).queues.music.current));

    expect(heard).toEqual([first.tracks[2], first.tracks[1]]);
    expect(refOf(step(s, 'back', d).queues.music.current)).toEqual(first.tracks[2]);
  });

  it('never records the replayed item again when the switch or Play now ends the walk', () => {
    const d = deps();
    let s = run(
      empty(),
      (s) => add(s, first.album, 'now', d),
      (s) => add(s, episodeE, 'next', d),
    );
    s = step(s, 'next', d);
    s = step(s, 'next', d);
    s = run(s, (s) => add(s, trackX, 'now', d));
    s = step(s, 'back', d);
    s = step(s, 'back', d);
    expect(refOf(s.queues.music.current)).toEqual(first.tracks[0]);
    const history = s.history.map((h) => h.ref);
    expect(history).toEqual([first.tracks[0], episodeE]);

    const switched = step(switchTo(switchTo(s, 'spoken', d), 'music', d), 'next', d);
    expect(switched.history.map((h) => h.ref)).toEqual(history);

    s = run(s, (s) => add(s, episodeF, 'now', d));
    // An episode played now pauses music: its walk stays queued, nothing recorded.
    s = switchTo(s, 'music', d);
    s = step(s, 'next', d);
    expect(refOf(s.queues.music.current)).toEqual(trackX);
    expect(s.history.map((h) => h.ref)).toEqual(history);
  });
});

describe('[M1.sessions/c] default button actions', () => {
  const d = deps();
  const musicPlaying = run(empty(), (s) => add(s, trackX, 'now', d));
  const spokenPlaying = run(empty(), (s) => add(s, episodeE, 'now', d));

  it('plays a song next and puts an album at the end while music plays', () => {
    expect(defaultAction(musicPlaying, 'track')).toBe('next');
    expect(defaultAction(musicPlaying, 'album')).toBe('end');
  });

  it('starts playback from any item when nothing is playing', () => {
    for (const kind of ['track', 'album', 'episode', 'book'] as const) {
      expect(defaultAction(empty(), kind)).toBe('now');
    }
    const idle = run(empty(), (s) => add(s, first.album, 'default', deps()));
    expect(order(idle, 'music')).toEqual(first.tracks);
    expect(refOf(idle.queues.music.current)).toEqual(first.tracks[0]);
  });

  it('plays music now while a podcast or book is playing', () => {
    expect(defaultAction(spokenPlaying, 'track')).toBe('now');
    expect(defaultAction(spokenPlaying, 'album')).toBe('now');
  });

  it('plays an episode or a book next while something plays', () => {
    for (const kind of ['episode', 'book'] as const) {
      expect(defaultAction(musicPlaying, kind)).toBe('next');
      expect(defaultAction(spokenPlaying, kind)).toBe('next');
    }
  });

  it('applies them through add: a book enters as its chapters, played now when idle', () => {
    const idle = run(empty(), (s) => add(s, book, 'default', deps()));
    expect(idle.active).toBe('spoken');
    expect(order(idle, 'spoken')).toEqual(
      Array.from({ length: chapterCount }, (_, chapter) => ({ ...book, chapter })),
    );

    const busy = run(musicPlaying, (s) => add(s, episodeE, 'default', deps()));
    expect(busy.active).toBe('music');
    expect(refs(busy.queues.spoken.user)).toEqual([episodeE]);
    expect(busy.switchAfterCurrent).toBe('spoken');

    const songDuringSpoken = run(spokenPlaying, (s) => add(s, trackX, 'default', deps()));
    expect(songDuringSpoken.active).toBe('music');
    expect(refOf(songDuringSpoken.queues.music.current)).toEqual(trackX);
    expect(refOf(songDuringSpoken.queues.spoken.current)).toEqual(episodeE);
  });

  it('adds nothing for a ref the index does not hold', () => {
    expect(add(empty(), { source: 'abs', id: 'not-indexed' }, 'default', deps())).toBeNull();
  });
});

describe('a digest’s own queue', () => {
  const digest = 'digest-1';
  const episodeG = episodes[2]!;

  it('ends a walk Back started, on entering a digest and on coming back', () => {
    const d = deps();
    const walking = run(
      empty(),
      (s) => add(s, episodeE, 'now', d),
      (s) => add(s, episodeF, 'now', d),
      (s) => step(s, 'back', d),
    );
    expect(walking.queues.spoken.user.some((i) => i.walk !== undefined)).toBe(true);

    const entered = enterDigest(walking, digest, [{ ref: episodeG }], undefined, d)!;
    const saved = entered.saved[0]!.queue;
    expect(saved.user.some((i) => i.walk !== undefined)).toBe(false);
    const back = resumeSaved(entered, null, d);
    expect(back.queues.spoken.user.some((i) => i.walk !== undefined)).toBe(false);
    expect(order(back, 'spoken')).toEqual(order(walking, 'spoken'));
  });

  it('gives an entry brought back a new id when its id is already taken', () => {
    const d = deps();
    const s = run(
      empty(),
      (s) => add(s, trackX, 'now', d),
      (s) => add(s, episodeE, 'next', d),
    );
    const taken = s.queues.music.current!.itemId;
    const clashing: SessionValue = {
      ...s,
      spokenDigest: digest,
      saved: [
        {
          owner: null,
          queue: {
            ...emptyQueue(),
            current: { itemId: taken, ref: episodeE },
            user: [
              { itemId: 'twice', ref: episodeF },
              { itemId: 'twice', ref: episodeG },
            ],
          },
          autoplay: null,
          savedAt: 0,
        },
      ],
    };

    const back = resumeSaved(clashing, null, d);

    const ids = [
      back.queues.music.current,
      back.queues.spoken.current,
      ...back.queues.spoken.user,
    ].map((i) => i!.itemId);
    expect(new Set(ids).size).toBe(ids.length);
    expect(order(back, 'spoken')).toEqual([episodeE, episodeF, episodeG]);
  });
});

describe('[M2.layers] where an add lands', () => {
  /** Whole things by their capital: albums A to D, playlist P, books K and M; anything else is single. */
  const lengths: Record<string, number> = { A: 10, B: 3, C: 2, D: 1, K: 5, M: 3 };
  const isBook = (id: string) => /^[KM]$/.test(id);
  const songs = (id: string, n: number) =>
    Array.from({ length: n }, (_, at) => ({ ref: ref(`${id}${at + 1}`) }));
  const ref = (id: string): MediaRef => ({
    source: /^([KM]|e\d)/.test(id) ? 'abs' : 'jellyfin',
    id,
  });
  const playlist = (n: number): Expansion => ({
    kind: 'track',
    entries: songs('P', n),
    from: { kind: 'list', list: 'P' },
  });
  function what(id: string): Expansion {
    const n = lengths[id];
    if (n === undefined) {
      return ref(id).source === 'abs'
        ? { kind: 'episode', entries: [{ ref: ref(id) }], from: { kind: 'show', ref: ref('show') } }
        : { kind: 'track', entries: [{ ref: ref(id) }], from: null };
    }
    if (!isBook(id))
      return { kind: 'album', entries: songs(id, n), from: { kind: 'album', ref: ref(id) } };
    const entries = Array.from({ length: n }, (_, chapter) => ({ ref: ref(id), chapter }));
    return { kind: 'book', entries, from: { kind: 'book', ref: ref(id) } };
  }
  const name = (item: QueueItem | null) =>
    item === null ? null : `${item.ref.id}${item.chapter === undefined ? '' : item.chapter + 1}`;

  /** One device in a style; things are added by name, each step answering for what plays. */
  function player(style: SessionValue['queueStyle'], autoplay?: EngineDeps['autoplay']) {
    const d = deps(autoplay);
    let s = empty(style);
    const id = (entry: string) =>
      (['music', 'spoken'] as const)
        .flatMap((q) => queued(s.queues[q]))
        .find((item) => name(item) === entry)!.itemId;
    const put = (thing: string | Expansion, how: 'now' | 'next' | 'end', block?: Block) => {
      const expansion = typeof thing === 'string' ? what(thing) : thing;
      s = addEntries(s, expansion, how, d, block)!;
    };
    return {
      play: (thing: string | Expansion, at?: number) =>
        put(thing, 'now', at === undefined ? {} : { start: at - 1, within: true }),
      next: (thing: string | Expansion) => put(thing, 'next'),
      last: (thing: string | Expansion) => put(thing, 'end'),
      jump: (entry: string) => (s = jump(s, id(entry), d)!),
      remove: (...entries: string[]) => (s = remove(s, entries.map(id), d)!),
      change: (make: (s: SessionValue, d: EngineDeps) => SessionValue) => (s = make(s, d)),
      id,
      get session() {
        return s;
      },
      get queue() {
        return s.queues[s.active];
      },
      playing: () => name(s.queues[s.active].current),
      /** The queue that plays, or `queue`, list by list. */
      lists: (queue = s.active) => {
        const { user, context, line } = s.queues[queue];
        return [user, context?.items ?? [], line].map((list) => list.map(name).join(' '));
      },
      steps: (n: number, way: 'next' | 'back' = 'next') =>
        Array.from({ length: n }, () => name((s = step(s, way, d)).queues[s.active].current)),
      /** What is shown as playing next, `>` before one in the other queue than the entry before it. */
      upcoming: () => {
        let on = s.active;
        return upcoming(s, d).map(({ queue, item }) => {
          const over = queue !== on;
          on = queue;
          return `${over ? '> ' : ''}${name(item)}`;
        });
      },
      history: () => s.history.map((h) => `${h.ref.id}${h.skipped ? ' skipped' : ''}`),
    };
  }

  /** What each queue holds before the add: A from song 9, x put next, y put last. */
  const before = (style: SessionValue['queueStyle']) => {
    const p = player(style);
    p.play('A', 9);
    p.next('x');
    p.last('y');
    return p;
  };

  it.each([
    // style, button, thing, what plays, then: right after, playing from, lined up.
    ['youtube', 'next', 's', 'A9', ['s x A10 y', '', '']],
    ['youtube', 'next', 'B', 'A9', ['B1 B2 B3 x A10 y', '', '']],
    ['youtube', 'last', 's', 'A9', ['x A10 y s', '', '']],
    ['youtube', 'last', 'B', 'A9', ['x A10 y B1 B2 B3', '', '']],
    ['youtube', 'play', 's', 's', ['x A10 y', '', '']],
    ['youtube', 'play', 'B', 'B1', ['B2 B3 x A10 y', '', '']],
    ['spotify', 'next', 's', 'A9', ['s x y', 'A10', '']],
    ['spotify', 'next', 'B', 'A9', ['B1 B2 B3 x y', 'A10', '']],
    ['spotify', 'last', 's', 'A9', ['x y s', 'A10', '']],
    ['spotify', 'last', 'B', 'A9', ['x y B1 B2 B3', 'A10', '']],
    ['spotify', 'play', 's', 's', ['x y', 'A10', '']],
    ['spotify', 'play', 'B', 'B1', ['x y', 'B2 B3 A10', '']],
    ['auralis', 'next', 's', 'A9', ['x s', 'A10', 'y']],
    ['auralis', 'next', 'B', 'A9', ['x', 'A10', 'B1 B2 B3 y']],
    ['auralis', 'last', 's', 'A9', ['x', 'A10', 'y s']],
    ['auralis', 'last', 'B', 'A9', ['x', 'A10', 'y B1 B2 B3']],
    ['auralis', 'play', 's', 's', ['x', 'A10', 'y']],
    ['auralis', 'play', 'B', 'B1', ['x', 'B2 B3', 'y']],
  ] as const)('[M2.layers/a] %s style, %s %s', (style, button, thing, plays, lists) => {
    const p = before(style);
    p[button](thing);
    expect(p.playing()).toBe(plays);
    expect(p.lists()).toEqual(lists);
  });

  it.each([
    ['youtube', ['K2 K3 K4 K5 e1', '', '']],
    ['spotify', ['e1', 'K2 K3 K4 K5', '']],
    ['auralis', ['', 'K2 K3 K4 K5', 'e1']],
  ] as const)('[M2.layers/a] the spoken queue follows %s style too', (style, lists) => {
    const p = player(style);
    p.play('K');
    p.last('e1');
    expect(p.lists()).toEqual(lists);
    // A single episode leaves what the queue plays from alone, its show no reason to change it.
    if (style === 'youtube') return;
    p.play('e2');
    expect(p.lists()).toEqual(lists);
    expect(p.queue.context?.from).toEqual({ kind: 'book', ref: ref('K') });
  });

  it.each(['youtube', 'spotify', 'auralis'] as const)(
    '[M2.layers/a] with nothing playing, Play, Play next and Play last all play, in %s style',
    (style) => {
      for (const button of ['play', 'next', 'last'] as const) {
        for (const [thing, first] of [
          ['s', 's'],
          ['B', 'B1'],
          ['e1', 'e1'],
          ['K', 'K1'],
        ] as const) {
          const p = player(style);
          p[button](thing);
          expect(p.playing(), `${button} ${thing}`).toBe(first);
        }
      }
    },
  );

  type Player = ReturnType<typeof player>;
  const A = (p: Player) => p.play('A', 3);
  // The model's cases within one queue: what is done, and what plays, `*` for whatever comes between.
  it.each<[string, (p: Player) => unknown, string]>([
    ['Play song during album', (p) => (A(p), p.play('s')), 's A4'],
    ['Play next song', (p) => (A(p), p.next('s')), 'A3 s A4'],
    ['Play last song', (p) => (A(p), p.last('s')), 'A3 A4 A5 A6 A7 A8 A9 A10 s'],
    ['two Play nexts, in order', (p) => (A(p), p.next('s'), p.next('t')), 'A3 s t A4'],
    ['Play album drops the old one', (p) => (A(p), p.play('C')), 'C1 C2 -'],
    ['Play next album waits', (p) => (p.play('A', 9), p.next('B')), 'A9 A10 B1 B2 B3 -'],
    ['albums in order', (p) => (p.play('A', 10), p.next('D'), p.next('C')), 'A10 D1 C1 C2'],
    ['next before last', (p) => (p.play('A', 10), p.last('D'), p.next('C')), 'A10 C1 C2 D1'],
    ['a song on another album’s page', (p) => (A(p), p.play('B', 2)), 'B2 B3 -'],
    [
      'a playlist, an album waits',
      (p) => (p.play(playlist(200), 199), p.next('B')),
      'P199 P200 B1',
    ],
    ['a playlist, Play last', (p) => (p.play(playlist(10), 9), p.last('s')), 'P9 P10 s'],
    ['Play next episode during book', (p) => (p.play('K', 3), p.next('e7')), 'K3 e7 K4'],
    ['Play next book during book', (p) => (p.play('K', 4), p.next('M')), 'K4 K5 M1 M2 M3'],
    ['song 7 from the page', (p) => (A(p), p.next('s'), p.play('A', 7)), 'A7 s A8'],
    ['song 7 in the queue', (p) => (A(p), p.next('s'), p.jump('A7')), 'A7 A8'],
    ['removed from the queue', (p) => (A(p), p.remove('A4')), 'A3 A5'],
  ])('[M2.layers/a] Auralis style: %s', (_, make, want) => {
    const p = player('auralis');
    make(p);
    const line = want.split(' ').map((entry) => (entry === '-' ? null : entry));
    expect([p.playing(), ...p.steps(line.length - 1)]).toEqual(line);
  });

  it('[M2.layers/b] what you added survives Play on another album, song or book', () => {
    const p = player('auralis');
    p.play('A', 3);
    p.next('x');
    p.next('B');
    p.last('y');
    for (const [thing, rest] of [
      ['C', 'C2'],
      ['s', 'C2'],
      ['D', ''],
    ] as const) {
      p.play(thing);
      expect(p.lists(), thing).toEqual(['x', rest, 'B1 B2 B3 y']);
    }
    p.play('K');
    expect(p.lists()).toEqual(['', 'K2 K3 K4 K5', '']);
    p.change((s, d) => switchTo(s, 'music', d));
    expect([p.playing(), ...p.steps(6)]).toEqual(['D1', 'x', 'B1', 'B2', 'B3', 'y', null]);
  });

  it('[M2.layers/a] a lined-up album reached is what the queue plays from, so nothing added lands inside it', () => {
    const p = player('auralis');
    p.play('D');
    p.next('B');
    p.last('C');
    expect(p.steps(1)).toEqual(['B1']);
    expect(p.queue.context?.from).toEqual({ kind: 'album', ref: ref('B') });
    expect(p.queue.context?.group).toBe(p.queue.current?.group);
    // It plays now: nothing marks it as put next any more.
    expect(p.queue.context?.items.map(({ asked }) => asked)).toEqual([undefined, undefined]);

    p.next('A');
    p.next('s');

    expect(p.lists()).toEqual(['s', 'B2 B3', 'A1 A2 A3 A4 A5 A6 A7 A8 A9 A10 C1 C2']);
  });

  it('[M2.layers/a] a lined-up song reached leaves what the queue plays from', () => {
    const p = player('auralis');
    p.play('D');
    p.last('s');
    p.last('C');
    p.steps(1);
    expect(p.queue.context?.from).toEqual({ kind: 'album', ref: ref('D') });
    expect(p.lists()).toEqual(['', '', 'C1 C2']);
  });

  it('[M2.layers/a] the same album lined up twice is two things', () => {
    const p = player('auralis');
    p.play('D');
    p.last('C');
    p.last('C');
    expect(p.steps(1)).toEqual(['C1']);
    expect(p.lists()).toEqual(['', 'C2', 'C1 C2']);
  });

  it.each(['auralis', 'spotify', 'youtube'] as const)(
    '[M2.layers/a] song 7 on its album’s page plays on from there in %s style, those before neither played nor skipped',
    (style) => {
      const p = player(style);
      p.play('s');
      p.play('A', 7);
      expect([p.playing(), ...p.steps(4)]).toEqual(['A7', 'A8', 'A9', 'A10', null]);
      expect(p.history()).toEqual(['s', 'A7', 'A8', 'A9', 'A10']);
    },
  );

  it('several loose songs played at once have nothing to play from, and play before what you added', () => {
    const p = player('auralis');
    p.play('A', 9);
    p.next('x');
    p.play({ kind: 'track', entries: ['s', 't'].map((id) => ({ ref: ref(id) })), from: null });
    expect(p.lists()).toEqual(['t x', 'A10', '']);
  });

  it('a jump into a lined-up album plays from it, in the queue that plays or the paused one', () => {
    const lined = () => {
      const p = player('auralis');
      p.play('A', 9);
      p.next('x');
      p.next('B');
      p.last('y');
      return p;
    };
    const p = lined();
    p.jump('B2');
    expect([p.playing(), ...p.lists()]).toEqual(['B2', '', 'B3', 'y']);
    expect(p.history()).toEqual(['A9', 'x skipped', 'A10 skipped', 'B1 skipped']);

    const paused = lined();
    paused.play('e1');
    paused.jump('B2');
    expect([paused.playing(), ...paused.lists()]).toEqual(['B2', '', 'B3', 'y']);
    expect(paused.queue.context?.from).toEqual({ kind: 'album', ref: ref('B') });
  });

  it('Back walks out of a lined-up album and Forward comes back to it', () => {
    const p = player('auralis');
    p.play('A', 10);
    p.next('B');
    p.last('y');
    p.steps(2);
    expect(p.steps(2, 'back')).toEqual(['B1', 'A10']);
    // Put next in a walk: after the ones put next before it, ahead of what Back stepped over.
    p.next('s');
    p.next('t');
    p.next('C');
    expect(p.lists()).toEqual(['s t B1 B2', 'B3', 'C1 C2 y']);
    expect(p.steps(9)).toEqual(['s', 't', 'B1', 'B2', 'B3', 'C1', 'C2', 'y', null]);
    expect(p.history()).toEqual(['A10', 'B1', 's', 't', 'B2', 'B3', 'C1', 'C2', 'y']);
  });

  it('a song put next that has begun lines nothing up behind it', () => {
    const p = player('auralis');
    p.play('A', 9);
    p.next('s');
    p.steps(1);
    p.steps(1, 'back');
    p.next('t');
    expect(p.steps(3)).toEqual(['t', 's', 'A10']);
  });

  it('remove and Clear reach what is lined up', () => {
    const p = before('auralis');
    p.next('B');
    p.remove('B2', 'x');
    expect(p.lists()).toEqual(['', 'A10', 'B1 B3 y']);
    p.change((s, d) => clear(s, 'music', d));
    expect([p.playing(), ...p.lists()]).toEqual(['A9', '', '', '']);
    expect(p.queue.context).toBeNull();
  });

  it('a chapter moved within a lined-up book keeps its order once the book is reached', () => {
    const p = player('auralis');
    p.play('e1');
    p.last('M');
    p.last('e2');
    p.change((s) => move(s, p.id('M3'), p.id('M2'))!);
    expect(p.steps(4)).toEqual(['M1', 'M3', 'M2', 'e2']);
  });

  it('repeat goes round all three lists, and off takes out what it put back', () => {
    const p = player('auralis');
    p.play('C');
    p.last('s');
    p.change((s, d) => setRepeat(s, 'queue', d));
    expect(p.steps(4)).toEqual(['C2', 's', 'C1', 'C2']);
    const q = player('auralis');
    q.play('C');
    q.last('s');
    q.change((s, d) => setRepeat(s, 'queue', d));
    q.steps(1);
    q.change((s, d) => setRepeat(s, 'off', d));
    expect(q.lists()).toEqual(['', '', 's']);
  });

  it('an album lined up while music is shuffled goes in shuffled, and off restores it', () => {
    const p = player('auralis');
    p.play('D');
    p.last('s');
    p.last('t');
    p.change((s, d) => shuffle(s, true, d));
    p.last('B');
    expect(p.lists()).toEqual(['', '', 's t B2 B3 B1']);
    p.change((s, d) => shuffle(s, false, d));
    expect(p.lists()).toEqual(['', '', 's t B1 B2 B3']);
  });

  it('song 7 of a shuffled album plays first, every other song shuffled after it', () => {
    const p = player('auralis');
    p.change((s, d) => shuffle(s, true, d));
    p.play('B', 2);
    expect(p.lists()).toEqual(['', 'B3 B1', '']);
  });

  it.each([
    ['youtube', ['x A10 B1 B2 B3 y', '', '']],
    ['spotify', ['x', 'A10 B1 B2 B3 y', '']],
  ] as const)(
    'a move from Auralis to %s style leaves nothing lined up, all in order',
    (style, lists) => {
      const p = before('auralis');
      p.next('B');
      p.change((s) => setQueueStyle(s, style));
      expect(p.lists()).toEqual(lists);
    },
  );

  it('a queue put aside for a digest comes back with all its lists, and follows a style change there', () => {
    const p = player('auralis');
    p.play('K', 3);
    p.next('e1');
    p.last('M');
    const lists = p.lists();
    p.change((s, d) =>
      enterDigest(s, 'digest', [{ ref: ref('e8') }, { ref: ref('e9') }], undefined, d)!,
    );
    expect(p.lists()).toEqual(['e9', '', '']);
    const aside = p.session;
    p.change((s, d) => resumeSaved(s, null, d));
    expect([p.playing(), ...p.lists()]).toEqual(['K3', ...lists]);
    expect(p.steps(4)).toEqual(['e1', 'K4', 'K5', 'M1']);

    p.change((_, d) => resumeSaved(setQueueStyle(aside, 'youtube'), null, d));
    expect(p.lists()).toEqual(['e1 K4 K5 M1 M2 M3', '', '']);
  });

  it('names a whole thing once on all its entries, how each was asked for, and a single thing not at all', () => {
    const p = before('auralis');
    p.next('B');
    const { current, user, context, line, groups } = p.queue;
    expect(current?.group).toBe(context?.group);
    expect(user.map(({ group, asked }) => [group, asked])).toEqual([[undefined, 'next']]);
    const b = groups.find(({ from }) => from.kind === 'album' && from.ref.id === 'B')!;
    expect(line.map(({ group, asked }) => [group, asked])).toEqual([
      ...[1, 2, 3].map(() => [b.id, 'next']),
      [undefined, 'last'],
    ]);
  });

  const STYLES = ['youtube', 'spotify', 'auralis'] as const;
  /** Song 9 of A plays; chapter 3 of K is paused a minute in, with e1 put next and e2 put last there. */
  const across = (style: SessionValue['queueStyle'], autoplay?: EngineDeps['autoplay']) => {
    const p = player(style, autoplay);
    p.play('K', 3);
    p.next('e1');
    p.last('e2');
    p.change((s) => {
      const spoken = { ...s.queues.spoken, position: { ms: 60_000, takenAt: 5 } };
      return { ...s, queues: { ...s.queues, spoken } };
    });
    p.play('A', 9);
    return p;
  };
  const paused = { position: { ms: 60_000, takenAt: 5 } };

  describe('[M2.layers/a] Play next on the other queue’s item', () => {
    it.each([
      ['youtube', ['e8', 'e7']],
      ['spotify', ['e8', 'e7']],
      ['auralis', ['e7', 'e8']],
    ] as const)(
      'plays it when the current one ends, the paused item right behind, in %s style',
      (style, first) => {
        const p = across(style);
        p.next('e7');
        p.next('e8');
        expect(p.playing()).toBe('A9');
        expect(p.steps(3)).toEqual([...first, 'K3']);
        expect(p.queue).toMatchObject(paused);
        // The controls stay there, and music waits as it was.
        const rest = style === 'spotify' ? ['e1', 'e2', 'K4', 'K5'] : ['e1', 'K4', 'K5', 'e2'];
        expect(p.steps(5)).toEqual([...rest, null]);
        expect(p.lists('music').join('')).toBe('A10');
      },
    );

    it.each(STYLES)('takes a whole book there too, in %s style', (style) => {
      const p = across(style);
      p.next('M');
      expect(p.steps(5)).toEqual(['M1', 'M2', 'M3', 'K3', 'e1']);
    });

    it('Auralis style: a book reached is played from, and the paused one gets its layers back', () => {
      const p = across('auralis');
      p.next('M');
      p.steps(1);
      expect(p.lists()).toEqual(['', 'M2 M3', 'K3 e1 K4 K5 e2']);
      expect(p.queue.context?.from).toEqual({ kind: 'book', ref: ref('M') });
      p.next('e7');
      p.next('e8');
      expect(p.steps(5)).toEqual(['e7', 'e8', 'M2', 'M3', 'K3']);
      expect(p.lists()).toEqual(['e1', 'K4 K5', 'e2']);
      expect(p.queue.context?.from).toEqual({ kind: 'book', ref: ref('K') });
    });

    it('Auralis style: one jumped to in the middle is played from as well', () => {
      const p = across('auralis');
      p.next('M');
      p.jump('M2');
      expect(p.lists()).toEqual(['', 'M3', 'K3 e1 K4 K5 e2']);
    });

    it('Auralis style: once it plays, a later Play next follows it, ahead of the paused item', () => {
      const p = across('auralis');
      p.next('e7');
      p.steps(1);
      p.next('e8');
      p.next('e9');
      expect(p.lists()).toEqual(['e8 e9 K3 e1', 'K4 K5', 'e2']);
    });

    it('Auralis style: Play on another book replaces the paused one, its paused chapter too', () => {
      const p = across('auralis');
      p.next('e7');
      p.steps(1);
      p.play('M');
      expect([p.playing(), ...p.lists()]).toEqual(['M1', 'e1', 'M2 M3', 'e2']);
    });

    it('Auralis style: keeps the order added while Back is walked too', () => {
      const p = across('auralis');
      p.steps(1);
      p.steps(1, 'back');
      p.next('e7');
      p.next('e8');
      expect(p.steps(3)).toEqual(['e7', 'e8', 'A10']);
    });

    it.each(STYLES)('taken out again, nothing switches, in %s style', (style) => {
      const p = across(style);
      p.next('e7');
      p.next('e8');
      p.remove('e7');
      expect(p.session.switchAfterCurrent).toBe('spoken');
      p.remove('e8');
      expect(p.steps(2)).toEqual(['A10', null]);
      p.change((s, d) => switchTo(s, 'spoken', d));
      expect(p.playing()).toBe('K3');
      expect(p.queue).toMatchObject(paused);
    });
  });

  describe('[M2.layers/a] Play last on the other queue’s item', () => {
    it.each(STYLES)(
      'plays once this queue has only autoplay left, the paused item right behind, in %s style',
      (style) => {
        const p = across(style, (queue) => ({ ref: ref(queue === 'music' ? 'mix' : 'e9') }));
        const rest = queued(p.session.queues.spoken).map(name);
        p.last('e7');
        p.last('M');
        p.last('s');
        expect(p.steps(2)).toEqual(style === 'spotify' ? ['s', 'A10'] : ['A10', 's']);
        expect(p.steps(5)).toEqual(['e7', 'M1', 'M2', 'M3', 'K3']);
        expect(p.queue).toMatchObject(paused);
        expect(p.steps(5)).toEqual([...rest, 'e9']);
        expect(p.session.queues.music.current).toBeNull();
      },
    );

    it.each(STYLES)('is placed at that queue’s end, and waits there, in %s style', (style) => {
      const p = across(style);
      const [user, context, line] = p.lists('spoken');
      p.last('e7');
      p.last('M');
      const added = ' e7 M1 M2 M3';
      expect(p.lists('spoken')).toEqual(
        style === 'auralis' ? [user, context, line + added] : [user + added, context, line],
      );
      expect(p.session.queues.spoken.current).not.toBeNull();
      expect(p.session.switchAfterCurrent).toBeNull();
    });

    it.each(STYLES)('works the other way round, an album after a book, in %s style', (style) => {
      const p = player(style);
      p.play('A', 9);
      p.play('K', 5);
      p.last('s');
      p.last('C');
      expect(p.steps(6)).toEqual(['s', 'C1', 'C2', 'A9', 'A10', null]);
    });

    it.each(STYLES)(
      'plays in its place once the person brings that queue back earlier, in %s style',
      (style) => {
        const ways: ((p: Player) => unknown)[] = [
          (p) => p.change((s, d) => switchTo(s, 'spoken', d)),
          (p) => p.jump('e1'),
          (p) => (p.next('e8'), p.steps(1)),
          (p) => p.play('e8'),
        ];
        for (const bring of ways) {
          const p = across(style);
          p.last('e7');
          bring(p);
          expect(p.session.active).toBe('spoken');
          const order = queued(p.queue).map(name);
          expect(order.indexOf('e7')).toBe(order.indexOf('e2') + 1);
          // Nothing is called over any more.
          p.change((s, d) => switchTo(s, 'music', d));
          expect(p.steps(2)[1]).toBeNull();
        }
      },
    );

    it('both queues with something called over: each comes once, then its queue goes on', () => {
      const p = player('auralis');
      p.play('K', 5);
      p.play('A', 10);
      p.last('e7');
      p.last('e8');
      expect(p.steps(1)).toEqual(['e7']);
      p.last('s');
      expect(p.upcoming()).toEqual(['e8', 'K5', '> s']);
      expect(p.steps(4)).toEqual(['e8', 'K5', 's', null]);
      expect(p.session.active).toBe('music');
    });

    it('waits while the queue repeats, and comes once it no longer does', () => {
      const p = player('auralis');
      p.play('C');
      p.last('e7');
      p.change((s, d) => setRepeat(s, 'queue', d));
      expect(p.upcoming()).toEqual(['C2', 'C1']);
      expect(p.steps(4)).toEqual(['C2', 'C1', 'C2', 'C1']);
      p.change((s, d) => setRepeat(s, 'off', d));
      expect(p.steps(1)).toEqual(['e7']);
    });

    it('a queue called over goes round if it repeats', () => {
      const p = player('auralis');
      p.play('C');
      p.change((s, d) => setRepeat(s, 'queue', d));
      p.play('e7');
      p.last('s');
      expect(p.steps(5)).toEqual(['s', 'C1', 'C2', 's', 'C1']);
    });

    it('with nothing playing, plays at once, as Play next does, even with an item paused in the other', () => {
      for (const button of ['next', 'last'] as const) {
        const p = across('auralis');
        p.steps(2);
        expect(p.playing()).toBeNull();
        p[button]('e7');
        expect([p.playing(), ...p.steps(1)], button).toEqual(['e7', 'e1']);
      }
    });

    it('comes after a digest runs out, and into a paused one, its episode right behind', () => {
      const digest = [{ ref: ref('e8') }, { ref: ref('e9') }];
      const p = across('auralis');
      p.change((s, d) => enterDigest(s, 'digest', digest, undefined, d)!);
      p.last('s');
      expect(p.steps(3)).toEqual(['e9', 's', 'A9']);

      const q = player('auralis');
      q.change((s, d) => enterDigest(s, 'digest', digest, undefined, d)!);
      q.play('D');
      q.last('e7');
      expect(q.steps(4)).toEqual(['e7', 'e8', 'e9', null]);
      expect(q.session.spokenDigest).toBe('digest');
    });

    it('plays in its place in a queue put aside for a digest that comes back', () => {
      const p = across('auralis');
      p.last('e7');
      p.change((s, d) => enterDigest(s, 'digest', [{ ref: ref('e8') }], undefined, d)!);
      p.change((s, d) => resumeSaved(s, null, d));
      expect(p.queue.line.map(({ called }) => called)).toEqual([undefined, undefined]);
      expect(p.steps(6)).toEqual(['e1', 'K4', 'K5', 'e2', 'e7', null]);
    });

    it('is still called over after a Back into that queue and Forward again', () => {
      const p = player('auralis');
      p.play('e1');
      p.steps(1);
      p.play('A', 9);
      p.last('e7');
      expect(p.steps(1, 'back')).toEqual(['e1']);
      expect(p.steps(4)).toEqual(['A9', 'A10', 'e7', null]);
    });

    it('stays first in line when music’s shuffle goes off', () => {
      const p = player('youtube');
      p.play('A', 7);
      p.change((s, d) => shuffle(s, true, d));
      p.play('e1');
      for (const thing of ['s', 't', 'u']) p.last(thing);
      p.last('C');
      p.steps(1);
      p.change((s, d) => shuffle(s, false, d));
      expect([p.playing(), ...p.steps(2)]).toEqual(['s', 't', 'u']);
      expect(p.steps(7).slice(2)).toEqual(['A7', 'A8', 'A9', 'A10', null]);
    });
  });

  it.each(STYLES)(
    '[M2.layers/a] what plays next shows the way over truly, the same on two reads, in %s style',
    (style) => {
      for (const add of [
        (p: Player) => (p.last('e7'), p.last('M')),
        (p: Player) => (p.next('e7'), p.next('M'), p.last('e8')),
      ]) {
        const p = across(style);
        add(p);
        const before = structuredClone(p.session);
        const shown = p.upcoming();
        expect(p.upcoming()).toEqual(shown);
        expect(p.session).toEqual(before);
        expect(shown.filter((entry) => entry.startsWith('> '))).toHaveLength(1);
        expect(p.steps(shown.length + 1)).toEqual([
          ...shown.map((entry) => entry.replace('> ', '')),
          null,
        ]);
      }
    },
  );

  describe('[M2.layers/a] a jump into the other queue', () => {
    it('to an entry put last there switches at once, this queue as it was, the paused item behind it', () => {
      const p = across('auralis');
      p.last('e7');
      p.last('e8');
      p.last('e9');
      p.jump('e8');
      expect([p.playing(), ...p.lists()]).toEqual(['e8', 'e9 K3 e1', 'K4 K5', 'e2']);
      expect(p.history()).toEqual(['e7 skipped']);
      expect(name(p.session.queues.music.current)).toBe('A9');
      expect(p.lists('music')).toEqual(['', 'A10', '']);
    });

    it('to the middle of a book put last there plays from that book, the paused one lined up behind it', () => {
      const p = across('auralis');
      p.last('M');
      p.jump('M2');
      expect([p.playing(), ...p.lists()]).toEqual(['M2', '', 'M3', 'K3 e1 K4 K5 e2']);
    });

    it('to another entry leaves this queue as it was too', () => {
      const p = across('auralis');
      p.last('e7');
      p.jump('K4');
      expect([p.playing(), ...p.lists()]).toEqual(['K4', '', 'K5', 'e2 e7']);
      expect(p.lists('music')).toEqual(['', 'A10', '']);
    });

    it('to a pick of its autoplay skips all before it', () => {
      const pick = { itemId: 'pick', ref: ref('e9') };
      const p = across('auralis', (queue) => (queue === 'spoken' ? pick : null));
      p.last('e7');
      p.change((s, d) => jump(s, 'pick', d)!);
      expect(p.playing()).toBe('e9');
    });
  });

  describe('[M2.layers/b] a change of style', () => {
    /** Both queues busy in the ways a style fills them, and one put aside. */
    const busy = (style: SessionValue['queueStyle']) => {
      const p = player(style);
      p.play('M', 2);
      p.next('e3');
      p.last('K');
      p.change((s, d) =>
        enterDigest(s, 'digest', [{ ref: ref('e8') }, { ref: ref('e9') }], undefined, d)!,
      );
      p.next('e4');
      p.play('A', 8);
      p.next('x');
      p.play('B');
      p.next('C');
      p.next('t');
      p.last('y');
      p.last('D');
      p.last('e7');
      return p;
    };

    it.each(STYLES.flatMap((from) => STYLES.map((to) => [from, to] as const)))(
      'from %s to %s keeps the order in both queues and one put aside, and what plays',
      (from, to) => {
        for (const over of [false, true]) {
          const p = busy(from);
          if (over) p.next('K');
          const was = p.session;
          const all = (s: SessionValue) =>
            [s.queues.music, s.queues.spoken, ...s.saved.map((q) => q.queue)].map((queue) => [
              queue.current,
              queue.position,
              ...queued(queue).map(({ itemId }) => itemId),
            ]);
          const shown = p.upcoming();

          p.change((s) => setQueueStyle(s, to));

          expect(p.session.queueStyle).toBe(to);
          expect(all(p.session)).toEqual(all(was));
          expect({ ...p.session, queueStyle: from, queues: null, saved: null }).toEqual({
            ...was,
            queues: null,
            saved: null,
          });
          expect(p.upcoming()).toEqual(shown);
          if (from === to) expect(p.session).toEqual(was);
        }
      },
    );

    it('to Auralis style cuts the queue in three around what it plays from', () => {
      const p = player('youtube');
      p.play('A', 8);
      p.play('B');
      p.next('x');
      p.last('C');
      p.change((s) => setQueueStyle(s, 'auralis'));
      expect(p.lists()).toEqual(['x', 'B2 B3', 'A9 A10 C1 C2']);
      expect(p.queue.context?.group).toBe(p.queue.current?.group);
      p.play('D');
      expect(p.lists()).toEqual(['x', '', 'A9 A10 C1 C2']);

      const q = player('spotify');
      q.play('A', 8);
      q.play('B');
      q.next('x');
      q.last('y');
      q.change((s) => setQueueStyle(s, 'auralis'));
      expect(q.lists()).toEqual(['x y', 'B2 B3', 'A9 A10']);
    });

    it('to Auralis style plays from the album a YouTube Music style queue went on to', () => {
      const p = player('youtube');
      p.play('D');
      p.last('B');
      p.last('y');
      p.steps(1);
      p.change((s) => setQueueStyle(s, 'auralis'));
      expect(p.lists()).toEqual(['', 'B2 B3', 'y']);
      expect(p.queue.context?.from).toEqual({ kind: 'album', ref: ref('B') });
    });

    it('to Auralis style with nothing to play from leaves all of it right after this', () => {
      const p = player('youtube');
      p.play('s');
      p.last('x');
      p.last('y');
      p.change((s) => setQueueStyle(s, 'auralis'));
      expect(p.lists()).toEqual(['x y', '', '']);
    });

    it('to Auralis style, a later Play next is right after what plays, not behind an older one deep in the list', () => {
      const p = player('youtube');
      p.play('A', 9);
      p.next('w');
      p.play('B');
      p.next('x');
      p.change((s) => setQueueStyle(s, 'auralis'));
      expect(p.lists()).toEqual(['x', 'B2 B3', 'w A10']);
      p.next('z');
      p.next('C');
      expect(p.lists()).toEqual(['x z', 'B2 B3', 'w C1 C2 A10']);

      const q = player('youtube');
      q.play('t');
      q.next('w');
      q.play({ kind: 'track', entries: ['s', 'v'].map((id) => ({ ref: ref(id) })), from: null });
      q.change((s) => setQueueStyle(s, 'auralis'));
      q.next('z');
      expect(q.lists()).toEqual(['z v w', '', '']);
    });

    it('in the middle of a walk leaves the walk in front', () => {
      const p = player('youtube');
      p.play('A', 7);
      p.steps(2);
      p.steps(2, 'back');
      p.change((s) => setQueueStyle(s, 'auralis'));
      expect(p.lists()).toEqual(['A8 A9', 'A10', '']);
      expect(p.steps(4)).toEqual(['A8', 'A9', 'A10', null]);
    });

    it('of a shuffled queue keeps its order, and off puts each list back in its own', () => {
      const p = player('spotify');
      p.play('A', 7);
      p.change((s, d) => shuffle(s, true, d));
      p.play('B', 1);
      p.last('x');
      const was = queued(p.queue).map(name);
      p.change((s) => setQueueStyle(setQueueStyle(s, 'youtube'), 'auralis'));
      expect(queued(p.queue).map(name)).toEqual(was);
      p.change((s, d) => shuffle(s, false, d));
      expect(p.lists()).toEqual(['x', 'B2 B3', 'A8 A9 A10']);
    });
  });
});
