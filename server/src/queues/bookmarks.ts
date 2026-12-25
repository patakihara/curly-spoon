/**
 * A person's runs (`store/runs.ts`) as their devices play: what follows an episode by them (`runs.ts`),
 * and which one a play starts, goes on with or moves.
 *
 * Play on an episode or a book, on its own, starts a run or goes on with one. What a queue comes to by
 * itself, by Next, Back or a jump, moves the run that leads there: an episode autoplay picked is the next
 * of its run, or the first of the one it starts. An episode that was queued moves a run only when it is
 * the next of it, so one put next, a playlist's or a digest's makes none. A book always has one: it is
 * its place. One come to at its start, or played from a chapter, elsewhere than its run is starts another.
 *
 * Whose it is counts, not on which device: only what is queued and what played there is a device's own.
 */
import type { MediaRef, QueuePosition } from '@auralis/schema';
import { episodesInOrder, indexedRow, type StoredRow } from '../libraryIndex/store.js';
import type { Db } from '../store/connection.js';
import { sortFor } from '../store/episodeSorts.js';
import { FINISHED_WITHIN_S } from '../store/heldProgress.js';
import type { AutoplayPicks, QueueEntry, SessionQueue, SessionValue } from '../store/listening.js';
import { type Finished, finishedTimes } from '../store/played.js';
import { endedOn, endRuns, keepRun, openRuns, type StoredRun } from '../store/runs.js';
import { queued } from './engine.js';
import { ahead, isBehind, playOn, resume, type Run, type Show, type Went } from './runs.js';

const same = (a: MediaRef, b: MediaRef) => a.source === b.source && a.id === b.id;

/** A show with the person's runs of it, the latest first, as `runs.ts` takes them. */
interface Known {
  show: Show;
  runs: Run[];
  stored: StoredRun[];
}

/** Whether `run` was heard to the end of what it is on, `length` seconds long. */
const isDone = (run: StoredRun, length: number | null, finishedAt = 0): boolean =>
  finishedAt > run.heardAt || (length !== null && run.ms >= (length - FINISHED_WITHIN_S) * 1000);

/**
 * What is known of a show for a person, on the device `s` is of. `finished` is what an upstream says
 * besides, and none of `without` is ever picked. Null for a show the index lacks.
 */
function known(
  db: Db,
  userId: string,
  showId: string,
  s: SessionValue | null,
  { finished: also = [], without }: Beyond = {},
): Known | null {
  const row = indexedRow(db, 'abs', showId);
  if (row?.kind !== 'show') return null;
  const episodes = episodesInOrder(db, showId, 'oldest');
  const lengths = new Map(episodes.map(({ id, duration }) => [id, duration]));
  const finished = finishedTimes(db, userId);
  for (const { id, at } of also) finished.set(id, Math.max(at, finished.get(id) ?? 0));
  const spoken = s?.queues.spoken;
  const held = spoken === undefined ? [] : [spoken.current, ...queued(spoken)];
  const stored = openRuns(db, userId, showId);
  return {
    stored,
    runs: stored.map((run) => ({
      id: run.id,
      at: run.episode!,
      direction: run.direction!,
      unplayedOnly: run.unplayedOnly,
      startedAt: run.startedAt,
      began: run.began!,
      done: isDone(run, lengths.get(run.episode!) ?? null, finished.get(run.episode!)),
    })),
    show: {
      oldest: episodes.map(({ id }) => id),
      newest: episodesInOrder(db, showId, 'newest').map(({ id }) => id),
      sort: sortFor(db, userId, row),
      finished,
      passed: new Map(
        (s?.history ?? [])
          .filter((h) => h.queue === 'spoken' && h.skipped !== true)
          .map((h) => [h.ref.id, h.playedAt]),
      ),
      held: new Set([
        ...held.flatMap((item) => item?.ref.id ?? []),
        ...(without === undefined ? [] : episodes.filter(without).map(({ id }) => id)),
      ]),
    },
  };
}

/** What a reader knows beyond the store. */
export interface Beyond {
  finished?: readonly Finished[];
  without?: (episode: StoredRow) => boolean;
}

