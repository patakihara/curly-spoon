/**
 * What becomes of the spoken thing that is heard as another plays or as its book is sought in, told by
 * commands as a player tells them. Books K and M have a chapter a minute; an episode ends at ten.
 */
import { randomUUID } from 'node:crypto';
import type { Command, QueueStyle } from '@auralis/schema';
import { describe, expect, it } from 'vitest';
import type { SessionValue } from '../store/listening.js';
import { applyCommand, type CommandDeps, type QueueCommand } from './commands.js';
import { enterDigest, goOnWith, add as put } from './engine.js';
import { player, ref, STYLES } from './fixtures/player.js';

const MINUTE = 60_000;
type Told = Command extends infer C ? (C extends Command ? Omit<C, 'id' | 'at'> : never) : never;
type Add = Omit<Extract<Told, { type: 'add' }>, 'type' | 'refs' | 'how'>;

function device(style: QueueStyle, change: Partial<CommandDeps> = {}) {
  const p = player(style);
  const deps: CommandDeps = {
    ...p.deps,
    resume: () => null,
    place: () => null,
    episodeOf: (_, { id }) => (id === 'show' ? ref('e5') : null),
    list: () => null,
    at: ({ id }, ms) => ({ index: /^[KM]$/.test(id) ? Math.floor(ms / MINUTE) : 0, ms }),
    isOver: ({ chapter }, ms) => ms >= (chapter === undefined ? 10 : chapter + 1) * MINUTE - 30_000,
    ...change,
  };
  let result: Omit<ReturnType<typeof applyCommand>, 'session'>;
  const tell = (told: Told) => {
    const command = { ...told, id: randomUUID(), at: 5000 } as QueueCommand;
    p.change((s) => {
      const { session, ...rest } = applyCommand(s, command, deps);
      result = rest;
      return session;
    });
    return result;
  };
  const add = (names: string, how: 'now' | 'next' | 'end' | 'default' = 'now', more: Add = {}) =>
    tell({ type: 'add', refs: names.split(' ').map((id) => ({ ref: ref(id) })), how, ...more });
  return {
    ...p,
    tell,
    add,
    /** Play on a chapter of a book, by its page. */
    chapter: (book: string, n: number, into = 0) =>
      add(book, 'now', { from: (n - 1) * MINUTE + into }),
    onPage: (episode: string, how: 'now' | 'next' | 'end' = 'now') =>
      add(episode, how, { of: { kind: 'show', ref: ref('show') } }),
    /** The player went to chapter `n` by itself, as a seek does; it names it as it is queued unless told. */
    went: (book: string, n: number, itemId?: string) => {
      const entry = `${book}${n}`;
      return tell({
        type: 'started',
        itemId: itemId ?? p.id(entry),
        ref: ref(book),
        chapter: n - 1,
      });
    },
    /** What the spoken queue is on is heard up to `ms` of it. */
    heard: (ms: number) =>
      p.change((s) => ({
        ...s,
        queues: {
          ...s.queues,
          spoken: { ...s.queues.spoken, position: { ms, takenAt: 5 } },
        },
      })),
    place: () => p.session.queues.spoken.position?.ms ?? null,
    get session() {
      return p.session;
    },
    get queue() {
      return p.queue;
    },
    /** All that plays from now on, what plays first. */
    all: () => [p.playing(), ...p.lists().filter((list) => list !== '')].join(' '),
  };
}
const change = (d: ReturnType<typeof device>, make: (s: SessionValue) => SessionValue) =>
  d.change(make);

