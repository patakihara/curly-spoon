/**
 * What follows an episode, on shows of numbered episodes. The numbers are those the owner's own answers
 * and the queue model's podcast cases name.
 */
import { describe, expect, it } from 'vitest';
import { ahead, playOn, resume, type Run, type Show, type Went } from './runs.js';

const NOW = 1000;
const ids = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, n) => String(from + n));

/** A show of `count` episodes, those in `finished` heard at `when`. */
function show(count: number, sort: Show['sort'], finished: string[] = [], when = 500): Show {
  const oldest = ids(1, count);
  return {
    oldest,
    newest: [...oldest].reverse(),
    sort,
    finished: new Map(finished.map((id) => [id, when])),
    passed: new Map(),
    held: new Set(),
  };
}

let made = 0;
const run = (at: number, over: Partial<Run> = {}): Run => ({
  id: `run-${(made += 1)}`,
  at: String(at),
  direction: 'newer',
  unplayedOnly: false,
  startedAt: 100,
  began: String(at),
  done: true,
  ...over,
});

/** Plays episode `on`, as from the show's page, then the next `count` that follow by themselves. */
function plays(runs: Run[], on: number, of: Show, count = 2): string[] {
  const went = playOn(runs, String(on), of, NOW);
  return [went.episode, ...after(went, of, count)];
}
const after = (went: Went, of: Show, count = 2) =>
  ahead(went.runs, went.episode, of, count, NOW).map(({ episode }) => episode);

describe('[M2.layers/c] what follows an episode, by the owner’s own answers', () => {
  it.each(['newest', 'oldest'] as const)(
    'goes on to newer episodes while any is unplayed, the page sorted %s first',
    (sort) => {
      expect(plays([], 7, show(20, sort))).toEqual(['7', '8', '9']);
    },
  );

  it('after the newest, 20, an older run that ended at 17 goes on: 18, then 19', () => {
    const of = show(20, 'newest', ids(1, 17));
    expect(plays([run(17)], 20, of, 5)).toEqual(['20', '18', '19']);
  });

  it('of a new show, newest first: Play on 20 is followed by 19, then 18', () => {
    expect(plays([], 20, show(20, 'newest'))).toEqual(['20', '19', '18']);
  });

  it('of the same show, oldest first: Play on 20 is followed by 1, then 2', () => {
    expect(plays([], 20, show(20, 'oldest'))).toEqual(['20', '1', '2']);
  });

  it('a run going backwards from 20 is at 15 and 21 comes out: Play on the show plays 14', () => {
    const runs = [run(15, { direction: 'older' })];
    const went = resume(runs, show(21, 'newest', ids(15, 20)), NOW);
    expect(went?.episode).toBe('14');
    expect(after(went!, show(21, 'newest', ids(15, 20)))).toEqual(['13', '12']);
    expect(went?.runs[0]).toMatchObject({ id: runs[0]!.id, direction: 'older', startedAt: 100 });
  });

  it('with 1 to 40 of 300 finished, Play on 12 is followed by 13, though heard', () => {
    expect(plays([run(40)], 12, show(300, 'oldest', ids(1, 40)))).toEqual(['12', '13', '14']);
  });
});

describe('[M2.layers/c] what follows an episode, by the queue model’s cases', () => {
  it('Play on 45 skips ahead: 46', () => {
    expect(plays([run(40)], 45, show(300, 'oldest', ids(1, 40)), 1)).toEqual(['45', '46']);
  });

  it('only the unplayed ones, for a run started so', () => {
    const of = show(300, 'newest', [...ids(1, 11), ...ids(13, 40)]);
    const went = playOn([], '12', of, NOW, { unplayedOnly: true });
    expect(after(went, of, 2)).toEqual(['41', '42']);
  });
});

