/**
 * What a person does to queues that hold something in every list, in each queue style: shuffle, repeat,
 * clear, move, remove, jump, and Back and Forward.
 */
import { describe, expect, it } from 'vitest';
import type { GroupFrom, SessionValue } from '../store/listening.js';
import { add, addEntries, enterDigest, move, queued, setQueueStyle } from './engine.js';
import { name, player, ref, several, STYLES, what } from './fixtures/player.js';

type Player = ReturnType<typeof player>;
type Style = SessionValue['queueStyle'];
const album = (id: string): GroupFrom => ({ kind: 'album', ref: ref(id) });
const flags = (p: Player) =>
  Object.fromEntries(
    p.session.queues.music.groups.map(({ from, shuffled }) => [
      from?.kind === 'list' ? from.list : from?.ref.id,
      shuffled,
    ]),
  );
/** Which of `entries` the lists hold, in order. */
const only = (p: Player, of: RegExp) =>
  queued(p.session.queues.music)
    .map(name)
    .filter((entry) => of.test(entry!))
    .join(' ');

describe('[M2.layers/a] shuffle is kept with each album and list', () => {
  it.each(STYLES)(
    'goes in shuffled when it is played, and its switch is on, in %s style',
    (style) => {
      const p = player(style);
      p.play('B');
      expect(p.shuffled()).toBe(false);
      p.shuffle(true);
      expect(only(p, /B/)).toBe('B3 B2');

      p.play('C');
      expect(p.shuffled()).toBe(false);
      expect([p.playing(), only(p, /C/)]).toEqual(['C1', 'C2']);

      p.play('B');
      expect(p.shuffled()).toBe(true);
      expect([p.playing(), only(p, /B/).slice(0, 5)]).toEqual(['B1', 'B3 B2']);
      p.shuffle(false);
      expect(only(p, /B/).slice(0, 5)).toBe('B2 B3');
      expect(p.shuffled()).toBe(false);
      p.play('B');
      expect(only(p, /B/).slice(0, 5)).toBe('B2 B3');
    },
  );

  it.each(STYLES)('a playlist keeps its own, in %s style', (style) => {
    const p = player(style);
    p.play('P');
    p.shuffle(true);
    p.play('D');
    p.play('P');
    expect([p.shuffled(), only(p, /P/).slice(0, 14)]).toEqual([true, 'P3 P4 P5 P6 P2']);
  });

  it.each([
    ['youtube', 'next', ['B2 B3 B1 x', '', '']],
    ['youtube', 'last', ['x B2 B3 B1', '', '']],
    ['spotify', 'next', ['B2 B3 B1 x', '', '']],
    ['spotify', 'last', ['x B2 B3 B1', '', '']],
    ['auralis', 'next', ['x', '', 'B2 B3 B1']],
    ['auralis', 'last', ['x', '', 'B2 B3 B1']],
  ] as const)(
    'one put in is in its shuffled order from then on, not when it is reached: %s style, %s',
    (style, button, lists) => {
      const p = player(style);
      p.play('D');
      p.next('x');
      p.keep(album('B'), true);
      p[button]('B');
      expect(p.lists()).toEqual(lists);
      const shown = p.upcoming();
      expect(p.upcoming()).toEqual(shown);
      expect(p.steps(shown.length)).toEqual(shown);
    },
  );

  it.each(STYLES)(
    'said on another device, it changes the next play here, never what is queued, in %s style',
    (style) => {
      const p = player(style);
      p.play('A', 7);
      const { queues } = p.session;
      p.keep(album('A'), true);
      expect(p.session.queues).toEqual(queues);
      expect(p.shuffled()).toBe(false);
      p.play('A', 7);
      expect(p.shuffled()).toBe(true);
      expect(only(p, /A/).split(' ').slice(0, 9)).toEqual([
        'A2',
        'A3',
        'A4',
        'A5',
        'A6',
        'A8',
        'A9',
        'A10',
        'A1',
      ]);
    },
  );

  it.each([
    ['youtube', ['A9 A10 x t C1 C2 y A8', '', '']],
    ['spotify', ['t C1 C2 y x', 'A9 A10 A8', '']],
    ['auralis', ['x t', 'A9 A10 A8', 'C1 C2 y']],
  ] as const)('on, what it moves in %s style', (style, lists) => {
    const p = player(style);
    p.play('A', 7);
    if (style === 'auralis') {
      p.next('x');
      p.next('t');
      p.last('C');
    } else for (const thing of ['x', 't', 'C']) p.last(thing);
    p.last('y');
    p.shuffle(true);
    expect(p.lists()).toEqual(lists);
    p.shuffle(false);
    expect(p.lists()).toEqual(
      {
        youtube: ['A8 A9 A10 x t C1 C2 y', '', ''],
        spotify: ['x t C1 C2 y', 'A8 A9 A10', ''],
        auralis: ['x t', 'A8 A9 A10', 'C1 C2 y'],
      }[style],
    );
  });

  it('says of each whole thing whether it is shuffled, as it is', () => {
    const p = player('auralis');
    p.play('A', 7);
    p.keep(album('B'), true);
    p.last('B');
    p.last('C');
    p.shuffle(true);
    expect(flags(p)).toEqual({ A: true, B: true, C: false });
    p.shuffle(false);
    expect(flags(p)).toEqual({ A: false, B: true, C: false });
    expect(p.lists()[2]).toBe('B2 B3 B1 C1 C2');

    const q = player('youtube');
    q.play('A', 7);
    q.last('C');
    q.shuffle(true);
    expect(flags(q)).toEqual({ A: true, C: true });
    q.shuffle(false);
    expect(flags(q)).toEqual({ A: false, C: false });
  });

  it('Auralis style: a shuffled album lined up is switched off once it is played from', () => {
    const p = player('auralis');
    p.play('D');
    p.keep(album('B'), true);
    p.last('B');
    p.last('y');
    expect(p.shuffled()).toBe(false);
    p.steps(1);
    expect([p.playing(), p.shuffled(), ...p.lists()]).toEqual(['B2', true, '', 'B3 B1', 'y']);
    p.shuffle(false);
    expect(p.lists()).toEqual(['', 'B1 B3', 'y']);
  });

  it('Auralis style: several loose songs played at once shuffle, what was added staying put', () => {
    const p = player('auralis');
    p.next('v');
    p.play({
      kind: 'track',
      entries: ['s', 't', 'u', 'w'].map((id) => ({ ref: ref(id) })),
      from: null,
    });
    p.next('x');
    p.last('y');
    p.shuffle(true);
    expect(p.session.shuffle).toBe(true);
    expect(p.lists()).toEqual(['x', 'u w t', 'y']);
    p.last({ kind: 'track', entries: ['a', 'b', 'c'].map((id) => ({ ref: ref(id) })), from: null });
    expect(p.lists()[2]).toBe('y a b c');
  });

  it.each(STYLES)(
    'a shuffled album called over keeps its order, and its way back, in %s style',
    (style) => {
      const p = player(style);
      p.play('A', 9);
      p.play('e1');
      p.keep(album('B'), true);
      p.last('x');
      p.last('B');
      expect(p.steps(2)).toEqual(['x', 'B2']);
      expect(only(p, /B/)).toBe('B3 B1');
      p.shuffle(false);
      expect(queued(p.queue).map(name)).toEqual(['B1', 'B3', 'A9', 'A10']);
    },
  );

  it('Back does not flicker the switch, and a walk stays in front', () => {
    const p = player('auralis');
    p.keep(album('B'), true);
    p.play('A', 10);
    p.last('B');
    p.steps(2);
    p.steps(2, 'back');
    expect([p.playing(), p.shuffled()]).toEqual(['A10', true]);
    p.shuffle(false);
    expect(p.steps(3)).toEqual(['B2', 'B3', 'B1']);
  });

  it('songs and albums added at once: each album as it is kept, the songs in order', () => {
    const p = player('youtube');
    p.keep(album('B'), true);
    p.play('D');
    const parts = ['s', 'B', 't', 'C'].map(what);
    const together = {
      kind: 'album' as const,
      entries: parts.flatMap(({ entries }) => entries),
      from: null,
      parts,
    };
    p.last(together);
    expect(p.lists()[0]).toBe('s B2 B3 B1 t C1 C2');
    p.clear();
    p.change((s) => addEntries(s, together, 'now', p.deps, { start: 2 })!);
    // Asked to start on one of a shuffled album, it does; what came before the album is passed over.
    expect([p.playing(), p.lists()[0]]).toEqual(['B2', 'B3 B1 t C1 C2']);
    expect(p.history()).toEqual(['D1', 's skipped']);
  });
});

