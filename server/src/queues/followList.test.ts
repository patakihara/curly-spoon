/**
 * What an edit of a playlist does to the queues playing from it, in each queue style: playlist P holds
 * P1 to P6, and `edit` says what it holds from then on.
 */
import { describe, expect, it } from 'vitest';
import type { SessionItem, SessionValue } from '../store/listening.js';
import { enterDigest, jump, queued, resumeSaved, setQueueStyle } from './engine.js';
import { name, player, ref, STYLES } from './fixtures/player.js';
import { followList, forgetList } from './followList.js';

type Player = ReturnType<typeof player>;
type Style = SessionValue['queueStyle'];
/** What `queue` holds after its current item, in order. */
const rest = (p: Player, queue = p.session.active) =>
  queued(p.session.queues[queue]).map(name).join(' ');
const entry = (p: Player, song: string): SessionItem =>
  queued(p.session.queues.music).find((item) => name(item) === song)!;
/** Spotify style plays all a person added before what it plays from. */
const addedFirst = (style: Style, own: string, added: string) =>
  style === 'spotify' ? `${added} ${own}` : `${own} ${added}`;
/** P is what plays, on its `at`th song. */
const playing = (style: Style, at = 1) => {
  const p = player(style);
  p.play('P');
  p.steps(at - 1);
  return p;
};

