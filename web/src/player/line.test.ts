import { type SessionView } from '@auralis/schema';
import { describe, expect, it } from 'vitest';
import { queueOf, sessionOf, song } from './fakes';
import {
  cleared,
  currentOf,
  droppedBefore,
  moved,
  movedBack,
  movedTo,
  removed,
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
    const round = playing({ repeat: 'queue', upcoming: [b, c, d, a] });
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
});