describe('[M2.layers/a] several songs or episodes added at once are one thing with no name', () => {
  const froms = (p: Player) => p.queue.groups.map(({ from }) => from);

  it.each([
    ['youtube', ['t u', '', ''], ['B2 B3', '', '']],
    ['spotify', ['', 't u', ''], ['', 'B2 B3 u', '']],
    ['auralis', ['', 't u', ''], ['', 'B2 B3', '']],
  ] as const)(
    'played, they are what the queue plays from, which an album played later is instead: %s style',
    (style, playing, after) => {
      const p = player(style);
      p.play(several('s t u'));
      expect([p.playing(), ...p.lists()]).toEqual(['s', ...playing]);
      expect(p.queue.context).toMatchObject({ from: null, group: p.queue.current!.group });
      p.steps(1);
      p.play('B');
      expect([p.playing(), ...p.lists()]).toEqual(['B1', ...after]);
    },
  );

  it.each([
    ['youtube', ['t', '', ''], ''],
    ['spotify', ['', 't B2 B3', ''], 't'],
    ['auralis', ['', 't', ''], ''],
  ] as const)(
    'played on an album, they take its place as another would, what was added staying: %s style',
    (style, lists, left) => {
      const p = player(style);
      p.play('B');
      p.play(several('s t'));
      expect(p.lists()).toEqual(lists);
      p.next('x');
      p.last('C');
      p.play(several('v w'));
      expect([only(p, /[xC]/), only(p, /t/)]).toEqual(['x C1 C2', left]);
    },
  );

  it.each([
    ['youtube', ['s t A10 x', '', ''], ['x s t', '', '']],
    ['spotify', ['s t x', 'A10', ''], ['x s t', 'A10', '']],
    ['auralis', ['x', 'A10', 's t'], ['x', 'A10', 's t']],
  ] as const)(
    'put next or last, they go where an album would, in %s style',
    (style, next, last) => {
      const p = player(style);
      p.play('A', 9);
      p[style === 'auralis' ? 'next' : 'last']('x');
      p.next(several('s t'));
      expect(p.lists()).toEqual(next);
      expect(froms(p)).toEqual([album('A'), null]);

      const q = player(style);
      q.play('A', 9);
      q.next('x');
      q.last(several('s t'));
      expect(q.lists()).toEqual(style === 'youtube' ? ['x A10 s t', '', ''] : last);
    },
  );

  it('reached in Auralis style, they are what it plays from', () => {
    const p = player('auralis');
    p.play('A', 10);
    p.last(several('s t'));
    p.last('y');
    p.steps(1);
    expect([p.playing(), ...p.lists()]).toEqual(['s', '', 't', 'y']);
    expect(p.queue.context!.from).toBeNull();
  });

  it.each(STYLES)('repeat goes round them, in %s style', (style) => {
    const p = player(style);
    p.play(several('s t'));
    p.repeat('queue');
    expect(p.steps(4)).toEqual(['t', 's', 't', 's']);
    if (style === 'youtube') return;
    p.next('x');
    expect(p.steps(5)).toEqual(['x', 't', 's', 't', 's']);
  });

  it.each(STYLES)('one song is a single thing still, as is one episode, in %s style', (style) => {
    const p = player(style);
    p.play('A', 9);
    p.play(several('s'));
    expect(only(p, /A/)).toBe('A10');
    expect(p.queue.current!.group).toBeUndefined();
    p.play('K', 4);
    p.play('e1');
    expect(p.queue.current!.group).toBeUndefined();
    expect(p.lists().join('')).toBe('K4 K5');
  });

  it.each(STYLES)('episodes too, in the spoken queue, in %s style', (style) => {
    const p = player(style);
    p.play(several('e1 e2 e3'));
    expect(p.queue.context).toMatchObject({ from: null });
    p.last('e9');
    p.play('M');
    const rest = p.lists().filter((list) => list !== '');
    expect(rest).toEqual(
      { youtube: ['M2 M3 e9'], spotify: ['e9', 'M2 M3 e1 e2 e3'], auralis: ['M2 M3', 'e9'] }[style],
    );
  });

  it.each(STYLES)(
    'they are shuffled as the session is, whatever an album is kept as, in %s style',
    (style) => {
      const p = player(style);
      p.play('B');
      p.shuffle(true);
      p.play(several('s t u'));
      expect([p.shuffled(), only(p, /[tu]/)]).toEqual([false, 't u']);
      // It is the session's own switch, kept for the next such songs and no album.
      p.shuffle(true);
      expect([p.session.shuffle, only(p, /[tu]/)]).toEqual([true, 'u t']);
      p.play('C');
      expect(p.shuffled()).toBe(false);
      // What a person puts in keeps its order, but for the end of the one or two lists of the older styles.
      p.last(several('v w x'));
      expect(only(p, /[vwx]/)).toBe(style === 'auralis' ? 'v w x' : 'w x v');
      p.clear();
      p.next(several('v w x'));
      expect(only(p, /[vwx]/)).toBe('v w x');
      p.play(several('v w x'));
      expect([p.shuffled(), p.playing()]).toEqual([true, 'v']);
      p.shuffle(false);
      expect(p.session.shuffle).toBe(false);
    },
  );

  it('one of them taken out by hand comes round no more', () => {
    const p = player('auralis');
    p.play(several('s t u'));
    p.remove('t');
    expect(p.queue.groups[0]!.out).toEqual([{ ref: ref('t') }]);
  });

  it('a playlist’s edit, or its deletion, is nothing to them', () => {
    const p = player('auralis');
    p.play(several('P1 P2 P3'));
    p.last('P');
    p.edit('P3 P2');
    expect(p.lists()).toEqual(['', 'P2 P3', 'P3 P2']);
    p.forget();
    expect(p.queue.context!.from).toBeNull();
  });
});

