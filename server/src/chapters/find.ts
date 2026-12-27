/**
 * Which of Audible's recordings a book's files are, and its chapters. The book's own Audible id is
 * asked first, then what a search by its title and author finds of about its length: the household's
 * files name their narrator loosely or not at all, and `chosen` settles which recording it is.
 */
import type { AudibleChapters, AudibleClient } from '../adapters/audible/client.js';
import { searchTokens } from '../text/fold.js';
import { type BookChapter, chosen, type FiledBook } from './choose.js';

/** Audible gives whole minutes, its jingles counted in. */
const MINUTES_WITHIN = 2;
/** The most recordings asked for one book. */
const MOST_ASKED = 4;

export interface SoughtBook extends FiledBook {
  asin: string | null;
  authors: readonly string[];
}

const ARTICLES = new Set(['the', 'a', 'an', 'and']);
/** A title without what the files add in brackets, such as whose reading it is. */
const plain = (title: string) => title.replace(/\s*[[(][^\])]*[\])]/g, '').trim();
const words = (title: string) => searchTokens(plain(title)).filter((word) => !ARTICLES.has(word));
const surname = (name: string) => searchTokens(name).at(-1);

/** Whether one title holds all the other's words, as "Dune: Book One" holds "Dune". */
function sameTitle(a: string, b: string): boolean {
  const [one, other] = [words(a), words(b)];
  if (one.length === 0 || other.length === 0) return false;
  return one.every((word) => other.includes(word)) || other.every((word) => one.includes(word));
}

/**
 * The chapters Audible gives for these files; null when no recording it has is this one, or its
 * names say no more than the files' own. `pause` runs before every call but the first.
 */
export async function findChapters(
  audible: Pick<AudibleClient, 'search' | 'chapters'>,
  book: SoughtBook,
  pause: () => Promise<void>,
): Promise<{ asin: string; chapters: BookChapter[] } | null> {
  const fitting = (asin: string, found: AudibleChapters | null) => {
    const chapters = found === null ? null : chosen(book, found);
    return chapters === null ? null : { asin, chapters };
  };
  if (book.asin !== null) {
    const own = fitting(book.asin, await audible.chapters(book.asin));
    if (own !== null) return own;
    await pause();
  }
  const surnames = book.authors.map(surname);
  const products = await audible.search(`${plain(book.title)} ${book.authors[0] ?? ''}`.trim());
  const asked = products
    .filter(
      ({ asin, title, authors, runtimeMinutes }) =>
        asin !== book.asin &&
        runtimeMinutes !== null &&
        Math.abs(runtimeMinutes - book.duration / 60) <= MINUTES_WITHIN &&
        sameTitle(title, book.title) &&
        authors.some(({ name }) => surnames.includes(surname(name))),
    )
    .slice(0, MOST_ASKED);
  for (const { asin } of asked) {
    await pause();
    const found = fitting(asin, await audible.chapters(asin));
    if (found !== null) return found;
  }
  return null;
}