describe('[M2.layers/c] a run', () => {
  it('passes over what was finished after it began, and plays again what was heard before', () => {
    const of = show(20, 'oldest', ['13', '14']);
    const finished = new Map(of.finished).set('15', NOW + 1);
    const went = playOn([], '12', of, NOW);
    expect(after(went, { ...of, finished }, 3)).toEqual(['13', '14', '16']);
  });

  it('passes over what this device played since it began, though never finished', () => {
    const of = show(20, 'oldest');
    const passed = new Map([
      ['13', NOW],
      ['14', NOW + 1],
    ]);
    const went = playOn([], '12', of, NOW);
    expect(after(went, { ...of, passed }, 2)).toEqual(['13', '15']);
  });

  it('passes over what is queued already, which is no reason to go that way either', () => {
    const of = { ...show(20, 'newest', ids(1, 19)), held: new Set(['20']) };
    const went = playOn([], '12', of, NOW);
    expect(after(went, of)).toEqual([]);
  });

  it('ends once nothing that way is unplayed, heard ones left behind it', () => {
    const of = show(20, 'oldest', ids(13, 20));
    expect(plays([], 12, of, 3)).toEqual(['12', '1', '2', '3']);
  });

  it('that ended goes on once a new episode is out', () => {
    const [last] = [run(20)];
    expect(ahead([last!], '20', show(20, 'newest', ids(1, 20)), 3, NOW)).toEqual([]);
    const [next] = ahead([last!], '20', show(21, 'newest', ids(1, 20)), 3, NOW);
    expect(next).toMatchObject({ episode: '21', runs: [{ id: last!.id }] });
  });

  it('hands over to the ones before it, latest first, each ended as it is left', () => {
    const [newest, exhausted, older] = [
      run(20),
      run(1, { direction: 'older' }),
      run(17, { startedAt: 50 }),
    ];
    const of = show(20, 'newest', [...ids(1, 17), '20']);
    const steps = ahead([newest!, exhausted!, older!], '20', of, 3, NOW);
    expect(steps.map(({ episode }) => episode)).toEqual(['18', '19']);
    expect(steps.at(-1)).toMatchObject({
      ended: [newest!.id, exhausted!.id],
      runs: [{ id: older!.id, at: '19' }],
    });
    expect(steps.at(-1)!.runs).toHaveLength(1);
  });

  it('taken over by the one before it, has that go on where it was left: 17 again, then 18, 19', () => {
    const [newest, older] = [run(20), run(17, { startedAt: 50, done: false })];
    const of = show(20, 'newest', [...ids(1, 16), '20']);
    const steps = ahead([newest!, older!], '20', of, 5, NOW);
    expect(steps.map(({ episode }) => episode)).toEqual(['17', '18', '19']);
    expect(steps[0]).toEqual({ episode: '17', runs: [older], ended: [newest!.id] });
    // Play on it then, or on the show, is that run's too.
    expect(playOn([newest!, older!], '17', of, NOW)).toEqual(steps[0]);
    expect(resume([newest!, older!], of, NOW)).toEqual(steps[0]);
    // Queued already, it plays there; gone from the show, it plays nowhere.
    const next = (now: Show) => ahead([newest!, older!], '20', now, 1, NOW)[0]?.episode;
    expect(next({ ...of, held: new Set(['17']) })).toBe('18');
    const without = (list: readonly string[]) => list.filter((id) => id !== '17');
    const gone = { ...of, oldest: without(of.oldest), newest: without(of.newest) };
    expect(next(gone)).toBe('19');
  });

  it('from the top of the page goes the way it is sorted, whatever comes out meanwhile', () => {
    const newest = resume([], show(20, 'newest'), NOW)!;
    expect([newest.episode, ...after(newest, show(21, 'newest'))]).toEqual(['20', '19', '18']);
    const oldest = resume([], show(20, 'oldest', ['1']), NOW)!;
    expect([oldest.episode, ...after(oldest, show(20, 'newest', ['1']))]).toEqual(['2', '3', '4']);
  });

  it('starts from an episode that played with none, as one put next', () => {
    const of = show(20, 'newest', ids(1, 10), 50);
    const [next] = ahead([run(3)], '7', of, 1, NOW);
    expect(next?.episode).toBe('8');
    expect(next?.runs[0]).toEqual({
      ...run(8),
      id: null,
      startedAt: NOW,
      began: '7',
      done: false,
    });
    expect(next?.runs).toHaveLength(2);
  });

  it('goes on past an episode of its show put next, when the show keeps going', () => {
    const of = show(20, 'newest', ids(1, 10), 50);
    const [next] = ahead([run(3)], '7', of, 1, NOW, { keepsGoing: true });
    expect(next).toMatchObject({ episode: '4', runs: [{ at: '4', startedAt: 100 }] });
    expect(ahead([], '7', of, 1, NOW, { keepsGoing: true })[0]?.episode).toBe('8');
  });

  it('is gone on with from an episode it has been through, as on a device left behind', () => {
    const of = show(20, 'oldest', ids(10, 13), 500);
    const next = (now: Run, from: string) => ahead([now], from, of, 2, NOW).map((w) => w.episode);
    const begun = run(14, { began: '11', done: false });
    expect(next(begun, '12')).toEqual(['14', '15']);
    expect(next(begun, '11')).toEqual(['14', '15']);
    expect(next(run(14, { began: '11' }), '12')).toEqual(['15', '16']);
    // What was before it, or is ahead of it, is no part of it.
    expect(next(begun, '10')).toEqual(['11', '12']);
    expect(next(begun, '16')).toEqual(['17', '18']);
    const back = run(11, { began: '14', direction: 'older', done: false });
    expect(next(back, '12')).toEqual(['11', '9']);
    expect(next(back, '5')).toEqual(['6', '7']);
  });

  it('that goes back towards older ones goes on so from the next one queued ahead', () => {
    const of = show(20, 'newest', ids(15, 20));
    const back = run(15, { direction: 'older' });
    expect(ahead([back], '14', of, 1, NOW)[0]).toMatchObject({
      episode: '13',
      runs: [{ id: back.id, direction: 'older' }],
    });
  });

  it('leaves out an episode the show no longer has, going on to the run before', () => {
    const of = show(20, 'newest', ids(1, 17));
    expect(ahead([run(99), run(17)], '99', of, 1, NOW)[0]?.episode).toBe('18');
  });
});