describe('[M2.layers/a] Play on a whole thing in YouTube Music style takes the place of what was played from', () => {
  const list = (p: Player) => p.lists()[0];

  it('the same album from another song is there once', () => {
    const p = player('youtube');
    p.play('A', 3);
    p.play('A', 7);
    expect([p.playing(), list(p)]).toEqual(['A7', 'A8 A9 A10']);
  });

  it('what was added stays, behind the rest of the new one: single songs, and albums not reached', () => {
    const p = player('youtube');
    p.play('A', 9);
    p.last('x');
    p.last('C');
    p.last(several('v w'));
    p.next('D');
    p.next('t');
    p.play('B');
    expect(list(p)).toBe('B2 B3 t D1 x C1 C2 v w');
  });

  it('an album that was put last is played from once it is reached', () => {
    const p = player('youtube');
    p.play('D');
    p.last('B');
    p.last('x');
    p.steps(1);
    // A single song takes nothing’s place.
    p.play('s');
    expect(list(p)).toBe('B2 B3 x');
    p.play('C');
    expect(list(p)).toBe('C2 x');
  });

  it('so is one put next, and the album it was put into gives way with it', () => {
    const p = player('youtube');
    p.play('A', 9);
    p.next('B');
    p.steps(1);
    p.play('C');
    expect(list(p)).toBe('C2');
  });

  it('of an album being played, a song moved to before one put next goes too', () => {
    const p = player('youtube');
    p.play('D');
    p.last('B');
    p.steps(1);
    p.next('x');
    p.move('B3', 'x');
    expect(list(p)).toBe('B3 x B2');
    p.play('C');
    expect(list(p)).toBe('C2 x');
  });

  it('an album a jump went into gives way, a list further on stays', () => {
    const p = player('youtube');
    p.play('A', 9);
    p.last('B');
    p.last('P');
    p.jump('B2');
    p.play('C');
    expect(list(p)).toBe('C2 P1 P2 P3 P4 P5 P6');
  });

  it('a song moved out of the album stays, and one left of an album not reached', () => {
    const p = player('youtube');
    p.play('A', 7);
    p.last('x');
    p.last('y');
    p.move('A9', 'y');
    p.next('B');
    p.move('B1', 'A8');
    p.remove('B2', 'B3');
    p.play('C');
    expect(list(p)).toBe('C2 B1 x A9 y');
  });

  it('what repeat brought round goes, what is still to play stays', () => {
    const p = player('youtube');
    p.play('B');
    p.last('x');
    p.last('y');
    p.repeat('queue');
    p.steps(3);
    expect([p.playing(), list(p)]).toEqual(['x', 'y B1 B2 B3']);
    p.play('C');
    expect(list(p)).toBe('C2 y');
  });

  it('after a Back, what was played stays where it was played', () => {
    const p = player('youtube');
    p.play('B');
    p.steps(2);
    p.steps(1, 'back');
    p.next('x');
    p.play('C');
    expect(list(p)).toBe('C2 x');
    expect(p.history()).toEqual(['B1', 'B2', 'B3']);
    expect(p.steps(2, 'back')).toEqual(['B3', 'B2']);
  });

  it('a book gives way to a book, its paused chapter with it, and a paused episode stays', () => {
    const p = player('youtube');
    p.play('K', 3);
    p.play('s');
    p.next('e1');
    expect(p.lists('spoken')[0]).toBe('e1 K3 K4 K5');
    p.play('M');
    expect(list(p)).toBe('M2 M3 e1');

    const q = player('youtube');
    q.play('e5');
    q.play('s');
    q.next('e1');
    q.play('M');
    expect(list(q)).toBe('M2 M3 e1 e5');
  });

  it.each(['next', 'last'] as const)(
    'a Play %s that starts at once, as nothing plays, takes the place of nothing',
    (how) => {
      const p = player('youtube');
      p.play('B');
      p.play('e1');
      p.steps(1);
      expect(p.playing()).toBeNull();
      p[how]('C');
      expect([p.playing(), list(p)]).toEqual(['C1', 'C2 B2 B3']);
    },
  );

  it('Auralis style: only what is played from gives way, not another thing begun before', () => {
    // An album begun, gone back from, and the style changed: the rest of it plays right after.
    const p = player('youtube');
    p.play('A', 9);
    p.next('B');
    p.steps(1);
    p.steps(1, 'back');
    p.change((s) => setQueueStyle(s, 'auralis'));
    expect([p.playing(), ...p.lists()]).toEqual(['A9', 'B1 B2 B3', 'A10', '']);
    p.play('C');
    expect([p.playing(), ...p.lists()]).toEqual(['C1', 'B2 B3', 'C2', '']);

    // A book paused, and lined up by one put next over it.
    const q = player('auralis');
    q.play('K', 3);
    q.play('s');
    q.next('M');
    expect(q.steps(1)).toEqual(['M1']);
    q.play(several('e1 e2'));
    expect(q.lists()).toEqual(['', 'e2', 'K3 K4 K5']);
  });

  it('music gives way to nothing in the other queue', () => {
    const p = player('youtube');
    p.play('A', 8);
    p.play('K', 3);
    expect(p.lists('music')[0]).toBe('A9 A10');
    p.play('B');
    expect([list(p), p.lists('spoken')[0]]).toEqual(['B2 B3', 'K4 K5']);
  });

  it('after a pick of autoplay’s, only what was added is left', () => {
    const p = player('youtube', () => ({ ref: ref('mix') }));
    p.play('D');
    expect(p.steps(1)).toEqual(['mix']);
    p.last('x');
    p.play('B');
    expect(list(p)).toBe('B2 B3 x');
  });

  it('a player that says nothing of a list loses nothing by it', () => {
    const p = player('youtube');
    p.play('A', 9);
    p.last('x');
    p.change((s) => add(s, ref('B'), 'now', p.deps, { keeps: true })!);
    expect(list(p)).toBe('B2 B3 A10 x');
    // Told of one, both were played from.
    p.play('C');
    expect(list(p)).toBe('C2 x');

    const q = player('auralis');
    q.play('A', 9);
    q.change((s) => add(s, ref('B'), 'now', q.deps, { keeps: true })!);
    expect(q.lists()).toEqual(['', 'B2 B3', '']);
  });
});

