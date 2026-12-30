/**
 * What follows an episode in its podcast, by the person's runs of it. A run is one listen and its place: the
 * episode it is on, and the way it goes. Pure: what is known of the podcast and of the runs is handed in,
 * and what comes back says which run went on, and which ended.
 *
 * A run that began on an episode not finished then goes on to the next one its way that never was. One that
 * began on a finished episode is a relisten, and goes on through all of them, finished or not. Either
 * passes over what was finished, or played on this device, after it began, and what is queued already.
 * One going down a page with the newest first plays what came out since it last looked before it goes on down
 * from where it was: that is what reached the index after it last moved, so one passed over does not
 * come back, nor does one that was there when the person began further down.
 * Once nothing is left its way, the run before it goes on where it was left, its episode first while
 * unfinished, and it has ended; with no run left, the first unplayed from the top of the page starts one,
 * going the way the page is sorted.
 *
 * Play on an episode starts a run down the page, as that is sorted: what stands below plays next. Changing
 * the page's order later, or shuffling it again, turns no run round by itself; Play pressed on the page then
 * does (`turned`).
 */
import type { PodcastSort } from '@auralis/schema';
import { cameSince, type Stories, together } from '../libraryIndex/parts.js';
import { shuffled } from '../libraryIndex/shuffled.js';

export type Direction = 'newer' | 'older';

/** The way a run goes: by date, or down the random order of `seed`, whatever `direction` says then. */
interface Way {
  direction: Direction;
  seed: number | null;
}

export interface Run extends Way {
  /** Null for one that starts only with this. */
  id: string | null;
  /** The episode it is on. */
  at: string;
  /** It passes over every episode ever finished: it began on one that was not. */
  unplayedOnly: boolean;
  startedAt: number;
  /** The episode it began on. */
  began: string;
  /** The episode it is on was heard to its end in it. */
  done: boolean;
  /** What reached the index up to then (ms) is no news to it. */
  seen: number;
  /** While it plays what came out since: where it goes on down from, and after when that was news. */
  aside: Aside | null;
}

export interface Aside {
  from: string;
  since: number;
}

/** A podcast's episodes by their ids, and what is known of them for one person. */
export interface Podcast {
  /** By date, the parts of each of its `stories` together. */
  oldest: readonly string[];
  newest: readonly string[];
  stories: Stories;
  /** When each that was news then reached the index (`arrivals`). */
  arrived: ReadonlyMap<string, number>;
  /** What an episode keeps its place in a random order by, from its id. */
  keptId: (episode: string) => string;
  /** How its page is sorted for them. */
  sort: PodcastSort;
  /** What a random `sort` is made of; null in any other. */
  seed: number | null;
  /** Those ever finished or marked played, each with when it last was. */
  finished: ReadonlyMap<string, number>;
  /** The same ones, each with when it first was. */
  firstFinished: ReadonlyMap<string, number>;
  /** Those that played on this device, each with when its last play ended. */
  passed: ReadonlyMap<string, number>;
  /** Those never to be picked: queued already, or gone from the podcast, which a run is still on. */
  held: ReadonlySet<string>;
}

/** An episode plays, and the runs then: the one that went on or started first, then the rest. */
export interface Went {
  episode: string;
  runs: readonly Run[];
  /** The ids of the runs that ended. */
  ended: readonly string[];
}

/** The podcast's episodes the way a run goes. */
const inWay = ({ direction, seed }: Way, podcast: Podcast): readonly string[] =>
  seed !== null
    ? together(shuffled(podcast.oldest, seed, podcast.keptId), podcast.stories, (id) => id)
    : direction === 'newer'
      ? podcast.oldest
      : podcast.newest;

/** The way the podcast's page goes, from its top. */
const wayOf = ({ sort, seed }: Podcast): Way => ({
  direction: sort === 'newest' ? 'older' : 'newer',
  seed: sort === 'random' ? seed : null,
});

/**
 * `runs`, the latest first, as Play is pressed on the podcast's page: where the latest goes another way than the
 * page, it goes on from its episode down the page.
 */
export function turned(runs: readonly Run[], podcast: Podcast): Run[] {
  const way = wayOf(podcast);
  const goesSo = ({ direction, seed }: Run) =>
    seed === way.seed && (seed !== null || direction === way.direction);
  return runs.map((run, n) =>
    n > 0 || goesSo(run) ? run : { ...run, ...way, began: run.at, aside: null },
  );
}