describe('[M2.layers/b] what a play cuts short in the middle', () => {
  it.each(STYLES)('goes on where it was left once an episode is over, in %s style', (style) => {
    const d = device(style);
    d.chapter('K', 2);
    const { itemId, group } = d.queue.current!;
    d.heard(MINUTE + 20_000);
    d.add('e1');
    expect(d.all()).toBe('e1 K2 K3 K4 K5');
    expect(d.steps(1)).toEqual(['K2']);
    expect(d.queue.current).toMatchObject({ itemId, group });
    expect(d.place()).toBe(MINUTE + 20_000);
    expect(d.steps(4)).toEqual(['K3', 'K4', 'K5', null]);
    // Both times it was heard count.
    expect(d.history()).toEqual(['K2', 'e1', 'K2', 'K3', 'K4', 'K5']);
  });

  it.each(STYLES)(
    'waits behind what was put next, before the rest of its own, in %s style',
    (style) => {
      const d = device(style);
      d.chapter('K', 3);
      d.add('e7', 'next');
      d.add('e8', 'end');
      d.add('e1');
      expect(d.steps(5).slice(0, 5)).toEqual(
        style === 'spotify' ? ['e7', 'e8', 'K3', 'K4', 'K5'] : ['e7', 'K3', 'K4', 'K5', 'e8'],
      );
    },
  );

  it.each(STYLES)('is an episode of several played at once too, in %s style', (style) => {
    const d = device(style);
    d.add('e1 e2 e3');
    d.heard(MINUTE);
    d.add('e9');
    expect(d.all()).toBe('e9 e1 e2 e3');
    expect(d.steps(1)).toEqual(['e1']);
    expect(d.place()).toBe(MINUTE);
  });

  it.each(STYLES)('is what the spoken queue is paused on, as music plays, in %s style', (style) => {
    const d = device(style);
    d.chapter('K', 4);
    d.heard(3 * MINUTE + 1000);
    d.add('A');
    d.add('e1');
    expect(d.all()).toBe('e1 K4 K5');
    expect(d.session.queues.music.current?.ref.id).toBe('A1');
  });

  it.each(STYLES)('comes back once for each play over it, never twice, in %s style', (style) => {
    const d = device(style);
    d.chapter('K', 4);
    d.add('e1');
    d.steps(1);
    d.heard(3 * MINUTE + 9000);
    d.add('e2');
    d.add('e3');
    expect(d.all()).toBe('e3 K4 K5');
  });

  it('does not come back once as good as over, by where it ends itself', () => {
    const d = device('youtube');
    d.chapter('K', 2);
    d.heard(2 * MINUTE - 30_000);
    d.add('e1');
    expect(d.all()).toBe('e1 K3 K4 K5');

    const near = device('youtube');
    near.chapter('K', 2);
    near.heard(2 * MINUTE - 30_001);
    near.add('e1');
    expect(near.all()).toBe('e1 K2 K3 K4 K5');

    const episodes = device('youtube');
    episodes.add('e1 e2');
    episodes.heard(10 * MINUTE - 1000);
    episodes.add('e9');
    expect(episodes.all()).toBe('e9 e2');
  });

  it.each(STYLES)('is left to its run with nothing of its own queued, in %s style', (style) => {
    const d = device(style);
    d.add('e1');
    d.add('e7', 'end');
    d.heard(MINUTE);
    d.add('e2');
    expect(d.all()).toBe('e2 e7');
    d.chapter('K', 5);
    d.add('e2');
    expect(d.all()).toBe('e2 e7');
  });

  it.each([
    ['youtube', 'M1 M2 M3'],
    ['spotify', 'M1 M2 M3 K2 K3 K4 K5'],
    ['auralis', 'M1 M2 M3'],
  ] as const)('goes with the rest where that gives way to a book, in %s style', (style, want) => {
    const d = device(style);
    d.chapter('K', 2);
    d.heard(MINUTE + 5000);
    d.add('M');
    expect(d.all()).toBe(want);
  });

  it('stays with the rest of a book for a player that says nothing of what it plays', () => {
    const d = device('youtube');
    d.chapter('K', 2);
    change(d, (s) => put(s, ref('M'), 'now', d.deps, { keeps: true })!);
    expect(d.all()).toBe('M1 M2 M3 K2 K3 K4 K5');
  });

  it.each(STYLES)('is no song: that is passed over, in %s style', (style) => {
    const d = device(style);
    d.play('A', 8);
    d.play('s');
    expect(d.all()).toBe('s A9 A10');
  });

  it.each(STYLES)('is nothing a jump leaves, in %s style', (style) => {
    const d = device(style);
    d.chapter('K', 2);
    d.heard(MINUTE + 5000);
    d.add('e1', 'end');
    d.jump('K4');
    // In Spotify style the episode was before it.
    expect(d.all()).toBe(style === 'spotify' ? 'K4 K5' : 'K4 K5 e1');
  });

  it('is nothing a player that went on by itself leaves', () => {
    const d = device('youtube');
    d.chapter('K', 2);
    d.tell({ type: 'started', itemId: randomUUID(), ref: ref('e4') });
    expect(d.all()).toBe('e4 K3 K4 K5');
  });

  it.each(STYLES)('after a Back is all that was gone back past in it, in %s style', (style) => {
    const d = device(style);
    d.add('K');
    d.steps(2);
    d.heard(2 * MINUTE + 5000);
    d.steps(2, 'back');
    d.heard(7000);
    d.add('e1');
    expect(d.all()).toBe('e1 K1 K2 K3 K4 K5');
    expect(d.queue.user.concat(d.queue.context?.items ?? []).map((i) => i.position?.ms)).toEqual([
      7000,
      undefined,
      2 * MINUTE + 5000,
      undefined,
      undefined,
    ]);
    expect(d.session.queues.spoken.user.some((i) => i.walk !== undefined || i.replayOf)).toBe(
      false,
    );
  });

  it.each(STYLES)(
    'is taken up where it was left by Back, and waits no more, in %s style',
    (style) => {
      const d = device(style);
      d.chapter('K', 2);
      d.heard(MINUTE + 20_000);
      d.add('e1');
      expect(d.steps(1, 'back')).toEqual(['K2']);
      expect(d.place()).toBe(MINUTE + 20_000);
      expect(d.steps(2)).toEqual(['e1', 'K3']);
    },
  );

  it('is an episode of a digest as another of it plays, and one of your own queue as you leave a digest', () => {
    const d = device('youtube');
    d.chapter('K', 2);
    const digest = ['e1', 'e2', 'e3'].map((id) => ({ ref: ref(id) }));
    change(d, (s) => enterDigest(s, 'digest', digest, undefined, d.deps)!);
    d.heard(MINUTE);
    d.add('e3');
    expect(d.all()).toBe('e3 e1 e2 e3');
    d.add('e9');
    expect(d.session.spokenDigest).toBeNull();
    expect(d.all()).toBe('e9 K2 K3 K4 K5');
  });

  it('is a chapter of a book queued before queues had groups', () => {
    const d = device('youtube');
    d.chapter('K', 2);
    change(d, (s) => {
      const { spoken } = structuredClone(s).queues;
      for (const item of [spoken.current!, ...spoken.user]) delete item.group;
      return { ...s, queues: { ...s.queues, spoken: { ...spoken, context: null, groups: [] } } };
    });
    d.add('e1');
    expect(d.all()).toBe('e1 K2 K3 K4 K5');
  });
});