describe('[M2.layers/a] repeat brings back what is being played from', () => {
  it.each([
    ['youtube', ['A10', 'x', 'y', 'C1', 'C2', 'A9', 'A10', 'x', 'y']],
    ['spotify', ['x', 'y', 'C1', 'C2', 'A10', 'A9', 'A10', 'A9', 'A10']],
    ['auralis', ['x', 'A10', 'A9', 'A10', 'A9', 'A10', 'A9', 'A10', 'A9']],
  ] as const)('%s style', (style, plays) => {
    const p = player(style, () => ({ ref: ref('mix') }));
    p.play('e1');
    p.play('A', 9);
    p[style === 'auralis' ? 'next' : 'last']('x');
    p.last('y');
    p.last('C');
    p.last('e7');
    p.repeat('queue');
    expect(p.steps(9)).toEqual(plays);
    // Off, what is lined up and what waits in the other queue are reached again.
    p.repeat('off');
    const rest = p.steps(8);
    expect(rest).toContain('e7');
    if (style === 'auralis') expect(rest.slice(0, 4)).toEqual(['y', 'C1', 'C2', 'e7']);
  });

  it.each(STYLES)('puts each back with its group, in %s style', (style) => {
    const p = player(style);
    p.play('B', 2);
    p.repeat('queue');
    p.steps(1);
    const [back] = queued(p.queue);
    expect(back).toMatchObject({ group: p.queue.current!.group, again: 1 });
    expect(back?.asked).toBeUndefined();
  });

  it.each(['spotify', 'auralis'] as const)(
    'turned on late, puts back what played of it and no more, in %s style',
    (style) => {
      const p = player(style);
      p.play('C');
      p.play('A', 7);
      p.next('x');
      p.steps(2);
      p.play('s');
      p.steps(1);
      expect(p.playing()).toBe('A9');
      p.repeat('queue');
      expect(p.lists()[1]).toBe(style === 'spotify' ? 'A10 A7 A8 C2' : 'A10 A7 A8');
      p.repeat('off');
      expect(p.lists()[1]).toBe(style === 'spotify' ? 'A10 C2' : 'A10');
    },
  );

  it('Auralis style: with nothing to play from, goes round your queue and not what is lined up', () => {
    const p = player('auralis');
    p.play('s');
    p.last('y');
    p.repeat('queue');
    expect(p.steps(2)).toEqual(['s', 's']);
    p.next('t');
    expect(p.steps(3)).toEqual(['t', 's', 't']);
    expect(p.lists()).toEqual(['s', '', 'y']);
  });

  it.each(['spotify', 'auralis'] as const)(
    'an album played now leaves behind what went round before it, in %s style',
    (style) => {
      const p = player(style);
      p.play('s');
      p.repeat('queue');
      p.next('t');
      p.steps(2);
      p.next('x');
      p.play('C');
      expect(p.steps(4)).toEqual(['x', 'C2', 'C1', 'C2']);
    },
  );

  it('Auralis style: goes round the lined-up album once that is played from', () => {
    const p = player('auralis');
    p.play('A', 10);
    p.last('C');
    p.last('y');
    p.steps(1);
    p.repeat('queue');
    expect(p.steps(4)).toEqual(['C2', 'C1', 'C2', 'C1']);
  });

  it('Spotify style: goes round an album from your queue once nothing else is left to play from', () => {
    const p = player('spotify');
    p.play('D');
    p.last('C');
    p.last('y');
    p.steps(1);
    p.repeat('queue');
    expect(p.steps(5)).toEqual(['C2', 'y', 'C1', 'C2', 'C1']);
  });

  it.each(STYLES)(
    'a jump into a lined-up album leaves the old round behind, in %s style',
    (style) => {
      const p = player(style);
      p.play('A', 9);
      p.last('C');
      p.repeat('queue');
      p.jump('C2');
      const passed = style === 'spotify' ? ['C1 skipped'] : ['A10 skipped', 'C1 skipped'];
      expect(p.history()).toEqual(['A9', ...passed]);
      expect(p.steps(4)).toEqual(
        {
          youtube: ['A9', 'A10', 'C1', 'C2'],
          spotify: ['A10', 'A9', 'A10', 'A9'],
          auralis: ['C1', 'C2', 'C1', 'C2'],
        }[style],
      );
    },
  );

  it.each(STYLES)('a replay comes round again with its album, in %s style', (style) => {
    const p = player(style);
    p.play('B');
    p.steps(2);
    p.repeat('queue');
    p.steps(2, 'back');
    expect(p.playing()).toBe('B1');
    expect(p.steps(6)).toEqual(['B2', 'B3', 'B1', 'B2', 'B3', 'B1']);
  });

  it.each(['spotify', 'auralis'] as const)(
    'cleared, only what plays is left to go round, in %s style',
    (style) => {
      const p = player(style);
      p.play('B');
      p.repeat('queue');
      p.clear();
      p.next('x');
      expect(p.steps(3)).toEqual(['x', 'B1', 'x']);
    },
  );
});

