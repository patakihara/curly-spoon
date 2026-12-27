import { randomUUID } from 'node:crypto';
import {
  type Command,
  entryIds,
  type MediaRef,
  type QueueItem,
  type QueueStyle,
  type QueueType,
} from '@auralis/schema';
import { describe, expect, it } from 'vitest';
import { emptyQueue, type SessionItem, type SessionValue } from '../store/listening.js';
import { ownPlays, storedAutoplay } from './autoplay.js';
import { applyCommand, type CommandDeps, type QueueCommand } from './commands.js';
import { type Expansion, queued, resumeSaved, setQueueStyle } from './engine.js';

/** Songs, an album of ten, episodes and a book, named by their ids: the engine reads no more of them. */
const song = (id: string): MediaRef => ({ source: 'jellyfin', id });
const spoken = (id: string): MediaRef => ({ source: 'abs', id });
const tracks = Array.from({ length: 5 }, (_, n) => `t${n + 1}`);
const book = spoken('book');

function expand(ref: MediaRef): Expansion | null {
  if (ref.id === 'missing') return null;
  if (ref.id === 'album') {
    return {
      kind: 'album',
      entries: tracks.map((t) => ({ ref: song(t) })),
      from: { kind: 'album', ref },
    };
  }
  if (/^book2?$/.test(ref.id)) {
    return {
      kind: 'book',
      entries: [0, 1, 2, 3].map((chapter) => ({ ref, chapter })),
      from: { kind: 'book', ref },
    };
  }
  if (ref.source === 'abs') return { kind: 'episode', entries: [{ ref }], from: null };
  return { kind: 'track', entries: [{ ref }], from: null };
}

const NOW = 1_000_000;
const MINUTE = 60_000;

function empty(change: Partial<SessionValue> = {}): SessionValue {
  return {
    active: 'music',
    switchAfterCurrent: null,
    queueStyle: 'youtube',
    autoplayOn: { music: true, spoken: true },
    queues: { music: emptyQueue(), spoken: emptyQueue() },
    history: [],
    shuffle: false,
    repeat: 'off',
    musicFrom: 0,
    autoplay: { music: null, spoken: null },
    radio: null,
    autoplayAt: null,
    spokenDigest: null,
    saved: [],
    ...change,
  };
}

type Told = Command extends infer C ? (C extends Command ? Omit<C, 'id' | 'at'> : never) : never;

/** One device's session, changed only by commands. */
function device(session = empty(), change: Partial<CommandDeps> = {}) {
  let clock = 1000;
  const deps: CommandDeps = {
    expand,
    autoplay: storedAutoplay,
    newId: randomUUID,
    // Shuffled so, a list goes on one place: its first entry last.
    random: () => 0,
    shuffled: () => false,
    now: () => NOW,
    resume: () => null,
    episodeOf: () => null,
    list: () => null,
    place: () => null,
    // Each chapter is a minute long.
    at: ({ id }, ms) => ({ index: /^book/.test(id) ? Math.floor(ms / MINUTE) : 0, ms }),
    ...change,
  };
  let s = session;
  const name = (item: QueueItem | null) =>
    item === null ? null : `${item.ref.id}${item.chapter === undefined ? '' : `:${item.chapter}`}`;
  const line = (queue: QueueType): SessionItem[] => queued(s.queues[queue]);
  const tell = (command: Told, at = (clock += 1000)) => {
    const made = { ...command, id: randomUUID(), at } as QueueCommand;
    const { session: after, ...result } = applyCommand(s, made, deps);
    s = after;
    return result;
  };
  return {
    tell,
    get session() {
      return s;
    },
    set session(value: SessionValue) {
      s = value;
    },
    add: (ids: string[], how: 'now' | 'next' | 'end' | 'default' = 'now', start?: number) =>
      tell({
        type: 'add',
        refs: ids.map((id) => ({
          ref: /^(book|e\d)$/.test(id) ? spoken(id) : song(id),
        })),
        how,
        ...(start === undefined ? {} : { start }),
      }),
    /** The id of the first entry `what` in line, in either queue. */
    id: (what: string) => {
      const found = [...line('music'), ...line('spoken')].find((item) => name(item) === what);
      if (found === undefined) throw new Error(`${what} is not in line`);
      return found.itemId;
    },
    jump(what: string) {
      return tell({ type: 'jump', itemId: this.id(what) });
    },
    playing: () => name(s.queues[s.active].current),
    line: (queue: QueueType = 'music') => line(queue).map(name),
    /** Every play, in history's order; one passed over in brackets. */
    history: () => s.history.map((h) => (h.skipped ? `(${h.ref.id})` : h.ref.id)),
    /** What plays after each of `times` Nexts, or Backs. */
    steps: (type: 'next' | 'back', times: number) =>
      Array.from({ length: times }, () => {
        tell({ type });
        return name(s.queues[s.active].current);
      }),
  };
}

const APPLIED = { outcome: 'applied' };
const GONE = { outcome: 'dropped', reason: 'gone' };