describe('[M2.layers/a] an episode played from its show’s page', () => {
  it.each([
    ['youtube', 'e4 e8 e9'],
    ['spotify', 'e4 e8 e9 e1 e2 e3'],
    ['auralis', 'e4 e8 e9'],
  ] as const)(
    'takes the place of what was played from, as a whole thing, in %s style',
    (style, want) => {
      const d = device(style);
      d.add('e1 e2 e3');
      d.add('e8', 'next');
      d.add('e9', 'end');
      d.onPage('e4');
      expect(d.all()).toBe(want);
    },
  );

  it('is so for the show itself, and for the episode that plays already', () => {
    const d = device('youtube');
    d.add('K');
    d.add('show');
    expect(d.all()).toBe('e5');
    d.add('e1 e2');
    d.onPage('e1');
    expect(d.all()).toBe('e1');
  });

  it.each(STYLES)('takes the place of nothing from elsewhere, in %s style', (style) => {
    const d = device(style);
    d.add('e1 e2 e3');
    d.add('e4');
    expect(d.all()).toBe('e4 e1 e2 e3');
  });

  it('nor put next or last, though it plays at once as nothing else does', () => {
    const d = device('youtube');
    d.add('K');
    d.add('s');
    d.steps(1);
    d.onPage('e4', 'next');
    expect(d.all()).toBe('e4 K1 K2 K3 K4 K5');
    d.add('s');
    d.steps(1);
    d.add('M', 'end');
    expect(d.all()).toBe('M1 M2 M3 K1 K2 K3 K4 K5');
  });

  it('nor by a player that says nothing of what it plays', () => {
    const d = device('youtube');
    d.add('e1 e2');
    change(d, (s) =>
      goOnWith(
        put(s, ref('e4'), 'now', d.deps, { keeps: true })!,
        { kind: 'show', ref: ref('show') },
        {
          page: true,
          keeps: true,
        },
      ),
    );
    expect(d.all()).toBe('e4 e1 e2');
  });

  it('leaves an album that music plays from, and what a digest holds', () => {
    const d = device('youtube');
    d.add('A');
    d.onPage('e4');
    expect(d.lists('music')[0]).toContain('A2 A3');
    const digest = ['e1', 'e2'].map((id) => ({ ref: ref(id) }));
    change(d, (s) => enterDigest(s, 'digest', digest, undefined, d.deps)!);
    d.add('K', 'end');
    d.onPage('e2');
    expect(d.all()).toBe('e2 e1 e2 K1 K2 K3 K4 K5');
  });
});