describe('[M2.layers/a] Clear', () => {
  it.each(STYLES)(
    'empties all that follows, what plays staying at its place, in %s style',
    (style) => {
      const p = player(style);
      p.play('A', 7);
      p.next('x');
      p.next('B');
      p.last('y');
      p.clear();
      expect([p.playing(), ...p.lists()]).toEqual(['A7', '', '', '']);
      expect(p.queue.context).toBeNull();
      expect(p.steps(1)).toEqual([null]);
    },
  );

  /** K3 paused a minute in, e1 put next there, then A plays. */
  const pausedBook = (style: Style) => {
    const p = player(style);
    p.play('K', 3);
    p.next('e1');
    p.change((s) => {
      const spoken = { ...s.queues.spoken, position: { ms: 60_000, takenAt: 5 } };
      return { ...s, queues: { ...s.queues, spoken } };
    });
    p.play('A', 9);
    return p;
  };

  it.each(STYLES)(
    'of the paused queue keeps the item paused there, though something was put next ahead of it, in %s style',
    (style) => {
      for (const thing of ['e7', 'M']) {
        const p = pausedBook(style);
        p.next(thing);
        expect(p.session.queues.spoken.current).toBeNull();
        p.clear('spoken');
        const { current, position } = p.session.queues.spoken;
        expect([name(current), position?.ms]).toEqual(['K3', 60_000]);
        expect(p.lists('spoken')).toEqual(['', '', '']);
        expect(p.steps(2)).toEqual(['A10', null]);
      }
    },
  );

  it('keeps it too where it waits lined up behind a book that played', () => {
    const p = pausedBook('auralis');
    p.next('M');
    p.steps(1);
    p.next('s');
    p.steps(1);
    p.next('e7');
    p.clear('spoken');
    expect(name(p.session.queues.spoken.current)).toBe('K3');
  });

  it.each(STYLES)('as moving it back to the front there does, in %s style', (style) => {
    const p = pausedBook(style);
    p.next('e7');
    p.move('K3', 'e7');
    const { current, position } = p.session.queues.spoken;
    expect([name(current), position?.ms]).toEqual(['K3', 60_000]);
  });

  it('leaves a podcast that keeps going', () => {
    const p = player('auralis');
    p.play('e1');
    const going = { kind: 'show' as const, ref: ref('show') };
    p.change((s) => {
      const spoken = { ...s.queues.spoken, going };
      return { ...s, queues: { ...s.queues, spoken } };
    });
    p.last('K');
    p.clear();
    expect(p.queue.going).toEqual(going);
  });
});