const lastArrival = ({ arrived }: Podcast): number => Math.max(0, ...arrived.values());

/** Whether `id` was heard, or played on this device, since `run` began, or is queued. */
const isTaken = (id: string, run: Run, { held, finished, passed }: Podcast): boolean =>
  held.has(id) || [finished, passed].some((times) => (times.get(id) ?? 0) > run.startedAt);

/** What came out since that `run`, one of `runs`, plays first; null for none, and in one that goes no such way. */
function newsFor(run: Run, runs: readonly Run[], podcast: Podcast): Run | null {
  if (run.direction !== 'older' || run.seed !== null) return null;
  const since = Math.max(...runs.map(({ seen }) => seen));
  const aside = run.aside ?? { from: run.at, since };
  const [place, on] = [aside.from, run.at].map((id) => podcast.newest.indexOf(id)) as [
    number,
    number,
  ];
  const next = podcast.newest.slice(0, Math.max(0, place)).find(
    (id, n) =>
      n !== on &&
      !podcast.finished.has(id) &&
      !isTaken(id, run, podcast) &&
      // Of those it plays now, the ones above it were played or passed over.
      cameSince(id, podcast.arrived, podcast.stories, n < on ? run.seen : aside.since),
  );
  if (next === undefined) return null;
  return { ...run, at: next, done: false, aside, seen: Math.max(since, lastArrival(podcast)) };
}

/** `run`, one of `runs`, on what it goes on to; null when nothing is left for it. With no `news` that still waits. */
function onward(run: Run, runs: readonly Run[], podcast: Podcast, news: boolean): Run | null {
  const first = news ? newsFor(run, runs, podcast) : null;
  if (first !== null) return first;
  const { aside, ...rest } = run;
  const next = nextIn({ ...run, at: aside?.from ?? run.at }, podcast);
  if (next === null) return null;
  const seen = news ? Math.max(run.seen, lastArrival(podcast)) : (aside?.since ?? run.seen);
  return { ...rest, at: next, done: false, aside: null, seen };
}

/** The next episode `run` goes on to its way; null when nothing is left there. */
function nextIn(run: Run, podcast: Podcast): string | null {
  const order = inWay(run, podcast);
  const at = order.indexOf(run.at);
  if (at === -1) return null;
  const left = order.slice(at + 1).filter((id) => !isTaken(id, run, podcast));
  return left.find((id) => !run.unplayedOnly || !podcast.finished.has(id)) ?? null;
}

/** Whether `run` has the episode it is on to play still. */
const isLeft = ({ at, done }: Run, podcast: Podcast): boolean =>
  !done && podcast.oldest.includes(at) && !podcast.held.has(at);

/** A run that begins on `at` at `now`: a relisten when that was finished before. */
const starting = (at: string, way: Way, now: number, podcast: Podcast): Run => ({
  id: null,
  at,
  ...way,
  unplayedOnly: (podcast.firstFinished.get(at) ?? Infinity) > now,
  startedAt: now,
  began: at,
  done: false,
  seen: lastArrival(podcast),
  aside: null,
});

const idsOf = (runs: readonly Run[]) => runs.flatMap(({ id }) => id ?? []);

/**
 * What follows once `runs`, the latest first, have the first of them go on. One taking over from it plays
 * the episode it was left in first. With no `news`, what came out since waits.
 */
function goOn(runs: readonly Run[], podcast: Podcast, now: number, news = true): Went | null {
  for (const [n, run] of runs.entries()) {
    const next = n > 0 && isLeft(run, podcast) ? run : onward(run, runs, podcast, news);
    if (next === null) continue;
    return {
      episode: next.at,
      runs: [next, ...runs.slice(n + 1)],
      ended: idsOf(runs.slice(0, n)),
    };
  }
  const heard = new Set(runs.filter(({ done }, n) => n === 0 || done).map(({ at }) => at));
  const top = inWay(wayOf(podcast), podcast).find(
    (id) =>
      !podcast.finished.has(id) &&
      !podcast.passed.has(id) &&
      !podcast.held.has(id) &&
      !heard.has(id),
  );
  if (top === undefined) return null;
  return { episode: top, runs: [starting(top, wayOf(podcast), now, podcast)], ended: idsOf(runs) };
}

