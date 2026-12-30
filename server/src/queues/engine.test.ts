import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { MediaRef, QueueItem, QueueType } from '@auralis/schema';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { itemSummarySchema, playSessionSchema } from '../adapters/audiobookshelf/schemas.js';
import { recordingSchema } from '../../record/http/recording.js';
import { indexQueryResultSchema } from '../adapters/jellyfin/schemas.js';
import { type SessionValue } from '../store/listeningSessions.js';
import { add, type AddDeps, setQueueStyle, step, switchTo, type EngineDeps } from './engine.js';
import { empty, player, ref } from './fixtures/player.js';
import { queued, type Expansion } from '../store/queueEntries.js';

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
if (show2.mediaType !== 'podcast') throw new Error('index-show-2 is a podcast');
const podcast: MediaRef = { source: 'abs', id: show2.id };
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
    { kind: 'episode', entries: [{ ref }], from: { kind: 'podcast', ref: podcast } },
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

function deps(autoplay: EngineDeps['autoplay'] = () => null): AddDeps {
  let id = 0;
  let clock = 1000;
  return {
    expand: (ref) => index.get(key(ref)) ?? null,
    autoplay,
    newId: () => `00000000-0000-4000-8000-${String(++id).padStart(12, '0')}`,
    now: () => (clock += 1000),
    random: () => 0,
    shuffled: () => false,
  };
}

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

describe('the music and spoken queues', () => {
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
});

describe('Play next and Add to queue', () => {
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
});

describe('Back and Forward', () => {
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
});

describe('where an add lands', () => {
  it('what you added survives Play on another album, song or book', () => {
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

  it('a lined-up album reached is what the queue plays from, so nothing added lands inside it', () => {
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

  describe('a change of style', () => {
    it('to Auralis style cuts the queue in three around what it plays from', () => {
      const p = player('youtube');
      p.play('A', 8);
      p.play('B');
      p.next('x');
      p.last('C');
      p.change((s) => setQueueStyle(s, 'auralis'));
      expect(p.lists()).toEqual(['x', 'B2 B3', 'C1 C2']);
      expect(p.queue.context?.group).toBe(p.queue.current?.group);
      p.play('D');
      expect(p.lists()).toEqual(['x', '', 'C1 C2']);

      const q = player('spotify');
      q.play('A', 8);
      q.play('B');
      q.next('x');
      q.last('y');
      q.change((s) => setQueueStyle(s, 'auralis'));
      expect(q.lists()).toEqual(['x y', 'B2 B3', 'A9 A10']);
    });
  });
});