/**
 * The next `most` episodes that play by themselves after `after` on the device `s` is of, with the runs
 * as each plays: those of the show its queue keeps going with, else of the show `after` is of. Null
 * when no episode follows.
 */
export function episodesAhead(
  db: Db,
  userId: string,
  s: SessionValue | null,
  after: MediaRef,
  most: number,
  now: number,
  beyond: Beyond = {},
): { show: string; steps: Went[] } | null {
  const row = indexedRow(db, after.source, after.id);
  const spoken = s?.queues.spoken;
  const own = row?.kind === 'episode' ? row.parentId : null;
  // One queued starts its run as it is put there: what is marked played meanwhile is passed over.
  const since = [...(spoken === undefined ? [] : queued(spoken)), spoken?.current].findLast(
    (item) => item != null && same(item.ref, after),
  )?.addedAt;
  const going = s?.queueStyle === 'auralis' ? s.queues.spoken.going : null;
  for (const show of new Set([going?.ref.id ?? null, own])) {
    const of = show === null ? null : known(db, userId, show, s, beyond);
    if (of === null) continue;
    const steps = ahead(of.runs, show === own ? after.id : null, of.show, most, now, {
      keepsGoing: show === going?.ref.id,
      ...(since === undefined ? {} : { since }),
    });
    if (steps.length > 0) return { show: show!, steps };
  }
  return null;
}

/** The episode Play on a show plays on the device `s` is of; null for a show with none, or no show. */
export function showPlays(
  db: Db,
  userId: string,
  s: SessionValue,
  show: MediaRef,
  now: number,
): MediaRef | null {
  const of = show.source === 'abs' ? known(db, userId, show.id, unheld(s), {}) : null;
  const went = of === null ? null : resume(of.runs, of.show, now);
  return went === null ? null : { source: 'abs', id: went.episode };
}

/** `s` with nothing in its spoken queue: Play may name what waits there. */
const unheld = (s: SessionValue): SessionValue => ({
  ...s,
  queues: {
    ...s.queues,
    spoken: { ...s.queues.spoken, current: null, user: [], context: null, line: [] },
  },
});

/**
 * How what plays now came to: Play on an item, on its show, from a place in it, or on several at once,
 * which makes no run; else the queue moved to it.
 */
export type Came = 'play' | 'show' | 'from' | 'several' | 'moved';

/** Where it plays, when the session does not say yet. */
export interface Spot {
  chapter: number | null;
  ms: number;
}

/**
 * Notes in the person's runs that the device went from `before` to `after` at `at`. True when a run
 * changed.
 */
export function followPlay(
  db: Db,
  userId: string,
  before: SessionValue,
  after: SessionValue,
  came: Came,
  at: number,
  spot?: Spot,
): boolean {
  const { current: item, position } = after.queues.spoken;
  if (after.active !== 'spoken' || item === null || item.list !== undefined) return false;
  if (came === 'several') return false;
  const row = indexedRow(db, item.ref.source, item.ref.id);
  const left = leftIn(before, after);
  const ms = spot?.ms ?? position?.ms ?? null;
  if (row?.kind === 'book') {
    const chapter = spot === undefined ? (item.chapter ?? null) : spot.chapter;
    return followBook(db, userId, row, left.queue.current, { chapter, ms: ms ?? 0 }, came, at, {
      atStart: (chapter ?? 0) === 0 && item.replayOf === undefined,
    });
  }
  if (row?.kind !== 'episode' || row.parentId === null) return false;
  if (came === 'moved' && left.queue.current !== null && same(left.queue.current.ref, item.ref)) {
    return false;
  }
  const s = { ...before, queues: { ...before.queues, spoken: left.queue } };
  const of = known(db, userId, row.parentId, came === 'show' ? unheld(s) : s);
  if (of === null) return false;
  if (came === 'moved') {
    const found = movedTo(db, userId, s, left.picks, after, row, of, at);
    if (found === null) return false;
    keep(db, userId, row, found, ms, at);
    return true;
  }
  const shown = came === 'show' ? resume(of.runs, of.show, at) : null;
  const went = shown?.episode === row.id ? shown : playOn(of.runs, row.id, of.show, at);
  keep(db, userId, row, { went, stored: of.stored }, ms, at);
  return true;
}