describe('[M2.layers/c] Play on an episode', () => {
  const of = show(20, 'oldest', ids(1, 5));

  it('goes on with the latest run when that is on it, or it comes next in it', () => {
    const latest = run(5);
    for (const on of [5, 6]) {
      const went = playOn([latest, run(9)], String(on), of, NOW);
      expect(went.runs.map(({ id, at }) => [id, at])[0]).toEqual([latest.id, String(on)]);
      expect(went.runs).toHaveLength(2);
    }
  });

  it('starts a run anywhere else, even where an older one is, and keeps the rest', () => {
    const went = playOn([run(5), run(9)], '9', of, NOW);
    expect(went.runs.map(({ id, at }) => [id === null, at])).toEqual([
      [true, '9'],
      [false, '5'],
      [false, '9'],
    ]);
    expect(went.ended).toEqual([]);
  });

  it('goes on down the page after the newest only once that is finished', () => {
    const page = show(20, 'newest');
    const [heard, begun] = [run(20), run(20, { done: false })];
    expect(playOn([heard], '19', page, NOW).runs[0]).toMatchObject({ direction: 'older' });
    expect(playOn([begun], '19', page, NOW).runs[0]).toMatchObject({ direction: 'newer' });
  });
});

describe('[M2.layers/c] Play on a show', () => {
  it('goes on with the latest run: its episode while unfinished, else the next', () => {
    const of = show(20, 'oldest', ids(1, 5));
    const [begun, ended] = [run(5, { done: false }), run(5)];
    expect(resume([begun, run(9)], of, NOW)).toMatchObject({ episode: '5', runs: [begun, {}] });
    expect(resume([ended, run(9)], of, NOW)).toMatchObject({
      episode: '6',
      runs: [{ id: ended.id }, {}],
    });
  });

  it('starts a show over once all of it is played; one with no episodes plays nothing', () => {
    const all = show(3, 'newest', ids(1, 3));
    expect(resume([run(1, { direction: 'older' })], all, NOW)).toMatchObject({
      episode: '3',
      runs: [{ id: null, direction: 'older', startedAt: NOW }],
    });
    expect(resume([], show(0, 'newest'), NOW)).toBeNull();
  });
});