describe('[M1.queue/a] a jump', () => {
  it('[M1.queue/a] plays the entry, keeps what follows it, and lists what it passed over as skipped', () => {
    const d = device();
    d.add(['a', 'b', 'c', 'd', 'e']);

    expect(d.jump('d')).toEqual(APPLIED);

    expect(d.playing()).toBe('d');
    expect(d.line()).toEqual(['e']);
    expect(d.history()).toEqual(['a', '(b)', '(c)']);
  });

  it('[M1.queue/a] is passed by Back, which returns to what really played before it, and Forward comes back', () => {
    const d = device();
    d.add(['a', 'b', 'c', 'd', 'e']);
    d.tell({ type: 'next' });
    d.jump('d');

    expect(d.steps('back', 2)).toEqual(['b', 'a']);
    expect(d.steps('back', 1)).toEqual(['a']);
    expect(d.steps('next', 3)).toEqual(['b', 'd', 'e']);
    expect(d.history()).toEqual(['a', 'b', '(c)', 'd']);
  });

  it('[M1.queue/a] to what plays already changes nothing, and to an entry gone is dropped', () => {
    const d = device();
    d.add(['a', 'b']);
    const before = d.session;

    expect(d.tell({ type: 'jump', itemId: before.queues.music.current!.itemId })).toEqual(APPLIED);
    expect(d.session).toEqual(before);
    expect(d.tell({ type: 'jump', itemId: randomUUID() })).toEqual(GONE);
    expect(d.session).toEqual(before);
  });

  it('[M1.queue/a] in a walk passes its replays without recording them again', () => {
    const d = device();
    d.add(['a', 'b', 'c', 'd', 'e']);
    d.steps('next', 3);
    d.steps('back', 3);
    expect([d.playing(), ...d.line()]).toEqual(['a', 'b', 'c', 'd', 'e']);

    d.jump('d');

    expect(d.playing()).toBe('d');
    expect(d.history()).toEqual(['a', 'b', 'c']);
    expect(d.steps('back', 3)).toEqual(['c', 'b', 'a']);
  });

  it('[M1.queue/a] past a walk records the item Back first left as played, once', () => {
    const d = device();
    d.add(['a', 'b', 'c', 'd', 'e', 'f']);
    d.steps('next', 2);
    d.steps('back', 2);

    d.jump('e');

    expect(d.history()).toEqual(['a', 'b', 'c', '(d)']);
    expect(d.line()).toEqual(['f']);
    expect(d.steps('back', 4)).toEqual(['c', 'b', 'a', 'a']);
  });

  it('[M1.queue/a] past a song put next in a walk skips it', () => {
    const d = device();
    d.add(['a', 'b', 'c']);
    d.steps('next', 1);
    d.steps('back', 1);
    d.add(['x'], 'next');

    d.jump('b');

    expect(d.history()).toEqual(['a', '(x)']);
    expect(d.steps('next', 1)).toEqual(['c']);
  });

  it('[M1.queue/a] to the paused queue plays there, keeping the other queue’s place', () => {
    const d = device();
    d.add(['e1', 'e2', 'e3', 'e4', 'e5']);
    d.steps('next', 1);
    d.add(['a', 'b']);

    d.jump('e4');

    expect([d.session.active, d.playing()]).toEqual(['spoken', 'e4']);
    expect(d.line('spoken')).toEqual(['e5']);
    // The paused episode had begun; the song only pauses.
    expect(d.history()).toEqual(['e1', 'e2', '(e3)']);
    expect(d.session.queues.music.current?.ref.id).toBe('a');
    expect(d.steps('back', 1)).toEqual(['e1']);
  });

  it('[M1.queue/a] to the paused queue’s own current item resumes it where it was', () => {
    const d = device();
    d.add(['e1', 'e2']);
    d.session.queues.spoken.position = { ms: 61_000, takenAt: 5 };
    const paused = d.session.queues.spoken.current!.itemId;
    d.add(['a']);

    d.tell({ type: 'jump', itemId: paused });

    expect(d.playing()).toBe('e1');
    expect(d.session.queues.spoken.position).toEqual({ ms: 61_000, takenAt: 5 });
    expect(d.history()).toEqual([]);
  });

  it('[M1.queue/a] past an episode put next leaves it next', () => {
    const d = device();
    d.add(['a', 'b', 'c', 'd']);
    d.add(['e1'], 'next');

    d.jump('c');

    expect(d.history()).toEqual(['a', '(b)']);
    expect(d.playing()).toBe('c');
    expect(d.steps('next', 1)).toEqual(['e1']);
  });

  it('[M1.queue/a] to an episode put next plays it as a Next would', () => {
    const d = device();
    d.add(['a', 'b']);
    d.add(['e1', 'e2'], 'next');

    d.jump('e2');

    expect([d.session.active, d.playing()]).toEqual(['spoken', 'e2']);
    expect(d.history()).toEqual(['a', '(e1)']);
    expect(d.line()).toEqual(['b']);
  });

  it('[M1.queue/a] to one of autoplay’s picks plays it under its id, the later ones still to come', () => {
    const picks = ['p1', 'p2', 'p3', 'p4'].map((id) => ({ itemId: randomUUID(), ref: song(id) }));
    const d = device();
    d.add(['a', 'b']);
    d.session.autoplay.music = { after: { ref: song('b') }, picks };

    d.tell({ type: 'jump', itemId: picks[2]!.itemId });

    expect(d.playing()).toBe('p3');
    expect(d.session.queues.music.current?.itemId).toBe(picks[2]!.itemId);
    expect(d.history()).toEqual(['a', '(b)', '(p1)', '(p2)']);
    expect(d.session.autoplay.music).toEqual({ after: { ref: song('p3') }, picks: [picks[3]] });
    expect(d.steps('next', 2)).toEqual(['p4', null]);
    expect(d.session.autoplay.music).toBeNull();
  });

  it('in a digest’s queue names the digest on what it passes, which moves no place in a show', () => {
    const d = device(empty({ active: 'spoken', spokenDigest: 'digest' }));
    const entry = (id: string) => ({ itemId: randomUUID(), ref: spoken(id), list: 'digest' });
    d.session.queues.spoken = {
      ...emptyQueue(),
      current: entry('e1'),
      user: [entry('e2'), entry('e3')],
    };

    d.jump('e3');

    expect(d.session.history.map((h) => [h.ref.id, h.list, h.skipped])).toEqual([
      ['e1', 'digest', undefined],
      ['e2', 'digest', true],
    ]);
    expect(ownPlays(d.session)).toEqual([]);
  });
});