/** The runs after a move, and those the store holds. */
interface Found {
  went: Went;
  stored: readonly StoredRun[];
}

/** The spoken queue `after` left behind, or the one put aside it brought back, with autoplay's picks. */
function leftIn(
  before: SessionValue,
  after: SessionValue,
): { queue: SessionQueue; picks: AutoplayPicks | null } {
  const back =
    before.spokenDigest === after.spokenDigest
      ? undefined
      : before.saved.find(({ owner }) => owner === after.spokenDigest);
  return back === undefined
    ? { queue: before.queues.spoken, picks: before.autoplay.spoken }
    : { queue: back.queue, picks: back.autoplay };
}

/**
 * The runs once `s` went on to `episode` by itself, by Next, by Back or by a jump; null when that moves
 * none: it was queued, and is where no run is and none goes next.
 */
function movedTo(
  db: Db,
  userId: string,
  s: SessionValue,
  picks: AutoplayPicks | null,
  after: SessionValue,
  episode: StoredRow,
  { runs, show, stored }: Known,
  at: number,
): Found | null {
  const { current: left } = s.queues.spoken;
  const item = after.queues.spoken.current!;
  const onto = (run: Run): Found => ({
    went: {
      episode: episode.id,
      runs: [{ ...run, at: episode.id }, ...runs.filter((other) => other !== run)],
      ended: [],
    },
    stored,
  });
  const line = queued(s.queues.spoken);
  const was = line.find(({ itemId }) => itemId === item.itemId);
  const isQueued = was !== undefined || line.some(({ ref }) => same(ref, item.ref));
  if (!isQueued && item.replayOf === undefined) {
    // Autoplay's: the runs go on as they did when it was picked, over those a jump passed.
    const from = picks?.after.ref ?? left?.ref;
    const steps =
      from === undefined
        ? undefined
        : episodesAhead(db, userId, s, from, 1 + (picks?.picks.length ?? 0), at)?.steps;
    const went = steps?.find((step) => step.episode === episode.id);
    if (went !== undefined) return { went, stored };
  }
  const there = runs.find((run) => run.at === episode.id);
  if (there !== undefined) return onto(there);
  const leaves = runs.find((run) => run.at === left?.ref.id);
  if (item.replayOf !== undefined || was?.walk !== undefined) {
    // Back to where a run ended as another went on, that one is taken up again.
    const played = s.history.find(({ seq }) => seq === item.replayOf);
    const ended = played === undefined ? null : endedOn(db, userId, episode.id, played.playedAt);
    if (ended !== null) {
      const { id, direction, unplayedOnly, startedAt, began } = ended;
      const run = { id, direction: direction!, unplayedOnly, startedAt, began: began! };
      return { ...onto({ ...run, at: episode.id, done: false }), stored: [...stored, ended] };
    }
    return leaves === undefined ? null : onto(leaves);
  }
  if (isQueued) {
    const went = playOn(runs, episode.id, show, at);
    return went.runs[0]!.id === null ? null : { went, stored };
  }
  return leaves === undefined ? { went: playOn(runs, episode.id, show, at), stored } : onto(leaves);
}

/**
 * Where a run before the latest of its show was left in `episode`, which autoplay plays as that one takes
 * over: the run's own place, at `now` when the latest has been through the episode since, so its place
 * there does not stand. Null for an episode no such run is on, and one played from its start.
 */
export function placeLeft(
  db: Db,
  userId: string,
  s: SessionValue,
  { source, id }: MediaRef,
  now: number,
): QueuePosition | null {
  const row = source === 'abs' ? indexedRow(db, source, id) : undefined;
  if (row?.kind !== 'episode' || row.parentId === null) return null;
  const at = openRuns(db, userId, row.parentId).findIndex(({ episode }) => episode === id);
  const of = at < 1 ? null : known(db, userId, row.parentId, s);
  if (of === null || of.runs[at]!.done) return null;
  const { ms, heardAt } = of.stored[at]!;
  const isPassed = of.runs.slice(0, at).some((run) => isBehind(run, id, of.show));
  if (isPassed) return { ms, takenAt: now };
  // One it was only just started in says nothing of where the person was before.
  return ms === 0 ? null : { ms, takenAt: heardAt };
}

