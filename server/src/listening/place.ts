/**
 * Where a person is in a book or an episode, the one answer Play, a session, lists, pages, Browse and the
 * YouTube sync go by: the newest of what their own Audiobookshelf says, what Auralis holds or marked played,
 * this device's place in it and, for a book, their latest run, which a Next moves on with nothing told of a place. What
 * finished means, over or to be started again, is the asker's to say.
 */
import type { MediaRef, QueuePosition } from '@auralis/schema';
import { indexedRow } from '../libraryIndex/store.js';
import { heldOf, heldProgressOf } from '../store/heldProgress.js';
import { playedMark } from '../store/played.js';
import { type AbsAccess, type Heard, type Stand, withStanding } from '../upstream/reach.js';
import { chapterIn, placeInRun, type Reads } from '../runs/follow.js';

/** The newer of two positions in the same item, the second of two of one date; either may be missing. */
export function newer<T extends QueuePosition>(a: T | null, b: T | null): T | null {
  if (a === null) return b;
  if (b === null) return a;
  return a.takenAt > b.takenAt ? a : b;
}

/** Where Auralis holds a person to be in an item; null when it holds nothing. */
function heldStand({ db, userId }: Reads, ref: MediaRef): Stand | null {
  const held = heldOf(db, userId, ref);
  if (held === undefined) return null;
  const { position, duration, updatedAt: takenAt, finished } = held;
  const share = duration > 0 ? position / duration : 0;
  return { ms: Math.round(position * 1000), takenAt, finished, share };
}

/** An episode marked played, as being done with it then; null for no mark. */
function markStand({ db, userId }: Reads, ref: MediaRef): Stand | null {
  const mark = playedMark(db, userId, ref);
  return mark === undefined ? null : { ms: 0, takenAt: mark.at, finished: true, share: 1 };
}

/** Where a person was last said to be in an item, `own` being by their own account; their runs say more. */
export const toldPlace = (reads: Reads, ref: MediaRef, own: Stand | null): Stand | null =>
  newer(heldStand(reads, ref), own);

/** What the asker knows of a person's place in an item beyond the store. */
export interface Known {
  /** Where their own account has them; null when it says nothing. */
  own: Stand | null;
  /** Where the device asking has them. */
  here?: Stand | null;
  /** A book's chapters, for a run that is only on one; without them such a run says nothing. */
  chapters?: readonly { start: number }[] | null;
}

export function placeOf(
  reads: Reads,
  ref: MediaRef,
  { own, here = null, chapters = null }: Known,
): Stand | null {
  // Audiobookshelf's own word stands over what it was told at that date: it may call that finished.
  const known = newer(newer(heldStand(reads, ref), here), own);
  const told = newer(known, markStand(reads, ref));
  const run = ref.source === 'abs' ? placeInRun(reads, ref.id, chapters) : null;
  if (told === null || run === null) return told ?? run;
  // In a chapter it was only just moved on to, where they were in it before stands.
  const isIn =
    run.isStart &&
    !told.finished &&
    chapters !== null &&
    chapterIn(chapters, told.ms) === chapterIn(chapters, run.ms);
  return isIn || told.takenAt > run.takenAt ? told : run;
}

/**
 * What a person may open and how they stand, as it shows everywhere: `own`, their Audiobookshelf's, with
 * their place in each book and episode as `placeOf` has it. With `household` they may open every library;
 * without it, only what `own` opens. Null when there is neither.
 */
export function accessOf(
  reads: Reads,
  own: AbsAccess | null,
  household: boolean,
): AbsAccess | null {
  if (own === null && !household) return null;
  const { db } = reads;
  const heardHere = [...heldProgressOf(db, reads.userId, 'abs')]
    .filter(([, held]) => held.finished || held.position > 0)
    .map(([id, held]): Heard => ({ id, updatedAt: held.updatedAt }));
  const heard = new Map((own?.heard ?? []).map((one) => [one.id, one]));
  for (const one of heardHere) {
    const theirs = heard.get(one.id);
    if (theirs === undefined || (theirs.updatedAt ?? 0) < (one.updatedAt ?? 0)) {
      heard.set(one.id, one);
    }
  }
  const holders = heardHere.map(({ id }) => indexedRow(db, 'abs', id)?.parentId ?? id);
  return withStanding({
    open: (libraryId) => household || (own?.open(libraryId) ?? false),
    stand: (id) => placeOf(reads, { source: 'abs', id }, { own: own?.stand(id) ?? null }),
    mark: (id) => playedMark(db, reads.userId, { source: 'abs', id }),
    finished: own?.finished ?? [],
    heard: [...heard.values()],
    begun: [...new Set([...(own?.begun ?? []), ...holders])],
    showOf: (id) => own?.showOf(id) ?? null,
    hidden: (id) => own?.hidden(id) ?? false,
    seriesHidden: (seriesId) => own?.seriesHidden(seriesId) ?? false,
  });
}