/**
 * Play on `episode`: the latest run goes on when it is on it, not heard to its end, or it comes next; else one
 * starts there. Past
 * the latest run's own end, what comes next counts only once its episode was heard to the end. A play that
 * only `goesOn`, in its last seconds, starts none.
 */
export function playOn(
  runs: readonly Run[],
  episode: string,
  podcast: Podcast,
  now: number,
  { since = now, goesOn = false } = {},
): Went {
  const [latest] = runs;
  if (latest?.at === episode && (goesOn || !latest.done)) return { episode, runs, ended: [] };
  // Queued, it is held, and still what comes next once it plays.
  const held = new Set([...podcast.held].filter((id) => id !== episode));
  // Next in it too is what stands below, though something came out since. What came out while its episode is
  // half heard starts a run of its own, so that the half comes after.
  for (const news of latest === undefined ? [] : latest.done ? [true, false] : [false]) {
    const next = goOn(runs, { ...podcast, held }, now, news);
    if (next?.episode === episode && (latest!.done || next.runs[0]!.id === latest!.id)) return next;
  }
  return {
    episode,
    runs: [starting(episode, wayOf(podcast), since, podcast), ...runs],
    ended: [],
  };
}

/** Whether `run` has been through `episode`: it is from where it began up to, not on, where it is. */
export function isBehind(run: Run, episode: string, podcast: Podcast): boolean {
  const order = inWay(run, podcast);
  const on = run.aside?.from ?? run.at;
  const [began, at, end] = [run.began, episode, on].map((id) => order.indexOf(id));
  return began! !== -1 && began! <= at! && (at! < end! || (at === end && run.aside !== null));
}

/**
 * The next `most` episodes that play by themselves after `from`, in order, each with the runs as they
 * are once it plays. The run on `from` goes on, or the latest when `from` comes next in it or is one it
 * has been through, as on a device left behind: that one resumes. Else one starts at `from`, unless the
 * podcast `keepsGoing`, whose latest run goes on past a single episode; what was heard `since` counts as
 * heard in it. With no `from` the latest goes on, with the episode it is on first when it `resumes` and
 * that is unfinished.
 */
export function ahead(
  runs: readonly Run[],
  from: string | null,
  podcast: Podcast,
  most: number,
  now: number,
  { keepsGoing = false, resumes = false, since = now } = {},
): Went[] {
  const held = new Set(podcast.held);
  const steps: Went[] = [];
  const ended: string[] = [];
  const goes = (went: Went) => {
    ended.push(...went.ended);
    held.add(went.episode);
    state = went.runs;
  };
  const add = (went: Went) => {
    goes(went);
    steps.push({ ...went, ended: [...ended] });
  };
  /** The latest run plays on where it is. */
  const playsOn = ([latest]: readonly Run[]) => {
    if (latest !== undefined && isLeft(latest, { ...podcast, held })) {
      add({ episode: latest.at, runs, ended: [] });
    }
  };
  let state = runs;
  if (from === null && resumes) playsOn(runs);
  if (from !== null) {
    held.add(from);
    const [latest] = runs;
    const own = runs.find(({ at }) => at === from);
    if (own !== undefined) state = [own, ...runs.filter((run) => run !== own)];
    else if (latest !== undefined && isBehind(latest, from, podcast)) {
      playsOn(runs);
    } else {
      const went = playOn(runs, from, podcast, now, { since });
      const started = went.runs[0]!.id === null && went.runs.length > runs.length;
      if (!started || !keepsGoing || latest === undefined) goes(went);
    }
  }
  while (steps.length < most) {
    const went = goOn(state, { ...podcast, held }, now);
    if (went === null) break;
    add(went);
  }
  return steps;
}

/**
 * Play on a podcast: its latest run goes on with the episode it is on while that is unfinished, else with
 * the next. With none it starts from the top of the page, and all played, over. Null for no episodes.
 */
export function resume(runs: readonly Run[], podcast: Podcast, now: number): Went | null {
  const [latest] = runs;
  if (latest !== undefined && isLeft(latest, podcast)) {
    return { episode: latest.at, runs, ended: [] };
  }
  const next = goOn(runs, podcast, now);
  if (next !== null) return next;
  const top = inWay(wayOf(podcast), podcast).find((id) => !podcast.held.has(id));
  if (top === undefined) return null;
  return { episode: top, runs: [starting(top, wayOf(podcast), now, podcast)], ended: idsOf(runs) };
}