describe('[M2.layers/a] a move', () => {
  /** A9 plays: x and t right after it, A10 from the album, B and y lined up. */
  const full = () => {
    const p = player('auralis');
    p.play('A', 9);
    p.next('x');
    p.next('t');
    p.next('B');
    p.last('y');
    return p;
  };
  const item = (p: Player, entry: string) => queued(p.queue).find((i) => name(i) === entry)!;

  it.each([
    ['x', 'A10', ['t', 'x A10', 'B1 B2 B3 y']],
    ['x', 'B1', ['t', 'A10', 'x B1 B2 B3 y']],
    ['A10', 'x', ['A10 x t', '', 'B1 B2 B3 y']],
    ['y', 't', ['x y t', 'A10', 'B1 B2 B3']],
    ['y', 'A10', ['x t', 'y A10', 'B1 B2 B3']],
    ['B2', 'x', ['B2 x t', 'A10', 'B1 B3 y']],
    ['x', null, ['t', 'A10', 'B1 B2 B3 y x']],
    ['y', null, ['x t', 'A10', 'B1 B2 B3 y']],
  ] as const)(
    'Auralis style: %s before %s joins the list it is dropped in',
    (entry, before, lists) => {
      const p = full();
      p.move(entry, before);
      expect(p.lists()).toEqual(lists);
      expect(p.steps(7)).toEqual(lists.join(' ').split(' ').filter(Boolean));
    },
  );

  it.each([
    ['x', null, ['t', 'A10 x', '']],
    ['A10', 'x', ['A10 x t', '', '']],
  ] as const)('Spotify style: %s before %s', (entry, before, lists) => {
    const p = player('spotify');
    p.play('A', 9);
    p.last('x');
    p.last('t');
    p.move(entry, before);
    expect(p.lists()).toEqual(lists);
  });

  it('to the end, when the last list holds it alone, leaves it there', () => {
    const p = player('auralis');
    p.play('A', 9);
    p.last('y');
    p.move('y', null);
    expect(p.lists()).toEqual(['', 'A10', 'y']);
    p.remove('y');
    p.next('x');
    p.move('x', null);
    expect(p.lists()).toEqual(['', 'A10 x', '']);
  });

  it('keeps its place and its replay across lists', () => {
    const p = full();
    p.steps(1);
    p.steps(1, 'back');
    p.change((s) => {
      const t = structuredClone(s);
      t.queues.music.user[0]!.position = { ms: 7000, takenAt: 5 };
      t.queues.music.user[0]!.heard = { seconds: 7, toldAt: 5, playId: null };
      return t;
    });
    p.move('x', 'A10');
    expect(p.queue.context!.items[0]).toMatchObject({
      position: { ms: 7000 },
      heard: { seconds: 7 },
    });

    const q = full();
    q.steps(2);
    q.steps(2, 'back');
    const seq = item(q, 'x').replayOf;
    expect(seq).toBeDefined();
    q.move('x', 'B1');
    expect(item(q, 'x')).toMatchObject({ replayOf: seq });
    expect(item(q, 'x').walk).toBeUndefined();
    // Its walk over, it is an entry like any other.
    q.play('C');
    expect(item(q, 'x').replayOf).toBeUndefined();
  });

  it.each([
    ['a chapter among its own stays one of them', 'B3', 'B2', true],
    ['one dropped first of its own', 'B2', 'B1', true],
    ['one dropped past them is a single thing', 'B2', 'y', true],
    ['one dropped at the end', 'B2', null, false],
    ['one dropped in another list', 'B2', 'A10', false],
  ] as const)('%s', (_, entry, before, stays) => {
    const p = full();
    p.last('u');
    p.move(entry, before);
    expect(item(p, entry).group !== undefined).toBe(stays);
  });

  it('what is dropped into an album plays there, and outlives a Play that replaces it', () => {
    const p = player('auralis');
    p.play('A', 8);
    p.last('y');
    p.last('B');
    p.move('y', 'A10');
    p.play('C');
    expect(p.lists()).toEqual(['y', 'C2', 'B1 B2 B3']);

    p.move('y', 'B2');
    p.play('D');
    expect(p.steps(2)).toEqual(['B1', 'y']);
    expect(p.lists()).toEqual(['', 'B2 B3', '']);
  });

  it('is asked for as what it is dropped before: a later Play next stays behind it', () => {
    const p = full();
    p.move('y', 'x');
    p.next('u');
    expect(p.lists()[0]).toBe('y x t u');
    p.move('u', 'B1');
    p.next('C');
    expect(p.lists()[2]).toBe('u B1 B2 B3 C1 C2');
  });

  it.each(STYLES)(
    'into Back’s walk plays where it is dropped, and out of it no longer leads there, in %s style',
    (style) => {
      const p = player(style);
      p.play('A', 7);
      p.last('y');
      p.steps(2);
      p.steps(2, 'back');
      p.move('y', 'A9');
      expect(p.steps(3)).toEqual(['A8', 'y', 'A9']);

      const q = player(style);
      q.play('A', 7);
      q.steps(1);
      q.steps(1, 'back');
      q.move('A8', 'A10');
      q.last('e7');
      expect(q.steps(5)).toEqual(['A9', 'A8', 'A10', 'e7', null]);
    },
  );

  it('into a walk over both queues, plays between the two', () => {
    const p = player('auralis');
    p.play('s');
    p.steps(1);
    p.play('e1');
    p.steps(1);
    p.play('t');
    p.steps(2, 'back');
    p.last('y');
    p.move('y', 't');
    expect(p.steps(3)).toEqual(['e1', 'y', 't']);

    // One of the walk moved on in it goes by where it stands too.
    const q = player('auralis');
    for (const thing of ['s', 'x', 'e1', 't']) {
      q.play(thing);
      if (thing !== 't') q.steps(1);
    }
    q.steps(3, 'back');
    q.move('x', 't');
    expect(q.steps(3)).toEqual(['e1', 'x', 't']);
  });

  it('dropped among what waits to be called over, is called over with it', () => {
    const p = player('auralis');
    p.play('K', 5);
    p.last('e1');
    p.play('D');
    p.last('e7');
    p.last('e8');
    p.move('e1', 'e8');
    expect(p.steps(4)).toEqual(['e7', 'e1', 'e8', 'K5']);
  });
});

