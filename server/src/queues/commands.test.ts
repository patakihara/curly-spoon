import { randomUUID } from 'node:crypto';
import { type Command, type MediaRef, type QueueItem, type QueueType } from '@auralis/schema';
import { describe, expect, it } from 'vitest';
import { emptyQueue, type SessionItem, type SessionValue } from '../store/listeningSessions.js';
import { storedAutoplay } from './autoplay.js';
import { applyCommand, type CommandDeps, type QueueCommand } from './commands.js';
import { type Expansion, queued } from '../store/queueEntries.js';

/** Songs, an album of ten, episodes and a book, named by their ids: the engine reads no more of them. */
const song = (id: string): MediaRef => ({ source: 'jellyfin', id });
const spoken = (id: string): MediaRef => ({ source: 'abs', id });
const tracks = Array.from({ length: 5 }, (_, n) => `t${n + 1}`);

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
    spokenRadio: null,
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
    hasSpokenRadio: false,
    listen: () => null,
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

describe('a jump', () => {
  it('plays the entry, keeps what follows it, and lists what it passed over as skipped', () => {
    const d = device();
    d.add(['a', 'b', 'c', 'd', 'e']);

    expect(d.jump('d')).toEqual(APPLIED);

    expect(d.playing()).toBe('d');
    expect(d.line()).toEqual(['e']);
    expect(d.history()).toEqual(['a', '(b)', '(c)']);
  });
});

describe('several items added', () => {
  it('keep their order as one block, played now, put next or at the end', () => {
    const d = device();
    d.add(['a', 'b', 'c']);
    d.add(['x', 'y'], 'next');
    d.add(['m', 'n'], 'end');
    expect([d.playing(), ...d.line()]).toEqual(['a', 'x', 'y', 'b', 'c', 'm', 'n']);

    d.add(['p', 'album']);
    expect([d.playing(), ...d.line()]).toEqual(['p', ...tracks, ...['x', 'y', 'b', 'c', 'm', 'n']]);
  });
});

describe('clear, remove and move', () => {
  it('Clear empties what follows and keeps what plays, what played and the other queue', () => {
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
});

describe('shuffle', () => {
  it('reorders what follows, and off restores the order, an entry added meanwhile staying put', () => {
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
});

describe('repeat', () => {
  it('of the queue plays it round and round, autoplay never running, each lap in history', () => {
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
});
