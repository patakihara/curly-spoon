/**
 * The chapters a book shows, wherever they are read: its page, its plan and its queue entries, which
 * name a chapter by its place among them. They are Audible's where the chapters job (job.ts) found some
 * for these very files, else the files' own with tidied names.
 */
import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { Db } from '../store/connection.js';
import { type BookChapter, type FiledBook, tidied } from './choose.js';

/** A book's length as two of Audiobookshelf's answers give it can differ by this, in seconds. */
const LENGTH_WITHIN = 1;
/** A chapter's start a queue's place in it can be rounded from. */
const ROUNDED_MS = 1;

const KeptRow = z.object({
  files: z.string(),
  duration: z.number(),
  chapters: z
    .string()
    .nullable()
    .transform((text) =>
      text === null
        ? null
        : z
            .array(z.object({ title: z.string(), start: z.number(), end: z.number() }))
            .parse(JSON.parse(text)),
    ),
  asked_at: z.number(),
});

/** What stands for a book's own chapters, so what was found for other files is not shown for these. */
const filesKey = (chapters: readonly BookChapter[]) =>
  createHash('sha256')
    .update(JSON.stringify(chapters.map(({ title, start, end }) => [title, start, end])))
    .digest('hex');

/** What was found for these files; undefined when Audible was not asked about them. */
function keptFor(db: Db, bookId: string, book: FiledBook) {
  const row = db.prepare('SELECT * FROM book_chapters WHERE book_id = ?').get(bookId);
  if (row === undefined) return undefined;
  const kept = KeptRow.parse(row);
  const same =
    kept.files === filesKey(book.chapters) &&
    Math.abs(kept.duration - book.duration) <= LENGTH_WITHIN;
  return same ? kept : undefined;
}

/** The chapters in order, cut to the book's length, without any nothing is left of. */
export const cutTo = (chapters: readonly BookChapter[], length: number): BookChapter[] =>
  chapters
    .map(({ title, start, end }) => ({
      title,
      start: Math.min(Math.max(start, 0), length),
      end: Math.min(Math.max(end, 0), length),
    }))
    .filter(({ start, end }) => end > start)
    .sort((a, b) => a.start - b.start);

/** What each book read from upstream shows, and when Audible had last been asked about it by then. */
const shown = new WeakMap<FiledBook, { askedAt: number | null; chapters: BookChapter[] }>();

/**
 * The book's chapters as shown, from the start of the whole book across its files, in seconds. They are
 * worked out once for one reading of the book, as a queue names each of its entries by them.
 */
export function shownChapters(db: Db, bookId: string, book: FiledBook): BookChapter[] {
  const row = db
    .prepare<[string], { asked_at: number }>('SELECT asked_at FROM book_chapters WHERE book_id = ?')
    .get(bookId);
  const askedAt = row?.asked_at ?? null;
  const held = shown.get(book);
  if (held !== undefined && held.askedAt === askedAt) return held.chapters;
  // What was kept is tidied as well: its names are as an earlier rule left them.
  const chapters = cutTo(
    tidied({ title: book.title, chapters: keptFor(db, bookId, book)?.chapters ?? book.chapters }),
    book.duration,
  );
  shown.set(book, { askedAt, chapters });
  return chapters;
}

/** When Audible was last asked about these files, and whether it had their chapters. */
export function askedAbout(
  db: Db,
  bookId: string,
  book: FiledBook,
): { at: number; found: boolean } | null {
  const kept = keptFor(db, bookId, book);
  return kept === undefined ? null : { at: kept.asked_at, found: kept.chapters !== null };
}

/** Whether a queue, autoplay's picks or a queue put aside name a chapter of the book by its place. */
function isQueued(db: Db, bookId: string): boolean {
  return (
    db
      .prepare(
        `SELECT 1 FROM queue_items WHERE source = 'abs' AND upstream_id = @id AND chapter IS NOT NULL
         UNION ALL
         SELECT 1 FROM autoplay_picks
           WHERE (source = 'abs' AND upstream_id = @id AND chapter IS NOT NULL)
              OR (after_source = 'abs' AND after_upstream_id = @id AND after_chapter IS NOT NULL)
         UNION ALL
         SELECT 1 FROM saved_queues
           WHERE instr(queue, @id) > 0 OR instr(COALESCE(autoplay, ''), @id) > 0
         LIMIT 1`,
      )
      .get({ id: bookId }) !== undefined
  );
}

const placeAt = (chapters: readonly BookChapter[], ms: number) =>
  Math.max(
    0,
    chapters.findLastIndex(({ start }) => start * 1000 <= ms + ROUNDED_MS),
  );

/**
 * Keeps what Audible gave for these files, null for nothing. Where that moves the chapters, plays and
 * runs of the book go on naming the chapter they were in; false, and nothing is kept, while a queue
 * holds the book, whose entries are its chapters one by one.
 */
export function keepChapters(
  db: Db,
  bookId: string,
  book: FiledBook,
  found: readonly BookChapter[] | null,
  now: number,
): boolean {
  return db.transaction(() => {
    const before = shownChapters(db, bookId, book);
    const after = cutTo(tidied({ ...book, chapters: found ?? book.chapters }), book.duration);
    const moved =
      before.length !== after.length || before.some(({ start }, i) => start !== after[i]!.start);
    if (moved && isQueued(db, bookId)) return false;
    db.prepare(
      `INSERT OR REPLACE INTO book_chapters (book_id, files, duration, chapters, asked_at)
       VALUES (?, ?, ?, ?, ?)`,
    ).run(
      bookId,
      filesKey(book.chapters),
      book.duration,
      found === null ? null : JSON.stringify(found),
      now,
    );
    if (!moved) return true;
    const plays = db
      .prepare<[string], { rowid: number; chapter: number | null }>(
        "SELECT rowid, chapter FROM play_history WHERE source = 'abs' AND upstream_id = ?",
      )
      .all(bookId);
    const replay = db.prepare('UPDATE play_history SET chapter = ? WHERE rowid = ?');
    for (const { rowid, chapter } of plays) {
      const startMs = (before[chapter ?? 0]?.start ?? 0) * 1000;
      replay.run(after.length === 0 ? null : placeAt(after, startMs), rowid);
    }
    const runs = db
      .prepare<[string], { id: string; position_ms: number }>(
        "SELECT id, position_ms FROM runs WHERE kind = 'book' AND title_id = ?",
      )
      .all(bookId);
    const rerun = db.prepare('UPDATE runs SET chapter = ? WHERE id = ?');
    for (const { id, position_ms } of runs) {
      rerun.run(after.length === 0 ? null : placeAt(after, position_ms), id);
    }
    return true;
  })();
}
