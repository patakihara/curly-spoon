/**
 * How a digest plays: a mix Auralis generates, of one new, unplayed episode from each of its shows in
 * turn. The show whose first episode to play came out first goes first, or last in a digest that plays
 * newest first, and shows of one moment by their ids; from then on `turns.ts` has the order.
 *
 * It has a run of its own in each show, whichever device it plays on, and moves no other. A run keeps what
 * a play of the digest passed over away until the digest is played anew: while it is where it began, all of
 * the show is still to come, that episode first; from where it moved on to, only what follows and what came
 * out since. An episode heard out leaves by its being played, so it moves a run only where something was
 * passed over.
 */
import { indexedRow, type StoredRow } from '../libraryIndex/store.js';
import type { Reads } from '../runs/follow.js';
import type { SessionItem } from '../store/listeningSessions.js';
import { type StoredList, turnsOf } from '../store/lists.js';
import { digestRun, dropRun, keepRun, type StoredRun } from '../store/runs.js';
import type { Titles } from './mixes.js';
import { turns } from './turns.js';

const orderOf = ({ order }: StoredList) => order ?? 'oldest';

/**
 * The next `most` episodes of `digest` once all `held`, the entries of the queue it keeps going, have played.
 * `anew`, as a play of it from its page has them.
 */
export function digestAhead(
  { db }: Reads,
  digest: StoredList,
  held: readonly SessionItem[],
  most: number,
  titles: Pick<Titles, 'news' | 'hasPlayed'>,
  { anew = false } = {},
): StoredRow[] {
  const isHeld = new Set(held.map(({ ref }) => ref.id));
  const left = new Map<string, StoredRow[]>();
  for (const [show, episodes] of titles.news(digest)) {
    const its = goingOn(digest, episodes, digestRun(db, digest.id, show), anew).filter(
      (episode) => !isHeld.has(episode.id) && !titles.hasPlayed(episode),
    );
    if (its.length > 0) left.set(show, its);
  }
  const direction = orderOf(digest) === 'oldest' ? 1 : -1;
  const shows = [...left].sort(
    ([a, [first]], [b, [other]]) =>
      direction * (first!.publishedAt! - other!.publishedAt!) || (a < b ? -1 : 1),
  );
  const waiting = held.flatMap(({ list, ref }) =>
    list === digest.id ? (indexedRow(db, ref.source, ref.id)?.parentId ?? []) : [],
  );
  return turns(
    shows.map(([show]) => show),
    turnsOf(db, digest.id),
    waiting,
    (show) => left.get(show)!.shift() ?? null,
    most,
  );
}

/** Those of `episodes`, a show's new ones in the digest's order, that its `run` there has yet to come to. */
function goingOn(
  digest: StoredList,
  episodes: readonly StoredRow[],
  run: StoredRun | null,
  anew: boolean,
): readonly StoredRow[] {
  if (run === null || (anew && run.endedAt !== null)) return episodes;
  const at = episodes.findIndex(({ id }) => id === run.episode);
  if (at === -1) {
    // It is new no more, or its server lacks it: what came out past it follows.
    const { published } = run;
    const isWhereItBegan = run.endedAt === null && run.began === run.episode;
    if (published === null || anew || isWhereItBegan) return episodes;
    const isPast = ({ publishedAt }: StoredRow) =>
      orderOf(digest) === 'oldest' ? publishedAt! > published : publishedAt! < published;
    return episodes.filter(isPast);
  }
  // What came out since was not passed over. With the newest first, one older than what comes right after it
  // is an earlier part of the same story, which a new part brings along.
  const isSince = (n: number): boolean => {
    const { createdAt, publishedAt } = episodes[n]!;
    if (createdAt > run.heardAt) return true;
    const next = episodes[n + 1];
    if (orderOf(digest) === 'oldest' || next === undefined) return false;
    return publishedAt! < next.publishedAt! && isSince(n + 1);
  };
  const goesOn = (from: number) => episodes.filter((_, n) => n >= from || isSince(n));
  if (run.endedAt !== null) return goesOn(at + 1);
  return anew || run.began === run.episode
    ? [episodes[at]!, ...episodes.toSpliced(at, 1)]
    : goesOn(at);
}

/** Puts the digest's run of the show of `episode` there. `heardAt` is when it last passed something over. */
function put(
  { db, userId }: Reads,
  digest: StoredList,
  episode: StoredRow,
  run: StoredRun | null,
  at: number,
  endedAt: number | null,
  heardAt = run?.heardAt ?? at,
): void {
  keepRun(
    db,
    userId,
    {
      id: run?.id ?? null,
      kind: 'show',
      title: episode.parentId!,
      episode: episode.id,
      published: episode.publishedAt,
      began: run?.began ?? episode.id,
      chapter: null,
      ms: 0,
      direction: orderOf(digest) === 'oldest' ? 'newer' : 'older',
      seed: null,
      unplayedOnly: true,
      listened: 0,
      listed: false,
      startedAt: run?.startedAt ?? at,
      heardAt,
      endedAt,
    },
    digest.id,
  );
}

/** Whether `episode` stands before what `run` is on, in the digest's order of the show. */
function isBefore(reads: Reads, digest: StoredList, episode: StoredRow, run: StoredRun): boolean {
  const order = reads.episodes(episode.parentId!)[orderOf(digest)];
  const [at, on] = [episode.id, run.episode].map((id) => order.findIndex((one) => one.id === id));
  return at! < on!;
}

/**
 * Notes that `episode` plays as the digest's. That starts its run of the show, or where the digest went
 * `forward` to it, past what that run ended on, moves it there. One that came out since may stand before that.
 */
export function beginIn(
  reads: Reads,
  digest: StoredList,
  episode: StoredRow,
  forward: boolean,
  at: number,
): void {
  const run = digestRun(reads.db, digest.id, episode.parentId!);
  if (run !== null && (run.endedAt === null || !forward || isBefore(reads, digest, episode, run))) {
    return;
  }
  put(reads, digest, episode, run, at, null);
}

/**
 * Notes that the digest is done with `episode`: it was marked played, and leaves by that, or was passed over,
 * and so is all before it in its show.
 */
export function endIn(
  reads: Reads,
  digest: StoredList,
  episode: StoredRow,
  marked: boolean,
  at: number,
): void {
  const { db } = reads;
  const run = digestRun(db, digest.id, episode.parentId!);
  if (marked) {
    if (run === null || run.episode !== episode.id) return;
    // Nothing of the show was passed over yet.
    if (run.began === episode.id) dropRun(db, run.id);
    else put(reads, digest, episode, run, at, at);
    return;
  }
  const heardAt = Math.max(run?.heardAt ?? 0, at);
  if (run !== null && isBefore(reads, digest, episode, run)) {
    keepRun(db, reads.userId, { ...run, heardAt }, digest.id);
  } else put(reads, digest, episode, run, at, at, heardAt);
}
