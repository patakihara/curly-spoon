/**
 * What follows an episode in its show, by the person's runs of it. A run is one listen and its place: the
 * episode it is on, and the way it goes. Pure: what is known of the show and of the runs is handed in,
 * and what comes back says which run went on, and which ended.
 *
 * A run that began on an episode not finished then goes on to the next one its way that never was. One that
 * began on a finished episode is a relisten, and goes on through all of them, finished or not. Either
 * passes over what was finished, or played on this device, after it began, and what is queued already.
 * Once nothing is left its way, the run before it goes on where it was left, its episode first while
 * unfinished, and it has ended; with no run left, the first unplayed from the top of the page starts one,
 * going the way the page is sorted.
 *
 * Play on an episode starts a run towards newer ones, however the page is sorted by date: with none of
 * those left it has nothing left its way, and the rules above say what follows. On a page sorted at
 * random it goes on down the page. Changing the page's order later, or shuffling it again, turns no run
 * round by itself; Play pressed on the page then does (`turned`), unless both go by date.
 */
import type { ShowSort } from '@auralis/schema';
import { type Stories, together } from '../libraryIndex/parts.js';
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
}

/** A show's episodes by their ids, and what is known of them for one person. */
export interface Show {
  /** By date, the parts of each of its `stories` together. */
  oldest: readonly string[];
  newest: readonly string[];
  stories: Stories;
  /** What an episode keeps its place in a random order by, from its id. */
  keptId: (episode: string) => string;
  /** How its page is sorted for them. */
  sort: ShowSort;
  /** What a random `sort` is made of; null in any other. */
  seed: number | null;
  /** Those ever finished or marked played, each with when it last was. */
  finished: ReadonlyMap<string, number>;
  /** The same ones, each with when it first was. */
  firstFinished: ReadonlyMap<string, number>;
  /** Those that played on this device, each with when its last play ended. */
  passed: ReadonlyMap<string, number>;
  /** Those never to be picked: queued already, or gone from the show, which a run is still on. */
  held: ReadonlySet<string>;
}

/** An episode plays, and the runs then: the one that went on or started first, then the rest. */
export interface Went {
  episode: string;
  runs: readonly Run[];
  /** The ids of the runs that ended. */
  ended: readonly string[];
}

/** The show's episodes the way a run goes. */
const inWay = ({ direction, seed }: Way, show: Show): readonly string[] =>
  seed !== null
    ? together(shuffled(show.oldest, seed, show.keptId), show.stories, (id) => id)
    : direction === 'newer'
      ? show.oldest
      : show.newest;

/** The way the show's page goes, from its top. */
const wayOf = ({ sort, seed }: Show): Way => ({
  direction: sort === 'newest' ? 'older' : 'newer',
  seed: sort === 'random' ? seed : null,
});

/**
 * `runs`, the latest first, as Play is pressed on the show's page: where the latest goes in another random
 * order than the page, or only one of them is random, it goes on from its episode down the page, or towards
 * newer ones on a page sorted by date.
 */
export function turned(runs: readonly Run[], show: Show): Run[] {
  const { seed } = wayOf(show);
  return runs.map((run, n) =>
    n > 0 || run.seed === seed ? run : { ...run, direction: 'newer', seed, began: run.at },
  );
}

/** The next episode `run` goes on to; null when nothing is left its way. */
function nextIn(run: Run, show: Show): string | null {
  const order = inWay(run, show);
  const at = order.indexOf(run.at);
  if (at === -1) return null;
  const since = (times: ReadonlyMap<string, number>, id: string) =>
    (times.get(id) ?? 0) > run.startedAt;
  const left = order
    .slice(at + 1)
    .filter((id) => !show.held.has(id) && !since(show.finished, id) && !since(show.passed, id));
  return left.find((id) => !run.unplayedOnly || !show.finished.has(id)) ?? null;
}

/** Whether `run` has the episode it is on to play still. */
const isLeft = ({ at, done }: Run, show: Show): boolean =>
  !done && show.oldest.includes(at) && !show.held.has(at);

/** A run that begins on `at` at `now`: a relisten when that was finished before. */
const starting = (at: string, way: Way, now: number, { firstFinished }: Show): Run => ({
  id: null,
  at,
  ...way,
  unplayedOnly: (firstFinished.get(at) ?? Infinity) > now,
  startedAt: now,
  began: at,
  done: false,
});