describe('[M2.layers/a] what is taken out', () => {
  it.each(STYLES)('stays out of the next round, in %s style', (style) => {
    const p = player(style);
    p.play('B');
    p.repeat('queue');
    p.remove('B2');
    expect(p.steps(4)).toEqual(['B3', 'B1', 'B3', 'B1']);
  });

  it.each(STYLES)(
    'stays out though it played, when repeat goes off and on or Back replays it, in %s style',
    (style) => {
      const p = player(style);
      p.play('B');
      p.repeat('queue');
      p.steps(1);
      p.remove('B1');
      p.repeat('off');
      p.repeat('queue');
      expect(p.steps(3)).toEqual(['B3', 'B2', 'B3']);

      const q = player(style);
      q.play('B');
      q.repeat('queue');
      q.steps(1);
      q.remove('B1');
      q.steps(1, 'back');
      expect(q.steps(4)).toEqual(['B2', 'B3', 'B2', 'B3']);
      // Played anew, the album is whole.
      q.repeat('off');
      q.clear();
      q.play('B');
      q.repeat('queue');
      expect(q.steps(3)).toEqual(['B2', 'B3', 'B1']);
    },
  );
});

describe('[M2.layers/a] a jump', () => {
  it.each(STYLES)('skips all before it, across the lists, in %s style', (style) => {
    const p = player(style);
    p.play('A', 9);
    p.next('x');
    p.last('B');
    p.last('y');
    const before = queued(p.queue).map(name);
    p.jump('B2');
    const at = before.indexOf('B2');
    expect(p.history()).toEqual(['A9', ...before.slice(0, at).map((entry) => `${entry} skipped`)]);
    expect(queued(p.queue).map(name)).toEqual(before.slice(at + 1));
    if (style === 'auralis') expect(p.lists()).toEqual(['', 'B3', 'y']);
  });
});

describe('[M2.layers/a] Back and Forward over both queues', () => {
  /** Both queues with something in every list the style has, K3 paused at its place, e0 played there. */
  const full = (style: Style) => {
    const p = player(style);
    p.play('e0');
    p.play('K', 3);
    p.next('e1');
    p.last('M');
    p.change((s) => {
      const spoken = { ...s.queues.spoken, position: { ms: 60_000, takenAt: 5 } };
      return { ...s, queues: { ...s.queues, spoken } };
    });
    p.play('A', 7);
    p.next('x');
    p.next('t');
    p.last('B');
    p.last('y');
    p.steps(2);
    return p;
  };

  /** What a paused item follows is worked out when it plays again, so it says nothing till then. */
  const asIs = (s: SessionValue) => {
    const same = structuredClone(s);
    delete same.queues[s.active === 'music' ? 'spoken' : 'music'].current?.after;
    return same;
  };

  it.each(STYLES)('puts every entry back in its own list, in %s style', (style) => {
    const p = full(style);
    const was = p.session;
    const [first, second] = style === 'auralis' ? ['x', 't'] : ['t', 'x'];
    expect(p.steps(3, 'back')).toEqual([first, 'A7', 'e0']);
    expect(p.session.history).toEqual(was.history);
    expect(p.steps(3)).toEqual(['A7', first, second]);
    expect(asIs(p.session)).toEqual(asIs(was));
  });

  it.each(['spotify', 'auralis'] as const)(
    'ended by the switch, what was walked is back in the album’s list, in %s style',
    (style) => {
      const p = player(style);
      p.play('A', 7);
      p.last('y');
      p.steps(2);
      p.steps(2, 'back');
      p.play('e1');
      const rest = style === 'spotify' ? ['y', 'A8 A9 A10', ''] : ['', 'A8 A9 A10', 'y'];
      expect([name(p.session.queues.music.current), ...p.lists('music')]).toEqual(['A7', ...rest]);
    },
  );

  it.each(STYLES)(
    'calls over what was put last in the other queue on the way, in %s style',
    (style) => {
      const p = player(style);
      p.play('e1');
      p.steps(1);
      p.play('A', 9);
      p.steps(1, 'back');
      expect(p.playing()).toBe('e1');
      p.last('e7');
      p.last('s');
      const rest = style === 'spotify' ? ['s', 'A10'] : ['A10', 's'];
      expect(p.steps(5)).toEqual(['A9', ...rest, 'e7', null]);
    },
  );

  it.each(STYLES)(
    'one called over that then plays is paused like any other, in %s style',
    (style) => {
      const p = player(style);
      p.play('s');
      p.steps(1);
      p.play('e1');
      p.last('y');
      p.steps(1, 'back');
      p.jump('y');
      p.play('e2');
      p.last('u');
      expect(p.steps(3)).toEqual(['e1', 'u', 'y']);
    },
  );

  it.each(STYLES)('the switch is that of the album Back returns to, in %s style', (style) => {
    const p = player(style);
    p.play('C');
    p.keep(album('B'), true);
    p.next('B');
    p.steps(2);
    if (style === 'auralis') p.steps(1);
    expect(p.shuffled()).toBe(true);
    p.steps(1, 'back');
    expect([p.playing(), p.shuffled()]).toEqual(['B2', true]);
  });

  it('what was put last where the walk began plays in its place once Forward is back there', () => {
    const p = player('auralis');
    p.play('e1');
    p.steps(1);
    p.play('A', 9);
    p.steps(1, 'back');
    p.last('s');
    p.steps(1);
    p.play('e2');
    expect(p.steps(1)).toEqual([null]);
  });

  it.each(STYLES)(
    'what was put next in the other queue on the way still plays next once Play ends it, in %s style',
    (style) => {
      const p = player(style);
      p.play('e1');
      p.steps(1);
      p.play('A', 7);
      p.steps(1);
      p.steps(1, 'back');
      p.next('e7');
      p.play('D');
      expect(p.session.switchAfterCurrent).toBe('spoken');
      expect(p.steps(1)).toEqual(['e7']);

      // The other way round, the item Back left waits right behind it.
      const q = player(style);
      q.play('e1');
      q.steps(1);
      q.play('A', 9);
      q.steps(1, 'back');
      q.next('s');
      q.play('e2');
      expect(q.steps(3)).toEqual(['s', 'A9', 'A10']);
    },
  );

  it('a digest’s own queue takes part as any', () => {
    const p = full('auralis');
    p.change((s) =>
      enterDigest(s, 'd', [{ ref: ref('e8') }, { ref: ref('e9') }], undefined, p.deps)!,
    );
    p.steps(1);
    const was = p.session;
    p.steps(3, 'back');
    p.steps(3);
    expect(asIs(p.session)).toEqual(asIs(was));
  });
});

