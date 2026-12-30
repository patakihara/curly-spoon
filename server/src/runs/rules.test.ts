/**
 * What follows an episode, on podcasts of numbered episodes. The numbers are those the owner's own answers
 * and the queue model's podcast cases name.
 */
import { describe, expect, it } from 'vitest';
import { ahead, playOn, resume, type Run, type Podcast, type Went } from './rules.js';

const NOW = 1000;
const ids = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, n) => String(from + n));

/** A podcast of `count` episodes, those in `finished` heard at `when`. */
function podcast(
  count: number,
  sort: Podcast['sort'],
  finished: string[] = [],
  when = 500,
): Podcast {
  const oldest = ids(1, count);
  return {
    oldest,
    newest: [...oldest].reverse(),
    stories: new Map(),
    arrived: new Map(),
    keptId: (id) => id,
    sort,
    seed: null,
    finished: new Map(finished.map((id) => [id, when])),
    firstFinished: new Map(finished.map((id) => [id, when])),
    passed: new Map(),
    held: new Set(),
  };
}

let made = 0;
const run = (at: number, over: Partial<Run> = {}): Run => ({
  id: `run-${(made += 1)}`,
  at: String(at),
  direction: 'newer',
  seed: null,
  unplayedOnly: false,
  startedAt: 100,
  began: String(at),
  done: true,
  seen: 0,
  aside: null,
  ...over,
});

/** Plays episode `on`, as from the podcast's page, then the next `count` that follow by themselves. */
function plays(runs: Run[], on: number, of: Podcast, count = 2): string[] {
  const went = playOn(runs, String(on), of, NOW);
  return [went.episode, ...after(went, of, count)];
}
const after = (went: Went, of: Podcast, count = 2) =>
  ahead(went.runs, went.episode, of, count, NOW).map(({ episode }) => episode);

describe('what follows an episode, by the owner’s own answers', () => {
  it('after the newest, 20, an older run that ended at 17 goes on: 18, then 19', () => {
    const of = podcast(20, 'oldest', ids(1, 17));
    expect(plays([run(17)], 20, of, 5)).toEqual(['20', '18', '19']);
  });

  it('of a new podcast, newest first: Play on 20 is followed by 19, then 18', () => {
    expect(plays([], 20, podcast(20, 'newest'))).toEqual(['20', '19', '18']);
  });
});

describe('what follows an episode, by the queue model’s cases', () => {
  it('only the unfinished ones, for a run begun on one', () => {
    const of = podcast(300, 'oldest', [...ids(1, 11), ...ids(13, 40)]);
    const went = playOn([], '12', of, NOW);
    expect(after(went, of, 2)).toEqual(['41', '42']);
  });
});

describe('a run', () => {
  it('begun on a finished episode plays all again, but what was finished after it began', () => {
    const of = podcast(20, 'oldest', ['12', '13', '14']);
    const finished = new Map(of.finished).set('15', NOW + 1);
    const went = playOn([], '12', of, NOW);
    expect(after(went, { ...of, finished }, 3)).toEqual(['13', '14', '16']);
  });

  it('that ended goes on once a new episode is out', () => {
    const [last] = [run(20)];
    expect(ahead([last!], '20', podcast(20, 'newest', ids(1, 20)), 3, NOW)).toEqual([]);
    const [next] = ahead([last!], '20', podcast(21, 'newest', ids(1, 20)), 3, NOW);
    expect(next).toMatchObject({ episode: '21', runs: [{ id: last!.id }] });
  });

  it('leaves out an episode the podcast no longer has, going on to the run before', () => {
    const of = podcast(20, 'newest', ids(1, 17));
    expect(ahead([run(99), run(17)], '99', of, 1, NOW)[0]?.episode).toBe('18');
  });
});

describe('Play on an episode', () => {
  const of = podcast(20, 'oldest', ids(1, 5));

  it('goes on with the latest run when that is on it, or it comes next in it', () => {
    const latest = run(5, { done: false });
    for (const on of [5, 6]) {
      const went = playOn([latest, run(9)], String(on), of, NOW);
      expect(went.runs.map(({ id, at }) => [id, at])[0]).toEqual([latest.id, String(on)]);
      expect(went.runs).toHaveLength(2);
    }
  });
});

describe('Play on a podcast', () => {
  it('goes on with the latest run: its episode while unfinished, else the next', () => {
    const of = podcast(20, 'oldest', ids(1, 5));
    const [begun, ended] = [run(5, { done: false }), run(5)];
    expect(resume([begun, run(9)], of, NOW)).toMatchObject({ episode: '5', runs: [begun, {}] });
    expect(resume([ended, run(9)], of, NOW)).toMatchObject({
      episode: '6',
      runs: [{ id: ended.id }, {}],
    });
  });
});
