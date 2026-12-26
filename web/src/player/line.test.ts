import { type QueueView, type SessionView } from '@auralis/schema';
import { describe, expect, it } from 'vitest';
import { queueOf, sessionOf, song } from './fakes';
import {
  addedNext,
  cleared,
  currentOf,
  droppedBefore,
  moved,
  movedBack,
  movedTo,
  removed,
  renamed,
  repeated,
  restOf,
  shuffled,
} from './line';

const [a, b, c, d] = [song('a'), song('b'), song('c'), song('d')];
const pick = { ...song('p'), autoplay: true };

const ids = (items: { itemId: string }[]) => items.map((item) => item.itemId);
const next = (s: SessionView) => ids(s.upcoming);
const queued = (s: SessionView) => ids(restOf(s.queues.music));

/** Music playing a, then b, c and d queued, then a pick. */
const playing = (over: Partial<SessionView> = {}) =>
  sessionOf({ music: queueOf('music', a, [b, c, d]), upcoming: [b, c, d, pick], ...over });

/** The same, its music queue `music`. */
const playingFrom = (music: QueueView) => sessionOf({ music, upcoming: [b, c, d, pick] });

describe('[M1.queue/e] the session the player holds', () => {
  it('moves on to the next entry, what it left played', () => {
    const s = movedTo(playing(), 0, 5);
    expect(currentOf(s)?.itemId).toBe(b.itemId);
    expect(queued(s)).toEqual(ids([c, d]));
    expect(next(s)).toEqual(ids([c, d, pick]));
    expect(s.queues.music.played).toMatchObject([{ title: 'a', queue: 'music', playedAt: 5 }]);
    expect(s.queues.music.played[0]).not.toHaveProperty('skipped');
  });

  it('jumps past entries, each listed as skipped, numbered after what played', () => {
    const s = movedTo(movedTo(playing(), 0, 5), 1, 6);
    expect(currentOf(s)?.itemId).toBe(d.itemId);
    expect(s.queues.music.played.map((p) => [p.title, p.seq, p.skipped === true])).toEqual([
      ['a', 0, false],
      ['b', 1, false],
      ['c', 2, true],
    ]);
  });

  it('plays an autoplay pick as the current item of its queue', () => {
    const s = movedTo(playing(), 3, 5);
    expect(currentOf(s)?.itemId).toBe(pick.itemId);
    expect(queued(s)).toEqual([]);
    expect(next(s)).toEqual([]);
  });

  it('goes round while the queue repeats: what it left plays again at the end', () => {
    const round = repeated(playing(), 'queue', a);
    const s = movedTo(round, 1, 5);
    expect(currentOf(s)?.itemId).toBe(c.itemId);
    expect(next(s)).toEqual(ids([d, a, b, c]));
    expect(queued(s)).toEqual(ids([d, a, b]));
  });

  it('moves over to the other queue when what plays next is there', () => {
    const chapter = { ...song('x'), queue: 'spoken' as const };
    const s = movedTo(
      sessionOf({
        switchAfterCurrent: 'spoken',
        music: queueOf('music', a, [b]),
        spoken: queueOf('spoken', chapter, []),
        upcoming: [chapter],
      }),
      0,
      5,
    );
    expect(s.active).toBe('spoken');
    expect(s.switchAfterCurrent).toBeNull();
    expect(currentOf(s)?.itemId).toBe(chapter.itemId);
    expect(s.queues.music.current).toBeNull();
    expect(queued(s)).toEqual([b.itemId]);
  });

  it('goes back to what played before, what it leaves next', () => {
    const s = movedBack(movedTo(playing(), 0, 5), a, b);
    expect(currentOf(s)?.itemId).toBe(a.itemId);
    expect(next(s)).toEqual(ids([b, c, d, pick]));
    expect(queued(s)).toEqual(ids([b, c, d]));
  });

  it('takes entries out of the queue and out of what plays next', () => {
    const s = removed(playing(), [c.itemId, a.itemId]);
    expect(queued(s)).toEqual(ids([b, d]));
    expect(next(s)).toEqual(ids([b, d, pick]));
    expect(currentOf(s)?.itemId).toBe(a.itemId);
  });

  it('clears everything after the current item, autoplay’s picks then next', () => {
    const s = cleared(playing(), 'music');
    expect(queued(s)).toEqual([]);
    expect(next(s)).toEqual([pick.itemId]);
    expect(currentOf(s)?.itemId).toBe(a.itemId);
  });

  it('puts an entry before another, or last', () => {
    expect(next(moved(playing(), d.itemId, b.itemId)!)).toEqual(ids([d, b, c, pick]));
    expect(next(moved(playing(), b.itemId, null)!)).toEqual(ids([c, d, b, pick]));
  });

  it('refuses a move before itself, or before what is not in its queue', () => {
    expect(moved(playing(), b.itemId, b.itemId)).toBeNull();
    expect(moved(playing(), b.itemId, song('x').itemId)).toBeNull();
    expect(moved(playing(), a.itemId, b.itemId)).toBeNull();
  });

  it('shuffles into the order given, the picks still after', () => {
    const s = shuffled(playing(), true, ids([d, b, c]));
    expect(s.shuffle).toBe(true);
    expect(next(s)).toEqual(ids([d, b, c, pick]));
  });

  it('lists as next only as far as the entries are known to play', () => {
    const s = moved(playing({ upcoming: [b, c] }), d.itemId, c.itemId)!;
    expect(queued(s)).toEqual(ids([b, d, c]));
    expect(next(s)).toEqual([b.itemId]);
  });

  it('repeats the queue as one round ending in what plays, with no picks, and back', () => {
    const s = repeated(playing(), 'queue', a);
    expect(next(s)).toEqual(ids([b, c, d, a]));
    expect(next(repeated(s, 'one', a))).toEqual(ids([b, c, d]));
  });

  it('says where a row dropped on another goes, and nowhere for one of another queue', () => {
    const s = playing();
    expect(droppedBefore(s, d.itemId, b.itemId)).toBe(b.itemId);
    expect(droppedBefore(s, b.itemId, c.itemId)).toBe(d.itemId);
    expect(droppedBefore(s, b.itemId, d.itemId)).toBeNull();
    expect(droppedBefore(s, b.itemId, a.itemId)).toBeUndefined();
  });

  /** Each entry's title and round, as `upcoming` or the queue holds them. */
  const rounds = (items: { title: string; again?: number | undefined }[]) =>
    items.map(({ title, again = 0 }) => `${title}${again === 0 ? '' : again}`);
  const inQueue = (s: SessionView) => rounds(restOf(s.queues.music));
  const twice = (s: SessionView) => movedTo(movedTo(s, 0, 5), 0, 6);

  it('counts each round an entry comes back, in the queue and in what plays next', () => {
    const s = twice(repeated(playing(), 'queue', a));
    expect(rounds(s.upcoming)).toEqual(['d', 'a1', 'b1', 'c1']);
    expect(inQueue(s)).toEqual(['d', 'a1', 'b1']);
    const later = twice(s);
    expect(currentOf(later)).toMatchObject({ title: 'a', again: 1 });
    expect(rounds(later.upcoming)).toEqual(['b1', 'c1', 'd1', 'a2']);
    expect(later.queues.music.played.map((p) => p.title)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('plays a lone song round after round, each a play of it', () => {
    const lone = sessionOf({ music: queueOf('music', a, []) });
    const s = twice(repeated(lone, 'queue', a));
    expect(currentOf(s)).toMatchObject({ itemId: a.itemId, again: 2 });
    expect(rounds(s.upcoming)).toEqual(['a3']);
    expect(inQueue(s)).toEqual([]);
    expect(s.queues.music.played).toHaveLength(2);
  });

  it('lets what waits only by repeat go once it is off, what plays staying on its own account', () => {
    const s = twice(twice(repeated(playing(), 'queue', a)));
    const off = repeated(movedTo(s, 0, 9), 'off', null);
    expect(inQueue(off)).toEqual([]);
    expect(off.upcoming).toEqual([]);
    expect(currentOf(off)).toMatchObject({ title: 'b' });
    expect(currentOf(off)).not.toHaveProperty('again');
    expect(inQueue(repeated(twice(repeated(playing(), 'queue', a)), 'off', null))).toEqual(['d']);
  });

  it('goes back in a round without putting the song played once more back twice', () => {
    const s = movedBack(
      movedTo(repeated(playing(), 'queue', a), 0, 5),
      { ...a, itemId: pick.itemId },
      { ...b, again: 1 },
    );
    expect(rounds(s.upcoming)).toEqual(['b', 'c', 'd', 'a1']);
    expect(inQueue(s)).toEqual(['b', 'c', 'd', 'a1']);
    expect(inQueue(movedTo(s, 0, 6))).toEqual(['c', 'd', 'a1']);
  });

  it('puts an entry right after what plays, moving over to its queue when that is the other', () => {
    const x = { ...song('x'), tracks: null };
    const s = addedNext(playing(), x);
    expect(queued(s)).toEqual(ids([x, b, c, d]));
    expect(next(s)).toEqual(ids([x, b, c, d, pick]));
    const spoken = { ...x, queue: 'spoken' as const };
    const over = addedNext(
      sessionOf({
        music: queueOf('music', a, [b, c]),
        spoken: queueOf('spoken', d),
        upcoming: [b, c, d, pick],
      }),
      spoken,
    );
    expect(over.switchAfterCurrent).toBe('spoken');
    expect(over.queues.spoken.current).toBeNull();
    expect(ids(over.queues.spoken.user)).toEqual(ids([x, d]));
    expect(next(over)).toEqual(ids([x, d, pick]));
  });

  it('takes the ids the server gave its entries', () => {
    const s = renamed(
      playing(),
      new Map([
        [b.itemId, 'new-b'],
        [a.itemId, 'new-a'],
      ]),
    );
    expect(currentOf(s)?.itemId).toBe('new-a');
    expect(queued(s)[0]).toBe('new-b');
    expect(next(s)[0]).toBe('new-b');
  });

  it('[M2.layers] holds what is lined up after the rest: moved to, taken out of and cleared as the rest', () => {
    const music = queueOf('music', a, [b]);
    const s = playingFrom({ ...music, line: queueOf('music', null, [c, d]).user });
    expect(queued(s)).toEqual(ids([b, c, d]));
    const last = moved(s, b.itemId, null)!;
    expect(ids(last.queues.music.line)).toEqual(ids([c, d, b]));
    expect(ids(moved(s, b.itemId, d.itemId)!.queues.music.line)).toEqual(ids([c, b, d]));
    expect(queued(removed(s, [c.itemId]))).toEqual(ids([b, d]));
    expect(queued(cleared(s, 'music'))).toEqual([]);
  });

  it('[M2.layers] puts a row dropped on the last one shown of a longer queue before it, not last', () => {
    const more = { user: 5, context: 0, line: 0 };
    const s = playingFrom({ ...queueOf('music', a, [b, c, d]), more });
    expect(droppedBefore(s, b.itemId, d.itemId)).toBe(d.itemId);
    expect(droppedBefore(playing(), b.itemId, d.itemId)).toBeNull();
    // What comes round follows entries that are not shown, so it is not listed as next.
    expect(next(repeated(s, 'queue', a))).toEqual(ids([b, c, d, pick]));
  });
});
