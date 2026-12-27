/**
 * How a mix plays: one chapter of a book, or one episode of a show, from each of its titles in turn, as
 * `turns.ts` has the order. A title goes on from its latest run, and moves it on; a book with no run, from
 * where the person is in it.
 *
 * A playing mix is what keeps the spoken queue going, in every queue style, and its coming turns are
 * autoplay's picks. Its turns and the runs are the person's, whichever device they play on. A turn ends
 * once playback goes forward off its entry, by itself, by Next or by a jump, however much was heard; what
 * else is played, and Back, end none. While the mix keeps going, any entry of one of its titles is that
 * one's turn, and one a jump passed over has had its turn but stays where it is in its title.
 */
import type { MediaRef } from '@auralis/schema';
import { indexedRow, type StoredRow } from '../libraryIndex/store.js';
import {
  endChapter,
  endEpisode,
  isDone,
  type Reads,
  showAhead,
  unheld,
} from '../queues/bookmarks.js';
import { queued, sameEntry } from '../queues/engine.js';
import type { IndexLookup } from '../queues/lookup.js';
import type { QueueEntry, SessionValue } from '../store/listening.js';
import { endTurn, getList, type StoredList, turnsOf } from '../store/lists.js';
import { openRuns } from '../store/runs.js';
import { type Knows, placeIn } from './listening.js';
import { turns } from './turns.js';

/** What says which chapters books have, their chapters read first. */
export type Books = Pick<IndexLookup, 'expand' | 'at' | 'chapters'>;

/** The mix that keeps the spoken queue of `s` going; null for none, or one deleted since. */
export function mixGoing(reads: Reads, s: SessionValue): StoredList | null {
  const { going } = s.queues.spoken;
  const list = going?.kind === 'list' ? getList(reads.db, reads.userId, going.list) : null;
  return list?.kind === 'mix' ? list : null;
}

/** The book or the show an entry is of. */
const titleOf = (reads: Reads, { ref }: QueueEntry): string | null => {
  const row = indexedRow(reads.db, ref.source, ref.id);
  return row?.kind === 'episode' ? row.parentId : (row?.id ?? null);
};

/** What the spoken queue of `s` holds, the current entry first. */
const heldBy = ({ queues: { spoken } }: SessionValue): QueueEntry[] => [
  ...(spoken.current === null ? [] : [spoken.current]),
  ...queued(spoken),
];

/** The next `most` turns of `mix` once all that the spoken queue of `s` holds has played. */
export function mixAhead(
  reads: Reads,
  s: SessionValue,
  mix: StoredList,
  most: number,
  now: number,
  knows: Knows & { books: Books },
): QueueEntry[] {
  const refs = new Map(mix.items.map((ref) => [ref.id, ref]));
  const left = new Map<string, QueueEntry[]>();
  const take = (title: string): QueueEntry | null => {
    const its = left.get(title) ?? titleAhead(reads, s, refs.get(title)!, most, now, knows);
    left.set(title, its);
    return its.shift() ?? null;
  };
  const waiting = heldBy(s).flatMap((entry) => titleOf(reads, entry) ?? []);
  return turns([...refs.keys()], turnsOf(reads.db, mix.id), waiting, take, most);
}

/**
 * What Play on `mix` plays: the entry of the title whose turn it is, or of the one `tapped`. A turn that
 * was interrupted is still that title's. Null when nothing is left, or the mix has no such title.
 */
export function mixPlays(
  reads: Reads,
  s: SessionValue,
  mix: StoredList,
  tapped: MediaRef | undefined,
  now: number,
  knows: Knows & { books: Books },
): QueueEntry | null {
  const items = mix.items.filter(({ id }) => tapped === undefined || id === tapped.id);
  return mixAhead(reads, unheld(s), { ...mix, items }, 1, now, knows)[0] ?? null;
}

/** The next `most` entries of one title, from its latest run; what the queue holds already is passed over. */
function titleAhead(
  reads: Reads,
  s: SessionValue,
  ref: MediaRef,
  most: number,
  now: number,
  knows: Knows & { books: Books },
): QueueEntry[] {
  const row = indexedRow(reads.db, ref.source, ref.id);
  if (row === undefined || !knows.plays(row)) return [];
  if (row.kind === 'show') {
    const steps = showAhead(reads, s, row.id, most, now);
    return steps.map(({ episode }) => ({ ref: { source: 'abs', id: episode } }));
  }
  const from = row.kind === 'book' ? entryIn(reads, row, knows) : null;
  if (from === null) return [];
  const held = heldBy(s);
  return (knows.books.expand(ref)?.entries ?? [])
    .slice(from)
    .filter((entry) => !held.some((item) => sameEntry(item, entry)))
    .slice(0, most);
}

/** Which of a book's entries is next, by index; null once it is finished. */
function entryIn(
  reads: Reads,
  book: StoredRow,
  { books, stands }: Knows & { books: Books },
): number | null {
  const { db, userId } = reads;
  const ref: MediaRef = { source: book.source, id: book.id };
  const [run] = openRuns(db, userId, book.id);
  if (run === undefined) {
    const ms = placeIn(db, userId, book, stands(book));
    return ms === null ? null : books.at(ref, ms).index;
  }
  if (isDone(run, book.duration, reads.finished().get(book.id))) return null;
  // A chapter it was only just moved on to has no place in it yet.
  const last = (books.expand(ref)?.entries.length ?? 1) - 1;
  return Math.min(last, Math.max(run.chapter ?? 0, books.at(ref, run.ms).index));
}

/**
 * Ends the turns that the device going forward from `before` to `after`, at `at`, was the end of: those
 * titles' come last from now on, and the latest run of each that played moves on to what follows in it.
 * True when any did. Call it in the transaction that writes `after`, before the runs follow what plays
 * there (`followPlay`).
 */
export function endTurns(
  reads: Reads,
  before: SessionValue,
  after: SessionValue,
  at: number,
  books: Books,
): boolean {
  const mix = mixGoing(reads, before);
  if (mix === null) return false;
  const titles = new Set(mix.items.map(({ id }) => id));
  let ended = false;
  for (const { entry, played } of leftBehind(before, after)) {
    const title = titleOf(reads, entry);
    if (title === null || !titles.has(title)) continue;
    ended = true;
    endTurn(reads.db, mix.id, title);
    if (!played) continue;
    const row = indexedRow(reads.db, entry.ref.source, entry.ref.id)!;
    if (row.kind === 'episode') endEpisode(reads, after, row, at);
    else {
      const starts = books.chapters(entry.ref)?.map(({ start }) => start) ?? null;
      endChapter(reads, row, entry.chapter ?? null, starts, at);
    }
  }
  return ended;
}

/** The spoken entries the device went forward past, in order, and whether each played or was passed over. */
function leftBehind(
  before: SessionValue,
  after: SessionValue,
): { entry: QueueEntry; played: boolean }[] {
  const newest = before.history.at(-1)?.seq ?? -1;
  const passed = after.history
    .filter(({ seq, queue }) => seq > newest && queue === 'spoken')
    .map((entry) => ({ entry, played: entry.skipped !== true }));
  // What Back brought back is in history from its first play.
  const { current } = before.queues.spoken;
  if (before.active !== 'spoken' || current?.replayOf === undefined) return passed;
  const now = after.queues.spoken.current;
  const stays =
    now !== null && (sameEntry(now, current) || (now.replayOf ?? Infinity) < current.replayOf);
  return stays ? passed : [{ entry: current, played: true }, ...passed];
}