describe.each(STYLES)('[M2.layers/e] a playlist edited while it plays, in %s style', (style) => {
  it('loses what was removed', () => {
    const p = playing(style, 2);
    expect(p.edit('P1 P2 P3 P5 P6')).toBe(true);
    expect([p.playing(), rest(p)]).toEqual(['P2', 'P3 P5 P6']);
  });

  it('gets what was added after the song it follows, at the end too', () => {
    const p = playing(style, 2);
    p.edit('P1 P2 P3 P4 n P5 P6 m');
    expect(rest(p)).toBe('P3 P4 n P5 P6 m');
    expect(p.steps(7)).toEqual(['P3', 'P4', 'n', 'P5', 'P6', 'm', null]);
  });

  it('plays next what was added after a song that has played, or is playing, in its order', () => {
    const p = playing(style, 3);
    p.edit('P1 k l P2 m P3 n P4 P5 P6');
    expect(rest(p)).toBe('k l m n P4 P5 P6');
  });

  it('gets what was added to its end while its last song plays, where the rest of it would be', () => {
    const p = playing(style, 6);
    p.next('x');
    p.last('y');
    p.edit('P1 P2 P3 P4 P5 P6 n m');
    expect(rest(p)).toBe(style === 'spotify' ? 'x y n m' : 'x n m y');
  });

  it('follows the new order, the song that plays and those played apart', () => {
    const p = playing(style, 2);
    p.edit('P6 P5 P2 P1 P4 P3');
    expect([p.playing(), rest(p)]).toEqual(['P2', 'P6 P5 P4 P3']);
  });

  it('takes a removal, a move and an addition at once', () => {
    const p = playing(style);
    p.edit('P6 n P1 P4 m P2');
    expect(rest(p)).toBe('P6 n P4 m P2');
  });

  it('is replaced whole while it still plays', () => {
    const p = playing(style, 2);
    p.next('x');
    p.edit('k l m');
    expect([p.playing(), rest(p)]).toEqual(['P2', 'x k l m']);
  });

  it('keeps the song that plays when it is removed, and goes on as the playlist does', () => {
    const p = playing(style, 3);
    p.edit('P1 P2 n P4 P5 P6');
    expect([p.playing(), rest(p)]).toEqual(['P3', 'n P4 P5 P6']);
    expect(p.steps(2)).toEqual(['n', 'P4']);
  });

  it('says nothing changed, for songs played already or a song never queued', () => {
    const p = player(style);
    p.play('P', 4);
    p.steps(1);
    const before = p.session;
    expect(p.edit('P1 P3 P4 P5 P6')).toBe(false);
    expect(p.edit('P3 P1 P4 P5 P6')).toBe(false);
    expect(p.edit('P3 P1 P5 P6')).toBe(false);
    expect(p.edit('P3 P1 P5 P6')).toBe(false);
    expect(p.session).toBe(before);
  });

  it('played from its fourth song, is given none of those before it, however they move', () => {
    const p = player(style);
    p.play('P', 4);
    p.edit('P4 P1 P5 P2 P6 P3 n');
    expect(rest(p)).toBe('P5 P6 n');
  });

  it('is not given again what played or was passed over, when it is put back in the playlist', () => {
    const p = playing(style);
    p.change((s, d) => jump(s, p.id('P4'), d)!);
    p.edit('P1 P5 P6');
    p.edit('P1 P2 P3 P4 P5 P6');
    expect(rest(p)).toBe('P5 P6');
  });

  it('is given again what an edit took out before it played', () => {
    const p = playing(style);
    p.edit('P1 P2 P4 P5 P6');
    p.edit('P1 P2 P3 P4 P5 P6');
    expect(rest(p)).toBe('P2 P3 P4 P5 P6');
  });

  it('is not given what a person took out by hand, whatever becomes of it in the playlist', () => {
    const p = playing(style);
    p.remove('P3', 'P5');
    p.edit('P1 P2 P3 P5 P4 P6 n');
    expect(rest(p)).toBe('P2 P4 P6 n');
    p.edit('P1 P2 P4 P6 n');
    p.edit('P1 P2 P3 P4 P5 P6 n');
    expect(rest(p)).toBe('P2 P4 P6 n');
  });

  it('leaves a song moved by hand where it was put, and puts none after it that it does not lead', () => {
    const p = playing(style);
    p.move('P6', 'P2');
    p.edit('P1 P5 P4 P3 P2 P6 n');
    expect(rest(p)).toBe('P6 P5 P4 P3 P2 n');
    p.edit('P1 P5 P4 P3 P2 n');
    expect(rest(p)).toBe('P5 P4 P3 P2 n');
  });

  it('puts one that follows only a song moved by hand after that', () => {
    const p = playing(style);
    p.edit('P1 P2 P3');
    p.move('P3', 'P2');
    p.edit('P1 P3 n');
    expect(rest(p)).toBe('P3 n');
  });

  it('leaves alone the same song added on its own, and a playlist song moved out to other things', () => {
    const p = playing(style);
    p.last('A');
    p.last('P4');
    const own = queued(p.queue).find((item) => name(item) === 'P4' && !item.group)!.itemId;
    p.move('P2', 'A5');
    p.edit('P1 P3 P5 P6');
    const left = queued(p.queue);
    expect(left.filter((item) => name(item) === 'P4').map(({ itemId }) => itemId)).toEqual([own]);
    expect(rest(p)).toMatch(/A4 P2 A5/);
  });

  it('does not grow what is over: nothing of it plays or is queued', () => {
    const p = playing(style, 6);
    p.next('x');
    p.steps(1);
    expect(p.edit('P1 P2 P3 P4 P5 P6 n')).toBe(false);
    expect([p.playing(), rest(p)]).toEqual(['x', '']);
  });

  it('leaves out what a play of it would leave out', () => {
    const p = playing(style, 5);
    p.edit('P1 P2 P3 P4 P5 P6 n m', ['n']);
    expect(rest(p)).toBe('P6 m');
  });

  it('keeps each entry that stays as it is: its id, where it was left and what is counted of it', () => {
    const p = playing(style);
    p.change((s) => {
      const t = structuredClone(s);
      const item = queued(t.queues.music).find((i) => name(i) === 'P4')!;
      item.position = { ms: 5000, takenAt: 7 };
      item.heard = { seconds: 5, toldAt: 7, playId: 'p' };
      t.queues.music.position = { ms: 900, takenAt: 8 };
      return t;
    });
    const [before, current] = [entry(p, 'P4'), p.queue.current];
    p.edit('P4 P1 P6 n P5');
    expect(entry(p, 'P4')).toEqual(before);
    expect(p.queue.current).toEqual(current);
    expect(p.queue.position).toEqual({ ms: 900, takenAt: 8 });
  });

  it('keeps the walk Back began, without what was removed, and puts nothing inside it', () => {
    const p = playing(style, 4);
    p.steps(2, 'back');
    expect([p.playing(), rest(p)]).toEqual(['P2', 'P3 P4 P5 P6']);
    p.edit('P4 P3 P2 n P1 P6 P5');
    expect(rest(p)).toBe('P3 P4 n P6 P5');
    p.edit('P4 P2 n P1 P6 P5');
    expect(p.steps(4)).toEqual(['P4', 'n', 'P6', 'P5']);
    expect(p.history()).toEqual(['P1', 'P2', 'P3', 'P4', 'n', 'P6']);
  });

  it('keeps a song it removed before, when Back has it wait again', () => {
    const p = playing(style, 2);
    p.edit('P1 P3 P4 P5 P6');
    p.steps(1, 'back');
    p.edit('P1 P3 n P5 P6');
    expect([p.playing(), rest(p)]).toEqual(['P1', 'P2 P3 n P5 P6']);
  });

  it('orders one moved by hand like any other once it has begun to play', () => {
    const p = playing(style);
    p.move('P6', 'P2');
    p.steps(1);
    p.steps(1, 'back');
    p.play('e1');
    expect(rest(p, 'music')).toBe('P6 P2 P3 P4 P5');
    p.edit('P1 P3 P2 P4 P5 P6');
    expect(rest(p, 'music')).toBe('P3 P2 P4 P5 P6');
  });

  it('follows as each of the two when it is queued twice', () => {
    const p = playing(style, 4);
    p.last('P');
    p.edit('P1 P2 P3 P5 n P4 P6');
    expect(rest(p)).toBe(addedFirst(style, 'P5 n P6', 'P1 P2 P3 P5 n P4 P6'));
  });

  it('follows where it waits behind something else', () => {
    const p = player(style);
    p.play('B');
    p.last('P');
    p.last('x');
    p.edit('n P2 P1 P4 P5 P6 m');
    expect(rest(p)).toBe(addedFirst(style, 'B2 B3', 'n P2 P1 P4 P5 P6 m x'));
    p.edit('k');
    expect(rest(p)).toBe(addedFirst(style, 'B2 B3', 'k x'));
    p.edit('');
    expect(rest(p)).toBe(addedFirst(style, 'B2 B3', 'x'));
  });

  it('follows in its paused queue, its paused song kept', () => {
    const p = playing(style, 2);
    p.play('e1');
    p.edit('P1 P5 n P4');
    expect(name(p.session.queues.music.current)).toBe('P2');
    expect(rest(p, 'music')).toBe('P5 n P4');
    p.switchTo('music');
    p.play('e1');
    p.next('x');
    expect(rest(p, 'music')).toBe('x P2 P5 n P4');
    p.edit('P4 P5 k');
    expect(rest(p, 'music')).toBe('x P2 P4 P5 k');
    expect(p.steps(4)).toEqual(['x', 'P2', 'P4', 'P5']);
  });

  it('leaves the paused song current once what was put before it is removed', () => {
    const p = player(style);
    p.play('B');
    p.play('e1');
    p.next('P');
    p.edit('');
    expect(p.session.switchAfterCurrent).toBeNull();
    expect(name(p.session.queues.music.current)).toBe('B1');
    expect(rest(p, 'music')).toBe('B2 B3');
  });

  it('put last from the other queue, is still called over with what was added', () => {
    const p = player(style);
    p.play('e1');
    p.last('P');
    p.edit('P1 n');
    expect(p.steps(4)).toEqual(['P1', 'n', null, null]);
  });
});