const idsOf = (runs: readonly Run[]) => runs.flatMap(({ id }) => id ?? []);

/**
 * What follows once `runs`, the latest first, have the first of them go on. One taking over from it plays
 * the episode it was left in first.
 */
function goOn(runs: readonly Run[], show: Show, now: number): Went | null {
  for (const [n, run] of runs.entries()) {
    const next = n > 0 && isLeft(run, show) ? run.at : nextIn(run, show);
    if (next === null) continue;
    return {
      episode: next,
      runs: [{ ...run, at: next, done: false }, ...runs.slice(n + 1)],
      ended: idsOf(runs.slice(0, n)),
    };
  }
  const heard = new Set(runs.filter(({ done }, n) => n === 0 || done).map(({ at }) => at));
  const top = inWay(wayOf(show), show).find(
    (id) => !show.finished.has(id) && !show.passed.has(id) && !show.held.has(id) && !heard.has(id),
  );
  if (top === undefined) return null;
  return { episode: top, runs: [starting(top, wayOf(show), now, show)], ended: idsOf(runs) };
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
  show: Show,
  now: number,
  { since = now, goesOn = false } = {},
): Went {
  const [latest] = runs;
  if (latest?.at === episode && (goesOn || !latest.done)) return { episode, runs, ended: [] };
  // Queued, it is held, and still what comes next once it plays.
  const held = new Set([...show.held].filter((id) => id !== episode));
  const next = latest === undefined ? null : goOn(runs, { ...show, held }, now);
  if (next?.episode === episode && (latest!.done || next.runs[0]!.id === latest!.id)) return next;
  const way: Way = { ...wayOf(show), direction: 'newer' };
  return {
    episode,
    runs: [starting(episode, way, since, show), ...runs],
    ended: [],
  };
}

/** Whether `run` has been through `episode`: it is from where it began up to, not on, where it is. */
export function isBehind(run: Run, episode: string, show: Show): boolean {
  const order = inWay(run, show);
  const [began, at, on] = [run.began, episode, run.at].map((id) => order.indexOf(id));
  return began! !== -1 && began! <= at! && at! < on!;
}

/**
 * The next `most` episodes that play by themselves after `from`, in order, each with the runs as they
 * are once it plays. The run on `from` goes on, or the latest when `from` comes next in it or is one it
 * has been through, as on a device left behind: that one resumes. Else one starts at `from`, unless the
 * show `keepsGoing`, whose latest run goes on past a single episode; what was heard `since` counts as
 * heard in it. With no `from` the latest goes on, with the episode it is on first when it `resumes` and
 * that is unfinished.
 */
export function ahead(
  runs: readonly Run[],
  from: string | null,
  show: Show,
  most: number,
  now: number,
  { keepsGoing = false, resumes = false, since = now } = {},
): Went[] {
  const held = new Set(show.held);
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
    if (latest !== undefined && isLeft(latest, { ...show, held })) {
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
    else if (latest !== undefined && isBehind(latest, from, show)) {
      playsOn(runs);
    } else {
      const went = playOn(runs, from, show, now, { since });
      const started = went.runs[0]!.id === null && went.runs.length > runs.length;
      if (!started || !keepsGoing || latest === undefined) goes(went);
    }
  }
  while (steps.length < most) {
    const went = goOn(state, { ...show, held }, now);
    if (went === null) break;
    add(went);
  }
  return steps;
}

/**
 * Play on a show: its latest run goes on with the episode it is on while that is unfinished, else with
 * the next. With none it starts from the top of the page, and all played, over. Null for no episodes.
 */
export function resume(runs: readonly Run[], show: Show, now: number): Went | null {
  const [latest] = runs;
  if (latest !== undefined && isLeft(latest, show)) {
    return { episode: latest.at, runs, ended: [] };
  }
  const next = goOn(runs, show, now);
  if (next !== null) return next;
  const top = inWay(wayOf(show), show).find((id) => !show.held.has(id));
  if (top === undefined) return null;
  return { episode: top, runs: [starting(top, wayOf(show), now, show)], ended: idsOf(runs) };
}