describe('[M1.queue/a] several items added', () => {
  it('[M1.queue/a] keep their order as one block, played now, put next or at the end', () => {
    const d = device();
    d.add(['a', 'b', 'c']);
    d.add(['x', 'y'], 'next');
    d.add(['m', 'n'], 'end');
    expect([d.playing(), ...d.line()]).toEqual(['a', 'x', 'y', 'b', 'c', 'm', 'n']);

    d.add(['p', 'album']);
    expect([d.playing(), ...d.line()]).toEqual(['p', ...tracks, ...['x', 'y', 'b', 'c', 'm', 'n']]);
  });

  it('[M1.queue/a] played from one of them pass over those before it, which Back ignores', () => {
    const d = device();
    d.add(['z']);
    d.add(['a', 'b', 'c', 'd'], 'now', 2);

    expect([d.playing(), ...d.line()]).toEqual(['c', 'd']);
    expect(d.history()).toEqual(['z', '(a)', '(b)']);
    expect(d.steps('back', 1)).toEqual(['z']);
  });

  it('go under the ids they come with, for later commands to name', () => {
    const d = device();
    const [first, second] = [randomUUID(), randomUUID()];
    d.tell({
      type: 'add',
      how: 'now',
      refs: [
        { ref: song('a'), itemId: first },
        { ref: song('b'), itemId: second },
        { ref: song('c'), itemId: second },
      ],
    });

    expect(d.session.queues.music.current?.itemId).toBe(first);
    expect(d.session.queues.music.user[0]?.itemId).toBe(second);
    expect(d.session.queues.music.user[1]?.itemId).not.toBe(second);
  });

  it('of both queues are dropped, and those the library lacks left out', () => {
    const d = device();
    expect(d.add(['a', 'e1'])).toEqual({ outcome: 'dropped', reason: 'mixed_kinds' });
    expect(d.add(['missing'])).toEqual({ outcome: 'dropped', reason: 'not_found' });
    expect(d.session).toEqual(empty());

    expect(d.add(['a', 'missing', 'b', 'c'], 'now', 1)).toMatchObject({
      outcome: 'applied',
      reason: 'not_found',
    });
    expect([d.playing(), ...d.line()]).toEqual(['b', 'c']);
  });

  it('do what their button does: songs play next, with an album among them they go at the end', () => {
    const d = device();
    d.add(['a', 'b'], 'default');
    d.add(['x', 'y'], 'default');
    d.add(['m', 'album'], 'default');
    expect([d.playing(), ...d.line()]).toEqual(['a', 'x', 'y', 'b', 'm', ...tracks]);
  });

  it('are named as they are in the answer, whatever ids they asked for', () => {
    const d = device();
    const mine = randomUUID();
    const add = (id: string) =>
      d.tell({ type: 'add', how: 'end', refs: [{ ref: song(id), itemId: mine }] });

    expect(add('a').entries).toEqual([{ itemId: mine, ref: song('a') }]);
    const [other] = add('b').entries!;
    expect(other!.itemId).not.toBe(mine);
    expect(d.id('b')).toBe(other!.itemId);
    const album = add('album').entries!;
    expect(album.map(({ ref }) => ref.id)).toEqual(tracks);
    expect(album.map(({ itemId }) => itemId)).toEqual(tracks.map((t) => d.id(t)));
  });

  it('are named in the order given when shuffled in, those passed over included', () => {
    const d = device(empty({ shuffle: true }));
    const { entries } = d.add(['a', 'b', 'c', 'd'], 'now', 2);
    expect(entries!.map(({ ref }) => ref.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(d.session.queues.music.current!.itemId).toBe(entries![2]!.itemId);
  });
});

describe('[M1.queue/f] a book or an episode played now', () => {
  const there = (ms: number) => ({ place: () => ({ ms, takenAt: 5 }) });

  it('[M1.queue/f] starts at the chapter the person is in, those before it neither played nor skipped', () => {
    const d = device(empty(), there(2 * MINUTE + 10));

    const { entries } = d.add(['book']);

    expect(d.playing()).toBe('book:2');
    expect(d.line('spoken')).toEqual(['book:3']);
    expect(d.session.queues.spoken.position).toEqual({ ms: 2 * MINUTE + 10, takenAt: 5 });
    expect(entries?.map(({ chapter }) => chapter)).toEqual([2, 3]);
    expect(d.history()).toEqual([]);
    expect(d.steps('back', 1)).toEqual(['book:2']);
  });

  it('[M1.queue/f] starts at another place when `from` names one, whatever plays', () => {
    const d = device(empty(), there(2 * MINUTE));
    d.add(['a']);

    d.tell({ type: 'add', refs: [{ ref: book }], how: 'now', from: MINUTE + 5 }, 7000);

    expect(d.playing()).toBe('book:1');
    expect(d.line('spoken')).toEqual(['book:2', 'book:3']);
    expect(d.session.queues.spoken.position).toEqual({ ms: MINUTE + 5, takenAt: 7000 });
    expect(d.history()).toEqual([]);
    d.tell({ type: 'add', refs: [{ ref: spoken('e1') }], how: 'now', from: 9 });
    expect(d.session.queues.spoken.position?.ms).toBe(9);
  });

  it('[M1.queue/f] is where its button plays it from too, with nothing playing', () => {
    const d = device(empty(), there(3 * MINUTE));
    d.add(['book'], 'default');
    expect(d.playing()).toBe('book:3');
  });

  it('[M1.queue/f] starts over once finished, as a new play', () => {
    const d = device(empty(), { place: () => 'finished' });
    d.add(['e1']);
    d.add(['e1']);
    expect(d.history()).toEqual(['e1']);
    d.add(['book']);
    expect(d.playing()).toBe('book:0');
    expect(d.session.queues.spoken.position).toBeNull();
  });

  it('[M1.queue/f] goes on as the same play when its queue is on it, paused or not', () => {
    const d = device(empty(), there(MINUTE));
    d.add(['book']);
    const { itemId } = d.session.queues.spoken.current!;
    d.add(['a']);

    const { entries } = d.add(['book']);

    expect(d.session.queues.spoken.current?.itemId).toBe(itemId);
    expect(entries?.map(({ chapter }) => chapter)).toEqual([1, 2, 3]);
    expect(d.line('spoken')).toEqual(['book:2', 'book:3']);
    expect(d.session.active).toBe('spoken');
    expect(d.history()).toEqual([]);
  });

  it('[M1.queue/f] leaves each chapter queued once when it goes to another of the book its queue is on', () => {
    const d = device(empty(), there(3 * MINUTE));
    d.add(['book']);
    d.add(['e1'], 'end');

    d.tell({ type: 'add', refs: [{ ref: book }], how: 'now', from: 0 });

    expect(d.playing()).toBe('book:0');
    expect(d.line('spoken')).toEqual(['book:1', 'book:2', 'book:3', 'e1']);
  });

  it('[M1.queue/f] is all of it, from its start, put next, at the end or among others, `from` ignored', () => {
    const d = device(empty(), there(2 * MINUTE));
    d.add(['e1']);
    d.tell({ type: 'add', refs: [{ ref: book }], how: 'end', from: MINUTE });
    expect(d.line('spoken')).toEqual(['book:0', 'book:1', 'book:2', 'book:3']);
    const two = [{ ref: book }, { ref: spoken('e2') }];
    d.tell({ type: 'add', refs: two, how: 'now', from: MINUTE });
    expect(d.playing()).toBe('book:0');
    expect(d.session.queues.spoken.position).toBeNull();
  });
});

describe('a queue put aside while a digest plays', () => {
  const entry = (id: string, chapter?: number): SessionItem => ({
    itemId: randomUUID(),
    ref: spoken(id),
    ...(chapter === undefined ? {} : { chapter }),
  });
  /** A digest playing, with your own queue of `current` and `user` put aside. */
  const digest = (current: SessionItem, user: SessionItem[] = []) => {
    const own = { ...emptyQueue(), current, position: { ms: 9000, takenAt: 5 }, user };
    const playing = {
      ...own,
      current: { ...entry('e9'), list: 'digest' },
      position: null,
      user: [],
    };
    return device(
      empty({
        active: 'spoken',
        spokenDigest: 'digest',
        queues: { music: empty().queues.music, spoken: playing },
        saved: [{ owner: null, queue: own, autoplay: null, savedAt: 1 }],
      }),
      {
        resume: (s, ref) => {
          const held = s.saved.find((q) => q.owner === null)?.queue.current;
          return held?.ref.id !== ref.id ? null : resumeSaved(s, null, engineDeps);
        },
      },
    );
  };
  const engineDeps = {
    expand,
    autoplay: storedAutoplay,
    newId: randomUUID,
    random: () => 0,
    shuffled: () => false,
    now: () => NOW,
  };

  it('comes back when what it is on is played now, under the player’s id', () => {
    const d = digest(entry('e1'), [entry('e2')]);
    const mine = randomUUID();

    const { entries } = d.tell({
      type: 'add',
      how: 'now',
      refs: [{ ref: spoken('e1'), itemId: mine }],
    });

    expect(entries).toEqual([{ itemId: mine, ref: spoken('e1') }]);
    expect(d.session.spokenDigest).toBeNull();
    expect(d.session.queues.spoken.current?.itemId).toBe(mine);
    expect(d.session.queues.spoken.position?.ms).toBe(9000);
    expect(d.line('spoken')).toEqual(['e2']);
  });

  it('names a book’s chapters from the one it is on, with the ids they had', () => {
    const [on, next] = [entry('book', 1), entry('book', 2)];
    const d = digest(on, [next, entry('e2')]);
    expect(d.add(['book']).entries).toEqual([on, next]);
  });

  it('comes back as a player starts it by itself under a new id, no chapter twice', () => {
    const d = digest(entry('book', 1), [entry('book', 2), entry('book', 3)]);
    const mine = randomUUID();

    expect(d.tell({ type: 'started', itemId: mine, ref: book, chapter: 1 })).toEqual(APPLIED);

    expect(d.session.spokenDigest).toBeNull();
    expect(d.session.queues.spoken.current?.itemId).toBe(mine);
    expect(d.session.queues.spoken.position?.ms).toBe(9000);
    expect(d.line('spoken')).toEqual(['book:2', 'book:3']);
  });

  it('comes back at the chapter a player started, before or after the one it was on', () => {
    const later = digest(entry('book', 1), [entry('book', 2), entry('book', 3)]);
    later.tell({ type: 'started', itemId: randomUUID(), ref: book, chapter: 3 });
    expect([later.playing(), ...later.line('spoken')]).toEqual(['book:3']);

    const earlier = digest(entry('book', 2), [entry('book', 3)]);
    earlier.tell({ type: 'started', itemId: randomUUID(), ref: book, chapter: 1 });
    expect([earlier.playing(), ...earlier.line('spoken')]).toEqual(['book:1', 'book:2', 'book:3']);
  });
});

describe('[M1.queue/a] clear, remove and move', () => {
  it('[M1.queue/a] Clear empties what follows and keeps what plays, what played and the other queue', () => {
    const d = device(empty({ queueStyle: 'spotify' }));
    d.add(['e1', 'e2']);
    d.add(['album']);
    d.add(['x'], 'end');
    d.tell({ type: 'next' });

    expect(d.tell({ type: 'clear', queue: 'music' })).toEqual(APPLIED);

    expect(d.playing()).toBe('x');
    expect(d.line()).toEqual([]);
    // Nothing to play from, so autoplay does not bring the album back.
    expect(d.session.queues.music.context).toBeNull();
    expect(d.line('spoken')).toEqual(['e2']);
    expect(d.steps('back', 1)).toEqual(['t1']);
  });

  it('[M1.queue/a] Clear in a walk records the item Back first left, and autoplay follows what plays', () => {
    const pick = { itemId: randomUUID(), ref: song('p1') };
    const d = device();
    d.add(['a', 'b', 'c']);
    d.steps('next', 1);
    d.steps('back', 1);

    d.tell({ type: 'clear', queue: 'music' });

    expect(d.line()).toEqual([]);
    expect(d.history()).toEqual(['a', 'b']);
    d.session.autoplay.music = { after: { ref: song('a') }, picks: [pick] };
    expect(d.steps('next', 1)).toEqual(['p1']);
    expect(d.steps('back', 1)).toEqual(['a']);
  });

  it('Clear of the queue due next leaves the one playing to play on', () => {
    const d = device();
    d.add(['a', 'b']);
    d.add(['e1'], 'next');
    d.tell({ type: 'clear', queue: 'spoken' });
    expect(d.steps('next', 1)).toEqual(['b']);
  });

  it('Remove takes out the entries still there, and says when some, or all, are gone', () => {
    const d = device();
    d.add(['a', 'b', 'c', 'd']);
    const [b, c] = [d.id('b'), d.id('c')];

    expect(d.tell({ type: 'remove', itemIds: [b] })).toEqual(APPLIED);
    expect(d.tell({ type: 'remove', itemIds: [b, c] })).toEqual({ ...APPLIED, reason: 'gone' });
    expect(d.tell({ type: 'remove', itemIds: [b, c] })).toEqual(GONE);
    expect([d.playing(), ...d.line()]).toEqual(['a', 'd']);
    const current = d.session.queues.music.current!.itemId;
    expect(d.tell({ type: 'remove', itemIds: [current] })).toEqual(GONE);
  });

  it('Move puts an entry before another, or last, within its queue', () => {
    const d = device();
    d.add(['e1', 'e2']);
    d.add(['a', 'b', 'c', 'd']);

    d.tell({ type: 'move', itemId: d.id('d'), before: d.id('b') });
    expect(d.line()).toEqual(['d', 'b', 'c']);
    d.tell({ type: 'move', itemId: d.id('d'), before: null });
    expect(d.line()).toEqual(['b', 'c', 'd']);
    expect(d.tell({ type: 'move', itemId: d.id('b'), before: d.id('e2') })).toEqual(GONE);
    expect(d.tell({ type: 'move', itemId: randomUUID(), before: null })).toEqual(GONE);
    expect(d.line()).toEqual(['b', 'c', 'd']);
  });

  it('Move crosses from your queue into what music plays from, and back', () => {
    const d = device(empty({ queueStyle: 'spotify' }));
    d.add(['album']);
    d.add(['x', 'y'], 'end');

    d.tell({ type: 'move', itemId: d.id('x'), before: d.id('t3') });
    d.tell({ type: 'move', itemId: d.id('t5'), before: d.id('y') });

    expect(d.session.queues.music.user.map((i) => i.ref.id)).toEqual(['t5', 'y']);
    expect(d.line()).toEqual(['t5', 'y', 't2', 'x', 't3', 't4']);
  });
});

describe('[M1.queue/a] shuffle', () => {
  it('[M1.queue/a] reorders what follows, and off restores the order, an entry added meanwhile staying put', () => {
    const d = device();
    d.add(['a', 'b', 'c', 'd', 'e']);

    d.tell({ type: 'shuffle', on: true });
    expect([d.playing(), ...d.line()]).toEqual(['a', 'c', 'd', 'e', 'b']);
    expect(d.session.shuffle).toBe(true);
    d.add(['x'], 'next');
    d.add(['y'], 'end');
    expect(d.steps('next', 2)).toEqual(['x', 'c']);

    d.tell({ type: 'shuffle', on: false });

    expect(d.line()).toEqual(['b', 'd', 'e', 'y']);
    expect(d.session.queues.music.user.every((i) => i.place === undefined)).toBe(true);
    expect(d.steps('back', 2)).toEqual(['x', 'a']);
  });

  it('[M1.queue/a] shuffles your queue and playing-from each within itself', () => {
    const d = device(empty({ queueStyle: 'spotify' }));
    d.add(['album']);
    d.add(['x', 'y', 'z'], 'end');

    d.tell({ type: 'shuffle', on: true });
    expect(d.line()).toEqual(['y', 'z', 'x', 't3', 't4', 't5', 't2']);

    // The style folding the two into one keeps each entry's way back.
    d.session = setQueueStyle(d.session, 'youtube');
    d.tell({ type: 'shuffle', on: false });
    expect(d.line()).toEqual(['x', 'y', 'z', 't2', 't3', 't4', 't5']);
  });

  it('[M1.queue/a] takes the order an offline player used, what it leaves out following by chance', () => {
    const d = device();
    d.add(['a', 'b', 'c', 'd', 'e']);
    const order = [d.id('d'), randomUUID(), d.id('b')];

    d.tell({ type: 'shuffle', on: true, order });
    expect(d.line().slice(0, 2)).toEqual(['d', 'b']);
    expect(d.line().slice(2).sort()).toEqual(['c', 'e']);
    d.tell({ type: 'shuffle', on: true, order: [d.id('e')] });
    expect(d.line()[0]).toBe('e');
    expect(d.line().slice(1).sort()).toEqual(['b', 'c', 'd']);
    d.tell({ type: 'shuffle', on: false });
    expect(d.line()).toEqual(['b', 'c', 'd', 'e']);
  });

  it('on when it is on, or off when it is off, changes nothing', () => {
    const d = device();
    d.add(['a', 'b', 'c', 'd']);
    d.tell({ type: 'shuffle', on: false });
    expect(d.line()).toEqual(['b', 'c', 'd']);
    d.tell({ type: 'shuffle', on: true });
    const shuffled = d.line();
    d.tell({ type: 'shuffle', on: true });
    expect(d.line()).toEqual(shuffled);
  });

  it('[M1.queue/a] shuffles in an album played now, the song it starts on first, and off restores its order', () => {
    const d = device();
    d.add(['x', 'y']);
    d.tell({ type: 'shuffle', on: true });

    d.tell({
      type: 'add',
      refs: ['a', 'b', 'c', 'd'].map((id) => ({ ref: song(id) })),
      how: 'now',
      start: 2,
    });

    expect(d.playing()).toBe('c');
    expect(d.line()).toEqual(['b', 'd', 'a']);
    expect(d.history()).toEqual(['x']);

    d.tell({ type: 'shuffle', on: false });
    expect(d.line()).toEqual(['a', 'b', 'd']);
  });

  it('[M1.queue/a] starts an album played now on a song chance picks, in either queue style', () => {
    for (const queueStyle of ['youtube', 'spotify'] as const) {
      const d = device(empty({ queueStyle }), { random: () => 0.5, shuffled: () => true });
      d.add(['album']);
      expect(d.playing()).toBe('t3');
      expect(d.line().sort()).toEqual(['t1', 't2', 't4', 't5']);
      d.tell({ type: 'shuffle', on: false });
      expect(d.line()).toEqual(['t1', 't2', 't4', 't5']);
    }
  });

  it('[M1.queue/a] shuffles in songs added at the end, among themselves, and keeps the order of those put next', () => {
    const d = device();
    d.add(['x', 'y', 'z']);
    d.tell({ type: 'shuffle', on: true });
    d.add(['a', 'b', 'c'], 'end');
    d.add(['p', 'q'], 'next');
    expect(d.line()).toEqual(['p', 'q', 'z', 'y', 'b', 'c', 'a']);

    d.tell({ type: 'shuffle', on: false });
    expect(d.line()).toEqual(['p', 'q', 'y', 'z', 'a', 'b', 'c']);
  });

  it('leaves a walk in front, and an entry moved while shuffled where it was put', () => {
    const d = device();
    d.add(['a', 'b', 'c', 'd', 'e']);
    d.steps('next', 1);
    d.steps('back', 1);
    d.tell({ type: 'shuffle', on: true });
    expect(d.line()).toEqual(['b', 'd', 'e', 'c']);

    d.tell({ type: 'move', itemId: d.id('c'), before: d.id('d') });
    d.tell({ type: 'shuffle', on: false });
    expect(d.line()).toEqual(['b', 'c', 'd', 'e']);
    expect(d.steps('next', 1)).toEqual(['b']);
    expect(d.history()).toEqual(['a']);
  });
});

describe('[M1.queue/a] repeat', () => {
  it('[M1.queue/a] of the queue plays it round and round, autoplay never running, each lap in history', () => {
    const d = device(empty(), { autoplay: () => ({ ref: song('p1') }) });
    d.add(['a', 'b', 'c']);
    d.tell({ type: 'repeat', mode: 'queue' });

    expect(d.steps('next', 7)).toEqual(['b', 'c', 'a', 'b', 'c', 'a', 'b']);
    expect(d.line()).toEqual(['c', 'a']);
    expect(d.history()).toEqual(['a', 'b', 'c', 'a', 'b', 'c', 'a']);
    expect(d.steps('back', 3)).toEqual(['a', 'c', 'b']);
    expect(d.steps('next', 4)).toEqual(['c', 'a', 'b', 'c']);
    expect(d.line()).toEqual(['a', 'b']);
  });

  it('[M1.queue/a] turned on late puts back what played since the last Play now, once each', () => {
    const d = device();
    d.add(['old']);
    d.add(['a', 'b', 'c', 'd', 'b'], 'now', 1);
    d.jump('d');
    d.steps('next', 1);
    expect(d.history()).toEqual(['old', '(a)', 'b', '(c)', 'd']);

    d.tell({ type: 'repeat', mode: 'queue' });

    expect([d.playing(), ...d.line()]).toEqual(['b', 'a', 'b', 'c', 'd']);
  });

  it('[M1.queue/a] turned off takes out what it put back, and nothing else', () => {
    const d = device();
    d.add(['a', 'b', 'c', 'd']);
    d.tell({ type: 'repeat', mode: 'queue' });
    d.steps('next', 2);
    d.add(['x'], 'end');
    expect(d.line()).toEqual(['d', 'a', 'b', 'x']);

    d.tell({ type: 'repeat', mode: 'off' });

    expect(d.line()).toEqual(['d', 'x']);
    expect(d.steps('next', 3)).toEqual(['d', 'x', null]);
  });

  it('[M1.queue/a] keeps what a jump passes over in the round', () => {
    const d = device();
    d.add(['a', 'b', 'c', 'd']);
    d.tell({ type: 'repeat', mode: 'queue' });
    d.jump('d');
    expect(d.line()).toEqual(['a', 'b', 'c']);
    expect(d.history()).toEqual(['a', '(b)', '(c)']);
  });

  it('[M1.queue/a] of one song leaves an explicit Next to go on, autoplay after the last', () => {
    const d = device(empty(), { autoplay: () => ({ ref: song('p1') }) });
    d.add(['a', 'b']);
    d.tell({ type: 'repeat', mode: 'one' });
    expect(d.steps('next', 2)).toEqual(['b', 'p1']);
    expect(d.line()).toEqual([]);
  });

  it('[M1.queue/a] brings a song Back returned to round again, once what repeat put back of it is cleared', () => {
    const d = device();
    d.add(['a', 'b']);
    d.tell({ type: 'repeat', mode: 'queue' });
    d.steps('next', 1);
    d.steps('back', 1);
    d.tell({ type: 'clear', queue: 'music' });
    d.add(['c', 'd'], 'end');

    expect(d.steps('next', 4)).toEqual(['c', 'd', 'a', 'c']);
    expect(d.line()).toEqual(['d', 'a']);
  });

  it('says which entries are there only by repeat, and how often they came round', () => {
    const d = device();
    d.add(['a', 'b']);
    d.tell({ type: 'repeat', mode: 'queue' });
    const again = () =>
      [d.session.queues.music.current!, ...d.session.queues.music.user].map((i) => i.again);

    d.steps('next', 1);
    expect(again()).toEqual([undefined, 1]);
    d.steps('next', 2);
    expect(again()).toEqual([1, 2]);
    // What Back left played already: it stays once repeat is off.
    d.steps('back', 1);
    d.tell({ type: 'repeat', mode: 'off' });
    expect(d.line()).toEqual(['b']);
  });

  it('ends a shuffled round’s songs at the end, where they stay once shuffle is off', () => {
    const d = device();
    d.add(['a', 'b', 'c', 'd']);
    d.tell({ type: 'shuffle', on: true });
    d.tell({ type: 'repeat', mode: 'queue' });
    d.steps('next', 1);
    expect([d.playing(), ...d.line()]).toEqual(['c', 'd', 'b', 'a']);
    d.tell({ type: 'shuffle', on: false });
    expect([d.playing(), ...d.line()]).toEqual(['c', 'b', 'd', 'a']);
  });

  it('goes on with the one song left after a Clear, a replay too, and never repeats spoken queues', () => {
    const d = device();
    d.add(['a', 'b', 'c']);
    d.tell({ type: 'repeat', mode: 'queue' });
    d.steps('next', 1);
    d.steps('back', 1);
    d.tell({ type: 'clear', queue: 'music' });
    expect(d.steps('next', 2)).toEqual(['a', 'a']);

    d.add(['e1', 'e2']);
    expect(d.steps('next', 2)).toEqual(['e2', null]);
  });
});

describe('what a player started by itself', () => {
  const start = (d: ReturnType<typeof device>, itemId: string, ref: MediaRef, chapter?: number) =>
    d.tell({ type: 'started', itemId, ref, ...(chapter === undefined ? {} : { chapter }) });

  it('[M1.queue/c] is a new play of the one song a queue repeats each round, as a Next is, and once', () => {
    const d = device();
    d.add(['a']);
    d.tell({ type: 'repeat', mode: 'queue' });
    const { itemId } = d.session.queues.music.current!;
    const round = (again?: number) =>
      d.tell({
        type: 'started',
        itemId,
        ref: song('a'),
        ...(again === undefined ? {} : { again }),
      });

    round(1);
    expect(d.history()).toEqual(['a']);
    round(1);
    round();
    expect(d.history()).toEqual(['a']);
    // The server moved there itself first.
    d.steps('next', 1);
    round(2);
    expect(d.history()).toEqual(['a', 'a']);
    round(3);
    expect(d.history()).toEqual(['a', 'a', 'a']);
    expect(d.session.queues.music.current).toMatchObject({ itemId, again: 3 });
  });

  it('is the entry of its own round, of two of the same song, under an id only the player knows', () => {
    const d = device();
    d.add(['a', 'b', 'a', 'c']);
    d.steps('next', 1);
    d.tell({ type: 'repeat', mode: 'queue' });
    const itemId = randomUUID();

    d.tell({ type: 'started', itemId, ref: song('a'), again: 1 });

    expect(d.session.queues.music.current).toMatchObject({ itemId, again: 1 });
    expect(d.session.queues.music.user.map((i) => i.ref.id)).toEqual(['b', 'a', 'c']);
  });

  it.each([
    ['another entry of the song playing', ['a', 'a'], 1],
    ['the song playing, alone in its queue', ['a'], 0],
  ])('moves on to a round of %s under an id only the player knows', (_, songs, steps) => {
    const d = device();
    d.add(songs);
    d.steps('next', steps);
    d.tell({ type: 'repeat', mode: 'queue' });
    const before = d.history().length;
    const itemId = randomUUID();

    d.tell({ type: 'started', itemId, ref: song('a'), again: 1 });

    expect(d.history()).toHaveLength(before + 1);
    expect(d.session.queues.music.current).toMatchObject({ itemId, again: 1 });
  });

  it('[M1.queue/c] carries on what music plays when autoplay no longer keeps its pick, so repeat still puts back the songs before it', () => {
    const pick = { itemId: randomUUID(), ref: song('p1') };
    const run = (kept: boolean) => {
      const d = device();
      d.add(['a', 'b']);
      d.steps('next', 1);
      if (kept) d.session.autoplay.music = { after: { ref: song('b') }, picks: [pick] };
      start(d, pick.itemId, pick.ref);
      d.tell({ type: 'repeat', mode: 'queue' });
      return [d.playing(), ...d.line()];
    };
    expect(run(false)).toEqual(['p1', 'a', 'b']);
    expect(run(true)).toEqual(run(false));
  });

  it('is what follows, or later in line, those between skipped; what plays already changes nothing', () => {
    const d = device();
    d.add(['a', 'b', 'c', 'd']);
    const b = d.id('b');
    start(d, b, song('b'));
    expect(d.playing()).toBe('b');
    const before = d.session;
    start(d, b, song('b'));
    expect(d.session).toBe(before);
    start(d, d.id('d'), song('d'));
    expect(d.history()).toEqual(['a', 'b', '(c)']);
  });

  it('is found by what it is when its id is not known, and goes under the player’s from then on', () => {
    const picks = [{ itemId: randomUUID(), ref: song('p1') }];
    const d = device();
    d.add(['a', 'b']);
    d.session.autoplay.music = { after: { ref: song('b') }, picks };
    const [mine, again] = [randomUUID(), randomUUID()];

    start(d, mine, song('b'));
    expect([d.playing(), d.session.queues.music.current?.itemId]).toEqual(['b', mine]);
    start(d, again, song('p1'));
    expect([d.playing(), d.session.queues.music.current?.itemId]).toEqual(['p1', again]);
    expect(d.history()).toEqual(['a', 'b']);
  });

  it('plays now when it is nowhere in line, a book from that chapter on, and is dropped when unknown', () => {
    const d = device();
    d.add(['a', 'b']);
    const id = randomUUID();
    expect(start(d, id, book, 2)).toEqual(APPLIED);
    expect(d.playing()).toBe('book:2');
    expect(d.session.queues.spoken.current?.itemId).toBe(id);
    expect(d.line('spoken')).toEqual(['book:3']);
    expect(start(d, randomUUID(), song('missing'))).toEqual({
      outcome: 'dropped',
      reason: 'not_found',
    });
  });

  it('takes an id only one entry has, even one of a queue put aside', () => {
    const taken = randomUUID();
    const own = {
      ...emptyQueue(),
      current: { itemId: taken, ref: spoken('e1') },
    };
    const d = device(
      empty({
        active: 'spoken',
        spokenDigest: 'digest',
        saved: [{ owner: null, queue: own, autoplay: null, savedAt: 1 }],
      }),
    );
    start(d, taken, spoken('e2'));
    const { current } = d.session.queues.spoken;
    expect(current?.ref.id).toBe('e2');
    expect(current?.itemId).not.toBe(taken);
  });
});

describe('when a command happened', () => {
  it('is when history says it played; a time still to come is now', () => {
    const d = device();
    d.add(['a', 'b', 'c']);
    d.tell({ type: 'next' }, 5000);
    d.tell({ type: 'next' }, NOW + 60_000);
    expect(d.session.history.map((h) => h.playedAt)).toEqual([5000, NOW]);
  });
});

describe('a jump to the round of what plays', () => {
  const round = () => {
    const d = device();
    d.add(['a', 'b', 'c']);
    d.tell({ type: 'repeat', mode: 'queue' });
    return { d, itemId: d.session.queues.music.current!.itemId };
  };

  it('starts it: a new play of it, with what lies between passed over', () => {
    const { d, itemId } = round();
    expect(d.tell({ type: 'jump', itemId, again: 1 })).toEqual(APPLIED);
    expect(d.playing()).toBe('a');
    expect(d.session.queues.music.current).toMatchObject({ itemId, again: 1 });
    expect(d.history()).toEqual(['a', '(b)', '(c)']);
    expect(d.line()).toEqual(['b', 'c']);
  });

  it('does nothing without the round, or told of the one that plays already', () => {
    const { d, itemId } = round();
    d.tell({ type: 'jump', itemId });
    expect(d.history()).toEqual([]);
    d.tell({ type: 'jump', itemId, again: 1 });
    d.tell({ type: 'jump', itemId, again: 1 });
    expect(d.history()).toEqual(['a', '(b)', '(c)']);
  });
});

describe('[M2.layers/a] started right after Back, when Back led to a song that never sounded', () => {
  const started = (id: string) =>
    ({ type: 'started', itemId: randomUUID(), ref: song(id) }) as const;
  /** `a` was heard, `b` and `c` pressed past before they sounded, and `d` plays, with `a` queued again further down. */
  const passed = () => {
    const d = device();
    d.add(['a', 'b', 'c', 'd', 'e', 'a', 'f']);
    d.steps('next', 3);
    return d;
  };

  it('goes back to the song heard before, and what is queued stays', () => {
    const d = passed();
    d.tell({ type: 'back' });
    const command = started('a');
    expect(d.tell(command)).toEqual(APPLIED);
    expect([d.playing(), d.line()]).toEqual(['a', ['d', 'e', 'a', 'f']]);
    expect(d.session.queues.music.current).toMatchObject({ itemId: command.itemId, replayOf: 0 });
    expect(d.history()).toEqual(['a', 'b', 'c']);
    expect(d.steps('next', 4)).toEqual(['d', 'e', 'a', 'f']);
    expect(d.history()).toEqual(['a', 'b', 'c', 'd', 'e', 'a']);
  });

  it('is what Back led to when that is the song', () => {
    const d = passed();
    d.tell({ type: 'back' });
    d.tell(started('c'));
    expect([d.playing(), d.line()]).toEqual(['c', ['d', 'e', 'a', 'f']]);
  });

  it('plays what is queued once that song was heard, or when it never played', () => {
    const d = passed();
    d.tell({ type: 'back' });
    const { queues } = d.session;
    const music = { ...queues.music, position: { ms: 5000, takenAt: NOW } };
    d.session = { ...d.session, queues: { ...queues, music } };
    d.tell(started('a'));
    expect([d.playing(), d.line()]).toEqual(['a', ['f']]);
    const other = passed();
    other.tell({ type: 'back' });
    other.tell(started('f'));
    expect([other.playing(), other.line()]).toEqual(['f', []]);
  });

  it('is the entry that it names', () => {
    const d = passed();
    d.tell({ type: 'back' });
    d.tell({ ...started('a'), itemId: d.id('a') });
    expect([d.playing(), d.line()]).toEqual(['a', ['f']]);
  });
});

describe('a chapter autoplay picked, started before its picks are worked out', () => {
  const started = (chapter: number, ref = book) =>
    ({ type: 'started', itemId: randomUUID(), ref, chapter }) as const;
  /** The book's first chapter playing, with nothing queued after it. */
  const alone = () => {
    const d = device();
    d.add(['book']);
    d.tell({ type: 'clear', queue: 'spoken' });
    return d;
  };

  it('plays alone, the rest of its book left to autoplay', () => {
    const d = alone();
    const command = started(1);
    expect(d.tell(command)).toEqual(APPLIED);
    expect(d.playing()).toBe('book:1');
    expect(d.session.queues.spoken.current!.itemId).toBe(command.itemId);
    expect(d.line('spoken')).toEqual([]);
    d.tell(started(2));
    expect(d.playing()).toBe('book:2');
    expect(d.line('spoken')).toEqual([]);
  });

  it('passes over the picks before it', () => {
    const d = alone();
    d.tell(started(3));
    expect(d.session.history.map((h) => [h.chapter, h.skipped === true])).toEqual([
      [0, false],
      [1, true],
      [2, true],
    ]);
  });

  it('follows the end of another book the same way', () => {
    const d = alone();
    d.tell(started(3));
    d.tell(started(0, spoken('book2')));
    expect(d.playing()).toBe('book2:0');
    expect(d.line('spoken')).toEqual([]);
  });

  it('brings the rest of a book nothing led to', () => {
    const d = device();
    d.add(['a']);
    d.tell(started(1));
    expect(d.line('spoken')).toEqual(['book:2', 'book:3']);
  });
});

describe('[M2.layers/a] the ids of a whole thing’s entries', () => {
  const add = (session: SessionValue, id: string, ref: MediaRef, how: 'now' | 'end' = 'now') =>
    applyCommand(session, { type: 'add', id, at: 1000, how, refs: [{ ref }] }, deps);
  const deps: CommandDeps = {
    expand,
    autoplay: storedAutoplay,
    newId: randomUUID,
    random: () => 0,
    shuffled: () => false,
    now: () => NOW,
    resume: () => null,
    episodeOf: () => null,
    list: () => null,
    place: () => ({ ms: 2 * MINUTE, takenAt: 5 }),
    at: (_, ms) => ({ index: Math.floor(ms / MINUTE), ms }),
  };

  it('[M2.layers/a] come from the command’s, for a player to name them before the answer', () => {
    const id = randomUUID();
    const ids = entryIds(
      id,
      tracks.map((t) => ({ ref: song(t) })),
    );
    const { session, entries } = add(empty(), id, song('album'));
    expect(entries?.map(({ itemId }) => itemId)).toEqual(ids);
    expect([session.queues.music.current!, ...queued(session.queues.music)]).toMatchObject(
      ids.map((itemId) => ({ itemId })),
    );
  });

  it('[M2.layers/a] are a chapter’s own, from whichever chapter a book plays', () => {
    const id = randomUUID();
    const { entries } = add(empty(), id, book);
    const ids = entryIds(
      id,
      [0, 1, 2, 3].map((chapter) => ({ ref: book, chapter })),
    );
    expect(entries?.map(({ itemId }) => itemId)).toEqual(ids.slice(2));
  });

  it('[M2.layers/a] give way to an entry that has one already, and the answer names the new one', () => {
    const id = randomUUID();
    const [first, ...rest] = entryIds(
      id,
      tracks.map((t) => ({ ref: song(t) })),
    );
    const taken = add(empty(), randomUUID(), song('a')).session;
    taken.queues.music.current!.itemId = first!;

    const { session, entries } = add(taken, id, song('album'), 'end');

    const [renamed, ...others] = entries!.map(({ itemId }) => itemId);
    expect(renamed).not.toBe(first);
    expect(others).toEqual(rest);
    expect(queued(session.queues.music)[0]?.itemId).toBe(renamed);
  });
});

describe('[M2.layers/a] an album among songs added at once', () => {
  it('is a whole thing: put next, all of them line up in order, and the album is played from once reached', () => {
    const d = device(empty({ queueStyle: 'auralis' }));
    d.add(['a']);
    d.add(['x', 'album'], 'next');
    expect(d.session.queues.music.user).toEqual([]);
    expect(d.steps('next', 2)).toEqual(['x', 't1']);
    expect(d.session.queues.music.context?.from).toEqual({ kind: 'album', ref: song('album') });
  });
});

describe('[M2.layers/a] a chapter a player went on to by itself, out of line', () => {
  it('replaces nothing: the rest of the book it plays from follows, under the one group', () => {
    const autoplayOn = { music: true, spoken: false };
    const d = device(empty({ queueStyle: 'auralis', autoplayOn }));
    d.add(['book']);
    d.tell({ type: 'remove', itemIds: [d.id('book:1')] });

    d.tell({ type: 'started', itemId: randomUUID(), ref: book, chapter: 1 });

    expect([d.playing(), ...d.line('spoken')]).toEqual(['book:1', 'book:2', 'book:3']);
    const { current, context } = d.session.queues.spoken;
    expect(context?.items.map(({ group }) => group)).toEqual([current?.group, current?.group]);
    expect(context?.group).toBe(current?.group);
  });
});

describe('[M2.layers/a] what plays', () => {
  /** Every list of both queues holding something, music at a place in a song Back returned to. */
  function busy(queueStyle: QueueStyle) {
    const d = device(empty({ queueStyle }));
    d.add(['e1']);
    d.add(['book'], 'end');
    d.add(['album']);
    d.add(['x'], 'next');
    d.add(['album', 'y'], 'end');
    d.steps('next', 1);
    d.steps('back', 1);
    d.session.queues.music.position = { ms: 61_000, takenAt: 5 };
    d.session.queues.spoken.position = { ms: 9000, takenAt: 5 };
    return d;
  }
  type Device = ReturnType<typeof busy>;
  const changes: [string, (d: Device) => unknown][] = [
    ...(['next', 'end'] as const).flatMap((how) =>
      ['s', 'album', 'e2', 'book'].map((what): [string, (d: Device) => unknown] => [
        `add ${what} ${how}`,
        (d) => d.add([what], how),
      ]),
    ),
    ['remove', (d) => d.tell({ type: 'remove', itemIds: [d.id('t2'), d.id('y'), d.id('book:1')] })],
    ['move', (d) => d.tell({ type: 'move', itemId: d.id('y'), before: d.id('t2') })],
    ['move last', (d) => d.tell({ type: 'move', itemId: d.id('t2'), before: null })],
    ['clear music', (d) => d.tell({ type: 'clear', queue: 'music' })],
    ['clear spoken', (d) => d.tell({ type: 'clear', queue: 'spoken' })],
    ['shuffle', (d) => d.tell({ type: 'shuffle', on: true })],
    ['shuffle off', (d) => [true, false].map((on) => d.tell({ type: 'shuffle', on }))],
    ['repeat', (d) => d.tell({ type: 'repeat', mode: 'queue' })],
    ['repeat one', (d) => d.tell({ type: 'repeat', mode: 'one' })],
    [
      'repeat off',
      (d) => (['queue', 'off'] as const).map((mode) => d.tell({ type: 'repeat', mode })),
    ],
    ...(['youtube', 'spotify', 'auralis'] as const).map((to): [string, (d: Device) => unknown] => [
      `the ${to} style`,
      (d) => (d.session = setQueueStyle(d.session, to)),
    ]),
  ];

  it.each(['youtube', 'spotify', 'auralis'] as const)(
    '[M2.layers/a] stays, at its place, whatever is changed around it in %s style',
    (style) => {
      for (const [what, change] of changes) {
        const d = busy(style);
        const { active, queues } = d.session;
        change(d);
        expect(d.session.active, what).toBe(active);
        expect(d.session.queues.music.current, what).toEqual(queues.music.current);
        expect(d.session.queues.music.position, what).toEqual(queues.music.position);
        // The paused queue's gives way to what is put next there, and waits behind it at its place.
        const { current, position } = d.session.queues.spoken;
        const waits = queued(d.session.queues.spoken).find((item) => item.ref.id === 'e1');
        expect(current?.itemId ?? waits?.itemId, what).toBe(queues.spoken.current!.itemId);
        expect(position ?? waits?.position, what).toEqual(queues.spoken.position);
      }
    },
  );
});