describe('[M2.layers/e] a playlist with repeat on', () => {
  it.each(STYLES)('goes round as it is now, a removed song staying out, in %s style', (style) => {
    const p = playing(style, 3);
    p.repeat('queue');
    p.edit('P1 P2 n P4 P5 P6');
    expect(p.playing()).toBe('P3');
    const round = ['P1', 'P2', 'n', 'P4', 'P5', 'P6'];
    const played = p.steps(14);
    expect([...played].slice(0, 3)).toEqual(['P4', 'P5', 'P6']);
    expect(played.slice(3, 9)).toEqual(round);
    expect(played.slice(9)).toEqual(round.slice(0, 5));
  });

  it.each(STYLES)('goes round in a new order from the song that plays, in %s style', (style) => {
    const p = playing(style, 3);
    p.repeat('queue');
    p.edit('P6 P5 P4 P3 P2 P1');
    expect(p.steps(12).join(' ')).toBe('P2 P1 P6 P5 P4 P3 P2 P1 P6 P5 P4 P3');
    p.edit('n P5 P3 P2');
    expect(p.steps(8).join(' ')).toBe('P2 n P5 P3 P2 n P5 P3');
  });

  it.each(STYLES)('plays again a song put back in it, in %s style', (style) => {
    const p = playing(style, 3);
    p.repeat('queue');
    p.edit('P1 P3 P4');
    p.edit('P1 P2 P3 P4');
    expect(p.steps(5).join(' ')).toBe('P4 P1 P2 P3 P4');
  });

  it.each(STYLES)(
    'turned on later, brings back none removed since it played, in %s style',
    (style) => {
      const p = playing(style, 5);
      p.edit('P1 P3 P4 P5 P6');
      p.repeat('queue');
      expect(rest(p)).toBe('P6 P1 P3 P4');
    },
  );

  it.each(STYLES)(
    'a removed song Back plays once more does not come round, in %s style',
    (style) => {
      const p = playing(style, 5);
      p.edit('P1 P3 P4 P5 P6');
      p.repeat('queue');
      p.steps(3, 'back');
      expect(p.playing()).toBe('P2');
      expect(p.steps(10).join(' ')).toBe('P3 P4 P5 P6 P1 P3 P4 P5 P6 P1');
    },
  );

  it.each(STYLES)(
    'a removed song an offline player played counts, and does not come round, in %s style',
    (style) => {
      const p = playing(style, 2);
      p.repeat('queue');
      const { itemId } = entry(p, 'P3');
      p.edit('P1 P2 P4');
      p.start('P3', itemId);
      expect(p.playing()).toBe('P3');
      expect(p.steps(5).join(' ')).toBe('P4 P1 P2 P4 P1');
      expect(p.history()).toContain('P3');
    },
  );
});