describe('[M2.layers/a] any run of commands', () => {
  /** A fixed run of chance from `seed`, from 0 up to 1. */
  const chance = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
  const QUEUES = ['music', 'spoken'] as const;
  const THINGS = ['s', 't', 'x', 'B', 'C', 'P', 'e1', 'e2', 'K', 'M'];

  it.each(STYLES)(
    'loses nothing, doubles nothing, leaves what plays alone and shows what plays next truly, in %s style',
    (style) => {
      for (let seed = 1; seed <= 25; seed += 1) {
        const random = chance(seed);
        const p = player(style, () => null, random);
        const pick = <T>(from: readonly T[]): T => from[Math.floor(random() * from.length)]!;
        /** The ids `s` holds; `once`, but for those only repeat brought back. */
        const ids = (s: SessionValue, once = false) =>
          QUEUES.flatMap((q) =>
            [s.queues[q].current, ...queued(s.queues[q])].flatMap((i) =>
              i && !(once && i.again) ? [i.itemId] : [],
            ),
          );
        const line = () => QUEUES.flatMap((q) => queued(p.session.queues[q]).map(name));
        const quiet: [string, () => unknown][] = [
          ['next', () => p.next(pick(THINGS))],
          ['last', () => p.last(pick(THINGS))],
          [
            'move',
            () => {
              const queue = pick(QUEUES.filter((q) => queued(p.session.queues[q]).length > 0));
              const [entry, before] = [0, 1].map(
                () => pick(queued(p.session.queues[queue])).itemId,
              );
              p.change((s) => move(s, entry!, random() < 0.3 ? null : before!)!);
            },
          ],
          ['shuffle', () => p.shuffle(random() < 0.5)],
          ['repeat', () => p.repeat(pick(['queue', 'one']))],
          ['style', () => p.change((s) => setQueueStyle(setQueueStyle(s, pick(STYLES)), style))],
        ];
        const loud: (() => unknown)[] = [
          () => p.play(pick(THINGS)),
          () => p.steps(1 + Math.floor(random() * 3)),
          () => p.steps(1 + Math.floor(random() * 3), 'back'),
          () => p.jump(pick(line())!),
          () => p.switchTo(pick(QUEUES)),
          () => p.remove(pick(line())!),
          () => p.clear(pick(QUEUES)),
        ];
        const done: string[] = [];
        for (let n = 0; n < 16; n += 1) {
          const { session } = p;
          const plays = session.queues[session.active].current;
          if (plays === null || random() < 0.5) {
            if (plays === null || line().length === 0) p.play(pick(THINGS));
            else pick(loud)();
            done.push('loud');
          } else {
            const [what, change] = pick(quiet);
            if (what === 'move' && line().length === 0) continue;
            change();
            done.push(what);
            const at = `seed ${seed}: ${done.join(', ')}`;
            expect(p.session.active, at).toBe(session.active);
            expect(p.queue.current, at).toEqual(plays);
            expect(ids(p.session), at).toEqual(expect.arrayContaining(ids(session, true)));
          }
          const at = `seed ${seed}: ${done.join(', ')}`;
          const all = ids(p.session);
          expect(new Set(all).size, at).toBe(all.length);
        }
        const at = `seed ${seed}: ${done.join(', ')}`;
        const shown = p.upcoming();
        expect(p.upcoming(), at).toEqual(shown);
        expect(p.steps(shown.length), at).toEqual(shown.map((entry) => entry.replace('> ', '')));
      }
    },
  );
});
