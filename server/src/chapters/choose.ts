/**
 * Whether Audible's chapters are of the recording a book's files hold, and which names to show.
 *
 * Two recordings of one book differ in length by minutes, so chapters are taken only where the files
 * agree with them to a few seconds: chapter by chapter, or, where the files mark other chapters or
 * none, over the whole length. Audible adds its own jingle at each end, which most files lack.
 */
import type { AudibleChapters } from '../adapters/audible/client.js';
import { isAround, isNamed, tidyTitles } from './tidy.js';

/** A named span of a book, in seconds from its start. */
export interface BookChapter {
  title: string;
  start: number;
  end: number;
}

/** A book as Audiobookshelf reads its files. */
export interface FiledBook {
  title: string;
  duration: number;
  chapters: readonly BookChapter[];
}

/** How far apart the same chapter may start in both. */
const START_WITHIN = 5;
/** How far apart both lengths may be. */
const LENGTH_WITHIN = 3;

/** How many times the files' chapters Audible may list: past it, it lists pieces of them. */
const MOST_PIECES = 2;

/** How much of a book's own text has chapters whose names say more than a number, from 0 to 1. */
function namedShare(titles: readonly string[]): number {
  const text = titles.filter((title) => !isAround(title));
  return text.length === 0 ? 0 : text.filter(isNamed).length / text.length;
}

/** A last chapter this short, in seconds, is what cutting the file left over, not a chapter. */
const LEFT_OVER = 1;

/** The chapters without a last one that is nothing but left over, which the one before then holds. */
function withoutLeftOver(chapters: readonly BookChapter[]): readonly BookChapter[] {
  const last = chapters.at(-1);
  const before = chapters.at(-2);
  if (last === undefined || before === undefined || last.end - last.start >= LEFT_OVER)
    return chapters;
  return [...chapters.slice(0, -2), { ...before, end: last.end }];
}

/** The files' own chapters, their names tidied. */
export function tidied({
  title,
  chapters: filed,
}: Pick<FiledBook, 'title' | 'chapters'>): BookChapter[] {
  const chapters = withoutLeftOver(filed);
  const names = tidyTitles(
    chapters.map((chapter) => chapter.title),
    title,
  );
  return chapters.map(({ start, end }, i) => ({ title: names[i]!, start, end }));
}

/** Audible's chapters for these files, or null when they are of another recording or say no more. */
export function chosen(book: FiledBook, audible: AudibleChapters): BookChapter[] | null {
  const own = tidied(book);
  const names = tidyTitles(
    audible.chapters.map(({ title }) => title),
    book.title,
  );
  const jingles = [0, audible.introMs / 1000];
  const starts = audible.chapters.map(({ startMs }) => startMs / 1000);
  if (starts.length < 2) return null;

  const same =
    own.length === starts.length &&
    jingles.some((jingle) =>
      own.every(
        ({ start }, i) => Math.abs(Math.max(0, starts[i]! - jingle) - start) <= START_WITHIN,
      ),
    );
  if (same) {
    const best = own.map((chapter, i) =>
      isNamed(chapter.title) && !isNamed(names[i]!) ? chapter : { ...chapter, title: names[i]! },
    );
    return best.some(({ title }, i) => title !== own[i]!.title) ? best : null;
  }

  const lengths = jingles.flatMap((jingle) =>
    [0, audible.outroMs / 1000].map((outro) => ({
      jingle,
      off: Math.abs(audible.lengthMs / 1000 - jingle - outro - book.duration),
    })),
  );
  const fit = lengths.reduce((a, b) => (b.off < a.off ? b : a));
  if (fit.off > LENGTH_WITHIN) return null;
  // The files' own chapters stay where they are chapters and Audible names no more of them.
  const files = own.every(({ title }) => /^(?:Opening|Part \d+)$/.test(title));
  if (own.length > 1 && !files) {
    if (starts.length > own.length * MOST_PIECES) return null;
    if (namedShare(names) <= namedShare(own.map(({ title }) => title))) return null;
  }
  const at = starts.map((start, i) => (i === 0 ? 0 : Math.max(0, start - fit.jingle)));
  return names
    .map((title, i) => ({ title, start: at[i]!, end: at[i + 1] ?? book.duration }))
    .filter(({ start, end }) => end > start);
}