describe('[M2.layers/a] a seek on over chapters', () => {
  const go = {
    'a player that went there': (d: ReturnType<typeof device>, n: number) => d.went('K', n),
    'Play on the chapter': (d: ReturnType<typeof device>, n: number) => d.chapter('K', n, 5000),
  };

  describe.each(Object.keys(go) as (keyof typeof go)[])('by %s', (how) => {
    it.each(STYLES)('leaves what was put next right after what plays, in %s style', (style) => {
      const d = device(style);
      d.add('K');
      const { group } = d.queue.current!;
      const itemId = d.id('K3');
      d.add('e7', 'next');
      d.add('e8', 'end');
      go[how](d, 3);
      expect(d.all()).toBe(style === 'spotify' ? 'K3 e7 e8 K4 K5' : 'K3 e7 K4 K5 e8');
      expect(d.queue.current).toMatchObject({ itemId, group });
      expect(d.history()).toEqual(['K1']);
      expect(d.steps(1, 'back')).toEqual(['K1']);
    });

    it('to the last one leaves only what was added', () => {
      const d = device('youtube');
      d.add('K');
      d.add('e7', 'next');
      go[how](d, 5);
      expect(d.all()).toBe('K5 e7');
    });

    it('leaves out one taken out by hand, and one moved where it is', () => {
      const d = device('youtube');
      d.add('K');
      d.remove('K4');
      d.move('K5', null);
      go[how](d, 2);
      expect(d.all()).toBe('K2 K3 K5');
      go[how](d, 3);
      expect(d.all()).toBe('K3 K5');
    });

    it('leaves the rest of an album of episodes the book was put next in', () => {
      const d = device('youtube');
      d.add('e1 e2 e3');
      d.add('K', 'next');
      d.steps(1);
      go[how](d, 4);
      expect(d.all()).toBe('K4 K5 e2 e3');
    });

    it.each(STYLES)('over what Back went past counts what did play, in %s style', (style) => {
      const d = device(style);
      d.add('K');
      d.steps(2);
      d.steps(2, 'back');
      expect(d.playing()).toBe('K1');
      go[how](d, 4);
      expect(d.all()).toBe('K4 K5');
      expect(d.history()).toEqual(['K1', 'K2', 'K3']);
    });
  });

  it.each(STYLES)(
    'queues the rest of a cleared book again, behind what was put next, in %s style',
    (style) => {
      const d = device(style);
      d.add('K');
      d.clear();
      d.add('e7', 'next');
      d.add('e8', 'end');
      const mine = randomUUID();
      d.went('K', 3, mine);
      expect(d.all()).toBe(style === 'spotify' ? 'K3 e7 e8 K4 K5' : 'K3 e7 K4 K5 e8');
      expect(d.queue.current?.itemId).toBe(mine);
    },
  );

  it('to a chapter of the same book queued again elsewhere is no seek', () => {
    const d = device('auralis');
    d.add('K');
    d.add('K', 'end');
    const second = d.queue.line[2]!;
    d.tell({ type: 'started', itemId: second.itemId, ref: ref('K'), chapter: 2 });
    expect(d.queue.current).toMatchObject({ itemId: second.itemId, group: second.group });
    expect(d.lists().join('')).toBe('K4 K5');
    d.chapter('K', 4);
    d.add('K', 'end');
    d.chapter('K', 5);
    expect(d.all()).toBe('K5 K1 K2 K3 K4 K5');
  });

  it('is a play when the book starts over, or music plays on', () => {
    const over = device('youtube', { place: () => 'finished' });
    over.chapter('K', 5);
    over.add('K');
    expect(over.all()).toBe('K1 K2 K3 K4 K5');
    expect(over.history()).toEqual(['K5']);
  });
});

describe('[M2.layers/a] a seek back over chapters', () => {
  it.each(STYLES)(
    'by Play on the chapter, or a player that went there, does as a position does, in %s style',
    (style) => {
      for (const by of ['play', 'went'] as const) {
        const d = device(style);
        d.chapter('K', 4);
        const { itemId } = d.queue.current!;
        d.add('e7', 'next');
        d.add('e8', 'end');
        if (by === 'play') d.chapter('K', 2);
        else d.went('K', 2, randomUUID());
        expect(d.all()).toBe(style === 'spotify' ? 'K2 e7 e8 K3 K4 K5' : 'K2 e7 K3 K4 K5 e8');
        expect(d.id('K4')).toBe(itemId);
        expect(d.history()).toEqual([]);
      }
    },
  );

  it('keeps what was put next right after what plays after a Back too', () => {
    const d = device('auralis');
    d.chapter('K', 3);
    d.steps(1);
    d.steps(1, 'back');
    d.add('e7', 'next');
    d.chapter('K', 1);
    expect(d.all()).toBe('K1 e7 K2 K3 K4 K5');
    expect(d.steps(5)).toEqual(['e7', 'K2', 'K3', 'K4', 'K5']);
  });
});
