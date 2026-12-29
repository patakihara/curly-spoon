/**
 * The next book of a book's series. Autoplay and Up next both ask here, each saying what counts as done
 * for itself.
 *
 * `done` is asked about each candidate in order, and only until one is not done, so a caller can put off
 * reading an upstream until a candidate needs it.
 */
import { booksInSeries, type StoredRow } from '../libraryIndex/store.js';
import type { Db } from '../store/connection.js';

/** Whether a candidate counts as done, so the series goes on past it. */
export type Done = (row: StoredRow) => boolean | Promise<boolean>;

/**
 * The first book after `book` in one of its series, in series order, that is not done; null when
 * none is left, or the book is in no series.
 */
export async function laterInSeries(
  db: Db,
  book: StoredRow,
  done: Done,
): Promise<StoredRow | null> {
  for (const series of book.series) {
    const books = booksInSeries(db, series.id);
    const at = books.findIndex((b) => b.id === book.id);
    if (at === -1) continue;
    for (const later of books.slice(at + 1)) if (!(await done(later))) return later;
  }
  return null;
}
