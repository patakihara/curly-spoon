/**
 * What playing a listening list or a playlist plays: its unplayed entries in its order, from the
 * one asked for onwards, as one item for the spoken queue. A book enters as its chapters (read
 * beforehand, as for any play), a show as its unplayed episodes in the show's own order, and an
 * episode as itself. A finished book, a show with nothing left, and a played episode are left out,
 * unless it is the one asked for: that plays from its beginning, a show as all its episodes. A
 * music list plays its songs in its order, as one item for the music queue, all of them, so that a list
 * kept shuffled takes in those before the one asked for too: a song is never skipped as played. A list
 * play plays from the list.
 */
import { type MediaRef, mediaRefKey } from '@auralis/schema';
import { episodesInOrder, type StoredRow } from '../libraryIndex/store.js';
import { Refusal } from '../route.js';
import type * as store from '../store/lists.js';
import { played, type Reader, reachable, songs, TAKES } from './reader.js';
import type { Expansion } from '../store/queueEntries.js';

export const nothingToPlay = () => new Refusal(400, 'nothing_to_play');

const refOf = (row: StoredRow): MediaRef => ({ source: row.source, id: row.id });

/** Whether a row has something left to play: a show an unplayed episode, else itself unplayed. */
const left = (r: Reader, row: StoredRow): boolean =>
  row.kind === 'show' ? episodesInOrder(r.db, row.id).some((e) => !played(r, e)) : !played(r, row);

/** One of a list's entries, tapped where its page showed it `at`, by index. */
export interface Tapped {
  ref: MediaRef;
  at?: number | undefined;
}

/**
 * What a list play plays, before it is expanded: the refs, which of them is first, when one was asked
 * for or none is shuffled, and whether that starts over a finished entry.
 */
export interface ListRun {
  refs: MediaRef[];
  start: number | undefined;
  again: boolean;
}

/**
 * The index of the one `tapped` among `refs`: where its page showed it, else the first the same; one gone
 * since goes in there again, and is null when nothing says where.
 */
export function tappedIn<T>(
  things: readonly T[],
  { ref, at }: Tapped,
  refOf: (thing: T) => MediaRef,
  gone: () => T | undefined,
): { things: readonly T[]; index: number } | null {
  const isIt = (thing: T | undefined) =>
    thing !== undefined && mediaRefKey(refOf(thing)) === mediaRefKey(ref);
  const index = at !== undefined && isIt(things[at]) ? at : things.findIndex(isIt);
  if (index !== -1) return { things, index };
  const thing = at === undefined ? undefined : gone();
  if (at === undefined || thing === undefined) return null;
  const there = Math.min(at, things.length);
  return { things: things.toSpliced(there, 0, thing), index: there };
}

/**
 * What `list` plays: its entries with something left, with the one `tapped` first of them to play.
 * 'gone' when that is not on it and nothing says where it was, 'empty' when nothing is left.
 */
export function listRun(
  r: Reader,
  list: store.StoredList,
  tapped: Tapped | undefined,
): ListRun | 'gone' | 'empty' {
  if (list.kind === 'music') {
    const refs = songs(r, list.items).map((song) => song.ref);
    if (tapped === undefined)
      return refs.length === 0 ? 'empty' : { refs, start: undefined, again: false };
    const found = tappedIn(
      refs,
      tapped,
      (ref) => ref,
      () => songs(r, [tapped.ref])[0]?.ref,
    );
    return found === null ? 'gone' : { refs: [...found.things], start: found.index, again: false };
  }
  const taken = (refs: readonly MediaRef[]) =>
    reachable(r, refs).filter((row) => TAKES[list.kind].includes(row.kind));
  const rows = taken(list.items);
  const found =
    tapped === undefined
      ? { things: rows, index: rows.findIndex((row) => left(r, row)) }
      : tappedIn(rows, tapped, refOf, () => taken([tapped.ref])[0]);
  if (found === null) return 'gone';
  if (found.index === -1) return 'empty';
  const first = found.things[found.index]!;
  const again = !left(r, first);
  const refs = [
    first,
    ...found.things.slice(found.index + 1).filter((row) => left(r, row)),
  ].flatMap((row) =>
    row.kind === 'show'
      ? episodesInOrder(r.db, row.id)
          .filter((e) => (again && row === first) || !played(r, e))
          .map(refOf)
      : [refOf(row)],
  );
  return { refs, start: 0, again };
}

/** A run's refs as one whole thing for the queue their kind plays on; null when none can be queued. */
export function listExpansion(
  listId: string,
  refs: readonly MediaRef[],
  expand: (ref: MediaRef) => Expansion | null,
): Expansion | null {
  const parts = refs.flatMap((ref) => expand(ref) ?? []);
  const [first] = parts;
  if (first === undefined) return null;
  return {
    kind: first.kind,
    entries: parts.flatMap((p) => p.entries),
    from: { kind: 'list', list: listId },
  };
}

/** Whether a play of `list` plays this entry of a playlist or a music list, wherever it begins. */
export function plays(r: Reader, list: store.StoredList, ref: MediaRef): boolean {
  if (list.kind === 'music') return songs(r, [ref]).length > 0;
  return reachable(r, [ref]).some((row) => left(r, row));
}
