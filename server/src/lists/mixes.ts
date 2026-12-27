/**
 * How a mix plays: one chapter of a book, or one episode of a show, from each of its titles in turn, as
 * `turns.ts` has the order. A title goes on from its latest run, and moves it on; a book with no run, from
 * where the person is in it.
 *
 * A playing mix is what keeps the spoken queue going, in every queue style, and its coming turns are
 * autoplay's picks. Its turns and the runs are the person's, whichever device they play on. A turn ends
 * once playback goes forward off its entry, by itself, by Next or by a jump, however much was heard; what
 * else is played, and Back, end none, and that title is first once the mix goes on. While the mix keeps
 * going, any entry of one of its titles is that one's turn, and one a jump passed over has had its turn but
 * stays where it is in its title.
 */
import type { MediaRef } from '@auralis/schema';
import { indexedRow, type StoredRow } from '../libraryIndex/store.js';
import {
  endChapter,
  endEpisode,
  isDone,
  leftIn,
  type Reads,
  showAhead,
  unheld,
} from '../queues/bookmarks.js';
import { queued, sameEntry } from '../queues/engine.js';
import type { IndexLookup } from '../queues/lookup.js';
import type { QueueEntry, SessionQueue, SessionValue } from '../store/listening.js';
import { beginTurn, endTurn, getList, type StoredList, turnsOf } from '../store/lists.js';
import { openRuns } from '../store/runs.js';
import { type Knows, placeIn } from './listening.js';
import { turns } from './turns.js';

/** What says which chapters books have, their chapters read first. */
export type Books = Pick<IndexLookup, 'expand' | 'at' | 'chapters'>;

/** The mix that keeps the spoken queue of `s` going; null for none. */
export const mixGoing = (reads: Reads, s: SessionValue): StoredList | null =>
  mixOf(reads, s.queues.spoken);

function mixOf(reads: Reads, { going }: SessionQueue): StoredList | null {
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
 * The turns of a mix as the device went from `before` to `after`, at `at`. Going `forward` ends that of each
 * title it went past: it comes last from then on, and the latest run of one that played moves on to what
 * follows in it. Going anywhere else ends only that of an entry as good as over. A title that plays from now
 * on has its turn, and is first until that ends. True when any ended. Call it in the transaction that writes `after`,
 * before the runs follow what plays there (`followPlay`).
 */
export function followTurns(
  reads: Reads,
  before: SessionValue,
  after: SessionValue,
  at: number,
  { forward, books, isOver }: Went,
): boolean {
  const { db } = reads;
  const { queue } = leftIn(before, after);
  const { current, position } = queue;
  let ended = false;
  for (const { entry, played } of leftBehind(before, queue, after)) {
    const isDone = current !== null && sameEntry(entry, current) && position !== null;
    if (!forward && !(isDone && isOver(entry, position.ms))) continue;
    const turn = turnOf(reads, queue, entry);
    if (turn === null) continue;
    ended = true;
    endTurn(db, turn.mix, turn.title);
    if (!played) continue;
    const row = indexedRow(db, entry.ref.source, entry.ref.id)!;
    if (row.kind === 'episode') endEpisode(reads, after, row, at);
    else {
      const starts = books.chapters(entry.ref)?.map(({ start }) => start) ?? null;
      endChapter(reads, row, entry.chapter ?? null, starts, at);
    }
  }
  const { spoken } = after.queues;
  const on = playsAnew(before, after) ? spoken.current : null;
  const turn = on === null ? null : turnOf(reads, spoken, on);
  if (turn !== null) beginTurn(db, turn.mix, turn.title);
  return ended;
}

/**
 * Whether `after` plays another spoken entry than `before`, or the same for another mix. A change to what
 * waits begins no turn: another device may have ended this one's since.
 */
function playsAnew(before: SessionValue, after: SessionValue): boolean {
  const [was, is] = [before.queues.spoken, after.queues.spoken];
  const mixes = [was, is].map(({ going }) => (going?.kind === 'list' ? going.list : null));
  return (
    after.active === 'spoken' &&
    (before.active !== 'spoken' ||
      was.current?.itemId !== is.current?.itemId ||
      mixes[0] !== mixes[1])
  );
}

/** How a device went on, and what says where a book's chapters start and whether an entry is as good as over. */
export interface Went {
  forward: boolean;
  books: Books;
  isOver: (entry: QueueEntry, ms: number) => boolean;
}

/** Whose turn `entry` is in the mix that keeps `queue` going; null for no title of one. */
function turnOf(
  reads: Reads,
  queue: SessionQueue,
  entry: QueueEntry,
): { mix: string; title: string } | null {
  const mix = mixOf(reads, queue);
  const title = mix === null ? null : titleOf(reads, entry);
  return title !== null && mix!.items.some(({ id }) => id === title)
    ? { mix: mix!.id, title }
    : null;
}

/** The entries of `queue`, the spoken one, the device went past, in order, and whether each played or was passed over. */
function leftBehind(
  before: SessionValue,
  { current }: SessionQueue,
  after: SessionValue,
): { entry: QueueEntry; played: boolean }[] {
  const newest = before.history.at(-1)?.seq ?? -1;
  const passed = after.history
    .filter(({ seq, queue }) => seq > newest && queue === 'spoken')
    .map((entry) => ({ entry, played: entry.skipped !== true }));
  // What Back brought back is in history from its first play.
  if (before.active !== 'spoken' || current?.replayOf === undefined) return passed;
  const now = after.queues.spoken.current;
  const stays =
    now !== null && (sameEntry(now, current) || (now.replayOf ?? Infinity) < current.replayOf);
  return stays ? passed : [{ entry: current, played: true }, ...passed];
}