describe('[M2.layers/e] a shuffled playlist', () => {
  it.each(STYLES)('is given a new song anywhere in what is left of it, in %s style', (style) => {
    const at = new Set<number>();
    for (let n = 0; n < 10; n += 1) {
      let chance = 0;
      const p = player(style, undefined, () => chance);
      p.play('P');
      p.shuffle(true);
      const before = rest(p).split(' ');
      chance = n / 10;
      p.edit('P1 P2 P3 P4 P5 P6 n');
      const now = rest(p).split(' ');
      expect(now.filter((song) => song !== 'n')).toEqual(before);
      at.add(now.indexOf('n'));
    }
    expect([...at].sort()).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it.each(STYLES)('keeps its order, and is as the playlist is once off, in %s style', (style) => {
    const p = playing(style);
    p.shuffle(true);
    expect(rest(p)).toBe('P3 P4 P5 P6 P2');
    p.edit('P6 P5 n P1 P3 P2');
    expect(rest(p)).toBe('n P3 P5 P6 P2');
    p.shuffle(false);
    expect(rest(p)).toBe('P6 P5 n P3 P2');
  });

  it('keeps what else is shuffled in order too, once off, and what was moved where it is', () => {
    const p = playing('youtube');
    p.last('x');
    p.last('y');
    p.shuffle(true);
    p.move('P5', 'P3');
    p.edit('P4 P1 P3 n P2 P6 P5');
    p.shuffle(false);
    const now = rest(p).split(' ');
    expect(now.filter((song) => song !== 'P5').join(' ')).toBe('P4 P3 n P2 P6 x y');
  });

  it('is given a new song where it waits, though all that is left of it was moved', () => {
    const p = player('auralis');
    p.play('B');
    p.keep({ kind: 'list', list: 'P' }, true);
    p.last('P');
    p.remove('P1', 'P2', 'P3', 'P4');
    p.last('x');
    p.move('P6', 'P5');
    p.remove('P5');
    p.edit('P1 P2 P3 P4 P5 P6 n');
    expect(p.lists()).toEqual(['', 'B2 B3', 'n P6 x']);
  });

  it('is given a new song while its last one plays', () => {
    const p = playing('auralis', 6);
    p.shuffle(true);
    p.next('x');
    p.edit('P1 P2 P3 P4 P5 P6 n');
    expect(rest(p)).toBe('x n');
  });
});

describe('[M2.layers/e] what else holds a playlist', () => {
  /** The spoken queue plays from a playlist of episodes, then a digest puts it aside. */
  const aside = () => {
    const p = player('auralis');
    const episodes = ['e1', 'e2', 'e3'].map((id) => ({ ref: ref(id) }));
    p.play({ kind: 'episode', entries: episodes, from: { kind: 'list', list: 'E' } });
    const saved = p.session;
    p.change((s, d) => enterDigest(s, 'news', [{ ref: ref('e2') }], undefined, d)!);
    return { p, saved };
  };
  const edit = (s: SessionValue, p: Player, before: string[], after: string[]) =>
    followList(
      s,
      { list: 'E', before: before.map(ref), after: after.map(ref) },
      { ...p.deps, plays: () => true },
    );

  it('a queue put aside follows, and the digest’s that stands in for it does not', () => {
    const { p } = aside();
    const before = p.session;
    const after = edit(before, p, ['e1', 'e2', 'e3'], ['e1', 'e4', 'e3'])!;
    expect(after.queues).toEqual(before.queues);
    const [own] = after.saved;
    expect(name(own!.queue.current)).toBe('e1');
    expect(queued(own!.queue).map(name)).toEqual(['e4', 'e3']);
    const back = resumeSaved(after, null, p.deps);
    expect(queued(back.queues.spoken).map(name)).toEqual(['e4', 'e3']);
    expect(edit(before, p, ['e1', 'e2', 'e3'], ['e1', 'e2', 'e3'])).toBeNull();
  });

  it('a queue put aside keeps its entries when the playlist is deleted', () => {
    const { p } = aside();
    const [own] = forgetList(p.session, 'E')!.saved;
    expect(own!.queue).toMatchObject({ context: null, groups: [] });
    expect([own!.queue.current, ...queued(own!.queue)].map(name)).toEqual(['e1', 'e2', 'e3']);
  });

  it('an episode added later counts as put there then', () => {
    const { p, saved } = aside();
    const list = { kind: 'list', list: 'E' } as const;
    p.change(() => ({ ...saved }));
    p.last({ kind: 'episode', entries: [{ ref: ref('e1') }, { ref: ref('e2') }], from: list });
    const after = edit(p.session, p, ['e1', 'e2', 'e3'], ['e1', 'e2', 'e3', 'e4'])!;
    const added = queued(after.queues.spoken).filter((item) => name(item) === 'e4');
    expect(added.map((item) => typeof item.addedAt)).toEqual(['undefined', 'number']);
  });

  it('a queue from before queues knew what came with a playlist stays as it is', () => {
    const p = playing('youtube');
    p.change((s) => {
      const t = structuredClone(s);
      t.queues.music.groups = [];
      t.queues.music.context = null;
      for (const item of [t.queues.music.current!, ...t.queues.music.user]) delete item.group;
      return t;
    });
    expect(p.edit('P1')).toBe(false);
    expect(forgetList(p.session, 'P')).toBeNull();
    expect(rest(p)).toBe('P2 P3 P4 P5 P6');
  });

  it('another list’s edit, and an album, are nothing to it', () => {
    const p = playing('auralis');
    p.last('B');
    const all = ['P1', 'P2', 'B1', 'B2'];
    expect(edit(p.session, p, all, [])).toBeNull();
  });

  it('a song a list held twice goes both times', () => {
    const p = player('spotify');
    p.edit('P1 P2 P3 P2 P4');
    p.play('P');
    p.edit('P1 P3 P4');
    expect(rest(p)).toBe('P3 P4');
  });

  it.each(STYLES)('a style changed to between two edits is followed in, from %s style', (style) => {
    for (const to of STYLES) {
      const p = playing(style);
      p.last('x');
      p.change((s) => setQueueStyle(s, to));
      p.edit('P1 P3 n P2');
      expect(rest(p)).toBe(addedFirst(style, 'P3 n P2', 'x'));
    }
  });
});

describe('[M2.layers/e] a playlist deleted while it plays', () => {
  it.each(STYLES)('leaves its songs queued, each on its own, in %s style', (style) => {
    const p = playing(style, 2);
    p.next('x');
    p.last('B');
    const before = rest(p);
    const ids = queued(p.queue).map(({ itemId }) => itemId);
    p.forget();
    expect([p.playing(), rest(p)]).toEqual(['P2', before]);
    expect(queued(p.queue).map(({ itemId }) => itemId)).toEqual(ids);
    expect(p.queue.context).toBeNull();
    expect(p.queue.groups.map(({ from }) => from?.kind)).toEqual(['album']);
    expect(p.queue.current!.group).toBeUndefined();
    expect(
      queued(p.queue)
        .filter((item) => item.group !== undefined)
        .map(name),
    ).toEqual(['B1', 'B2', 'B3']);
    expect(p.edit('P1')).toBe(false);
  });

  it.each(STYLES)('is shuffled no more, its order kept, in %s style', (style) => {
    const p = playing(style);
    p.shuffle(true);
    const before = rest(p);
    p.forget();
    expect([p.shuffled(), rest(p)]).toEqual([false, before]);
    p.shuffle(true);
    p.shuffle(false);
    expect(rest(p)).toBe(before);
  });

  it.each(STYLES)('goes on repeating what is queued, in %s style', (style) => {
    const p = playing(style, 5);
    p.repeat('queue');
    p.forget();
    expect(p.steps(6).join(' ')).toBe('P6 P1 P2 P3 P4 P5');
  });
});

/** The same numbers for the same seed, from 0 up to 1. */
function chanceOf(seed: number) {
  let at = seed;
  return () => {
    at = (at + 0x6d2b79f5) | 0;
    let t = Math.imul(at ^ (at >>> 15), 1 | at);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('[M2.layers/e] edits and queue commands in any order', () => {
  it.each(Array.from({ length: 150 }, (_, seed) => seed))('seed %i', (seed) => {
    const chance = chanceOf(seed);
    const upTo = (n: number) => Math.floor(chance() * n);
    const pick = <T>(of: readonly T[]): T => of[upTo(of.length)]!;
    const p = player(STYLES[seed % 3]!, undefined, chance);
    let songs = ['P1', 'P2', 'P3', 'P4', 'P5', 'P6'];
    let made = 0;
    const said: string[] = [];
    const byHand = new Set<string>();
    /** What waits of each playlist in the queue, in turn, but what a person moved; none that repeats. */
    const waiting = (s: SessionValue, of: readonly string[]) =>
      s.repeat === 'queue'
        ? []
        : s.queues.music.groups
            .filter(({ from, shuffled }) => from?.kind === 'list' && !shuffled)
            .map(({ id }) =>
              queued(s.queues.music)
                .filter((i) => i.group === id && !i.moved && !i.paused && i.walk === undefined)
                .flatMap((i) => (of.includes(name(i)!) ? [of.indexOf(name(i)!)] : [])),
            );
    const inOrder = (places: number[]) => places.every((at, n) => n === 0 || at > places[n - 1]!);
    const all = () =>
      (['music', 'spoken'] as const).flatMap((type) => queued(p.session.queues[type]));
    const isP = (item: SessionItem) =>
      (['music', 'spoken'] as const).some((type) =>
        p.session.queues[type].groups.some(
          ({ id, from }) => id === item.group && from?.kind === 'list',
        ),
      );
    p.play('P');
    for (let n = 0; n < 40; n += 1) {
      const items = all();
      const any = items.length === 0 ? null : pick(items);
      const does = pick([
        ...(['edit', 'edit', 'edit', 'edit', 'edit', 'edit'] as const),
        ...(['play', 'next', 'last', 'step', 'step', 'step', 'back', 'jump', 'remove'] as const),
        ...(['move', 'move', 'shuffle', 'repeat', 'switch', 'clear', 'style'] as const),
      ]);
      const thing = pick(['P', 'P', 'x', 'y', 'B', 'C', 'e1', 'K']);
      said.push(`${does} ${thing}`);
      if (does === 'edit') {
        const next = [...songs];
        for (let edits = 1 + upTo(3); edits > 0; edits -= 1) {
          const at = upTo(next.length + 1);
          const how = upTo(3);
          if (how === 0) next.splice(at, 0, `n${++made}`);
          else if (how === 1) next.splice(at, 1);
          else next.splice(upTo(next.length), 0, ...next.splice(at, 1));
        }
        said.push(`  ${songs.join(' ')} -> ${next.join(' ')}`);
        const before = p.session;
        const kept = items.filter((item) => !isP(item) || item.paused);
        const was = new Map(items.map((item) => [item.itemId, item]));
        const held = songs;
        songs = next;
        const changed = p.edit(songs.join(' '));
        const now = all();
        const context = said.slice(-12).join('\n');
        for (const type of ['music', 'spoken'] as const) {
          const [had, has] = [before.queues[type], p.session.queues[type]];
          // Only what was put before a paused song being gone makes it current again.
          if (had.current !== null || has.current === null) {
            expect([has.current, has.position], context).toEqual([had.current, had.position]);
          } else expect(had.user.some(({ paused }) => paused)).toBe(true);
        }
        const there = [...now, p.session.queues.music.current, p.session.queues.spoken.current];
        const ids = there.flatMap((item) => item?.itemId ?? []);
        expect(new Set(ids).size, context).toBe(ids.length);
        expect(ids, context).toEqual(expect.arrayContaining(kept.map(({ itemId }) => itemId)));
        // What is new is of the list, and nowhere else in its group.
        const each = there.flatMap((item) => (item?.group ? [`${item.group} ${name(item)}`] : []));
        for (const item of now.filter(({ itemId }) => !was.has(itemId))) {
          expect(each.filter((one) => one === `${item.group} ${name(item)}`)).toHaveLength(1);
          expect(songs, context).toContain(name(item));
          expect(held, context).not.toContain(name(item));
          expect(byHand, context).not.toContain(`${item.group} ${name(item)}`);
        }
        for (const item of now.filter((one) => isP(one) && !one.paused)) {
          if (held.includes(name(item)!)) expect(songs, context).toContain(name(item));
        }
        for (const item of now) {
          const { place: _place, ...same } = item;
          const { place: _was, ...old } = was.get(item.itemId) ?? item;
          expect(same, context).toEqual(old);
        }
        expect(p.session.active, context).toBe(before.active);
        expect(p.session.history.slice(0, before.history.length)).toEqual(before.history);
        const both = songs.filter((song) => held.includes(song));
        const stood = held.filter((song) => both.includes(song));
        if (waiting(before, stood).every(inOrder)) {
          expect(waiting(p.session, both).every(inOrder), context).toBe(true);
        }
        if (!changed) expect(p.session).toBe(before);
        expect(p.edit(songs.join(' ')), context).toBe(false);
        continue;
      }
      if (does === 'play' || does === 'next' || does === 'last') {
        if (thing !== 'P' || songs.length > 0) p[does](thing);
      } else if (does === 'step') p.steps(1);
      else if (does === 'back') p.steps(1, 'back');
      else if (does === 'shuffle') p.shuffle(chance() < 0.5);
      else if (does === 'repeat') p.repeat(pick(['off', 'queue']));
      else if (does === 'switch') p.switchTo(pick(['music', 'spoken']));
      else if (does === 'clear') {
        if (upTo(3) === 0) p.clear();
      } else if (does === 'style') p.change((s) => setQueueStyle(s, pick(STYLES)));
      else if (any !== null) {
        if (does === 'jump') p.change((s, d) => jump(s, any.itemId, d)!);
        else if (does === 'remove') {
          byHand.add(`${any.group} ${name(any)}`);
          p.removeId(any.itemId);
        } else p.moveId(any.itemId, pick(items).itemId);
      }
    }
  });
});