/** Keeps the run that went on, now on `episode` at `ms`, and ends those that ended. */
function keep(
  db: Db,
  userId: string,
  episode: StoredRow,
  { went, stored }: Found,
  ms: number | null,
  at: number,
): void {
  const [run] = went.runs;
  const was = stored.find(({ id }) => id === run!.id);
  const stays = was?.episode === episode.id && !run!.done;
  keepRun(db, userId, {
    id: run!.id,
    kind: 'show',
    title: episode.parentId!,
    episode: episode.id,
    began: run!.began,
    chapter: null,
    ms: ms ?? (stays ? was.ms : 0),
    direction: run!.direction,
    unplayedOnly: run!.unplayedOnly,
    listened: was?.listened ?? 0,
    startedAt: run!.startedAt,
    heardAt: latestOf(stored, run!.id, was, at),
    endedAt: null,
  });
  endRuns(db, userId, went.ended, at);
}

/** When a run heard at `at` was last heard: past every other, unless one was heard later than that. */
function latestOf(
  stored: readonly StoredRun[],
  id: string | null,
  was: StoredRun | undefined,
  at: number,
): number {
  const others = Math.max(0, ...stored.filter((run) => run.id !== id).map((run) => run.heardAt));
  return Math.max(was?.heardAt ?? 0, at === others ? at + 1 : at);
}

function followBook(
  db: Db,
  userId: string,
  book: StoredRow,
  left: QueueEntry | null,
  { chapter, ms }: Spot,
  came: Came,
  at: number,
  { atStart }: { atStart: boolean },
): boolean {
  const stored = openRuns(db, userId, book.id);
  const [latest] = stored;
  const inIt = left !== null && left.ref.source === book.source && left.ref.id === book.id;
  if (came === 'moved' && inIt && (left.chapter ?? null) === chapter) return false;
  const done =
    latest !== undefined && isDone(latest, book.duration, finishedTimes(db, userId).get(book.id));
  /** Whether what plays now goes on with the latest run. */
  const goes = (run: StoredRun): boolean => {
    if (came === 'moved' && inIt) return true;
    if (done) return false;
    // From its start again, though the run was past it: it was finished elsewhere.
    if (came === 'play' || came === 'show') return ms > 0 || run.ms === 0;
    // Moved on to from something else, past its start, it is the rest of what was playing.
    return run.chapter === chapter || (came === 'moved' && !atStart);
  };
  const run = latest !== undefined && goes(latest) ? latest : undefined;
  keepRun(db, userId, {
    id: run?.id ?? null,
    kind: 'book',
    title: book.id,
    episode: null,
    began: null,
    chapter,
    ms,
    direction: null,
    unplayedOnly: false,
    listened: run?.listened ?? 0,
    startedAt: run?.startedAt ?? at,
    heardAt: latestOf(stored, run?.id ?? null, run, at),
    endedAt: null,
  });
  if (done && run === undefined) endRuns(db, userId, [latest.id], at);
  return true;
}

/**
 * Notes that a person was at `ms` in `entry` at `at`, having listened `seconds` more: in the run on that
 * episode, or in the book's latest. What was heard before the run was last heard adds only its seconds.
 */
export function hearRun(
  db: Db,
  userId: string,
  entry: QueueEntry,
  ms: number,
  seconds: number,
  at: number,
): void {
  if (entry.ref.source !== 'abs') return;
  const row = indexedRow(db, 'abs', entry.ref.id);
  const title = row?.kind === 'episode' ? row.parentId : (row?.id ?? null);
  if (title === null) return;
  const run = openRuns(db, userId, title).find(
    ({ kind, episode }) => kind === 'book' || episode === entry.ref.id,
  );
  if (run === undefined) return;
  const place =
    at < run.heardAt
      ? {}
      : { ms, heardAt: at, ...(run.kind === 'book' ? { chapter: entry.chapter ?? null } : {}) };
  keepRun(db, userId, { ...run, ...place, listened: run.listened + Math.max(0, seconds) });
}
