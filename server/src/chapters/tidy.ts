/**
 * A book's chapter names as a person reads them. Files name their chapters for sorting, not for
 * reading: "HPMOR 007 - Chapter 7 - Reciprocation" is shown as "Chapter 7 – Reciprocation".
 *
 * What goes is only what every chapter carries: the book's name or initials ahead of a count, and a
 * count that runs on from each to the next. A name that breaks the pattern leaves all as they are,
 * so nothing a single chapter says of itself is lost. Times and their number never change here.
 */
import { searchTokens } from '../text/fold.js';

/** What a chapter calls itself, ahead of its number. */
const LABEL =
  '(?:chapter|part|book|prologue|epilogue|interlude|appendix|section|act|scene|story|volume|letter|luku|osa|kapitel|teil|chapitre|partie|capítulo|parte)';
/** What a file calls itself: said of the file, not of the book. */
const FILE_WORDS = new Set(['track', 'file', 'disc', 'disk', 'cd', 'audio']);
const LABEL_ALONE = new RegExp(`^${LABEL}$`, 'iu');
const NUMBER_WORD =
  '(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|(?:thir|four|fif|six|seven|eigh|nine)teen|(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[- ](?:one|two|three|four|five|six|seven|eight|nine))?)';
/** A chapter that numbers itself, as "Chapter 7 - Halls" does. */
const NUMBERED = new RegExp(`^${LABEL}\\s+(?:\\d+|[ivxlc]+|${NUMBER_WORD})(?![\\p{L}\\d])`, 'iu');
const ONLY_NUMBER = new RegExp(`^(?:${LABEL}\\s+)?(?:\\d+|[ivxlc]+|${NUMBER_WORD})[.:]?$`, 'iu');
/** What stands before or after a book's own text. */
const AROUND =
  /^(?:intro(?:duction)?|opening(?: credits| titles)?|(?:end |closing )?credits|title(?: page)?|dedication|epigraph|foreword|preface|prologue)\b/i;

const SEPARATORS = '[\\s\\-–—:._)\\]]';
const COUNTED = new RegExp(`^[\\s\\-–—_(\\[]*(\\d{1,4})([a-z]?)(?:${SEPARATORS}+(.*))?$`, 'su');

/** Whether a name is of what stands around the book's text, such as its credits. */
export const isAround = (title: string): boolean => AROUND.test(title);

/** Whether a name says more than a number: "Chapter 7" does not, "Reciprocation" does. */
export const isNamed = (title: string): boolean =>
  title !== '' && !ONLY_NUMBER.test(title) && !isAround(title);

/** Whether these words are the book's own name, or its initials, as "HPMOR" is. */
function namesBook(lead: string, bookTitle: string): boolean {
  const words = searchTokens(lead);
  const title = searchTokens(bookTitle);
  if (words.length === 0) return false;
  if (words.every((word) => title.includes(word))) return true;
  const [initials] = words;
  if (words.length > 1 || initials === undefined || initials.length < 3) return false;
  // Every letter in turn begins a word of the title, small words passed over.
  let at = 0;
  for (const letter of initials) {
    const next = title.findIndex((word, i) => i >= at && word.startsWith(letter));
    if (next === -1) return false;
    at = next + 1;
  }
  return true;
}

function commonStart(titles: readonly string[]): string {
  let start = titles[0] ?? '';
  for (const title of titles) {
    while (!title.startsWith(start)) start = start.slice(0, -1);
  }
  return start;
}

/** The names without the book's name ahead of a count, when each has it. */
function withoutLead(titles: readonly string[], bookTitle: string): string[] | null {
  const lead = commonStart(titles).replace(/\d+$/, '');
  const words = lead.replace(/[\s\-–—:._([]+$/, '');
  if (words === '' || LABEL_ALONE.test(words)) return null;
  const rests = titles.map((title) => title.slice(lead.length));
  if (!rests.every((rest) => COUNTED.test(rest))) return null;
  if (namesBook(words, bookTitle) || FILE_WORDS.has(words.toLowerCase())) return rests;
  return rests.every((rest) => NUMBERED.test(COUNTED.exec(rest)?.[3] ?? '')) ? rests : null;
}

/** The names without the book's whole title and a separator, when each has it. */
function withoutTitle(titles: readonly string[], bookTitle: string): string[] {
  const rests = titles.map((title) => {
    if (!title.toLowerCase().startsWith(bookTitle.toLowerCase())) return null;
    return /^\s*[-–—:]\s*(\S.*)$/s.exec(title.slice(bookTitle.length))?.[1] ?? null;
  });
  return rests.every((rest) => rest !== null) ? rests : [...titles];
}

interface Counted {
  count: number;
  /** Which piece of a chapter cut into several, as the `b` of `063b`. */
  piece: string;
  rest: string;
}

/**
 * The count ahead of each name and the rest of it, when it runs on all through: by one from each to the
 * next, the pieces of one chapter sharing theirs. It may pass numbers over where every chapter numbers
 * itself as well, as the count then says nothing of its own.
 */
function counted(titles: readonly string[]): Counted[] | null {
  const rows: Counted[] = [];
  for (const title of titles) {
    const found = COUNTED.exec(title);
    if (found === null) return null;
    rows.push({ count: Number(found[1]), piece: found[2]!, rest: (found[3] ?? '').trim() });
  }
  const numbered = rows.every(({ rest }) => NUMBERED.test(rest));
  const runsOn = rows.every(({ count, piece }, i) => {
    const before = rows[i - 1];
    if (before === undefined) return count <= 1 || numbered;
    if (count === before.count) return piece > before.piece;
    return numbered ? count > before.count : count === before.count + 1;
  });
  return runsOn ? rows : null;
}

/** The names, the pieces of one chapter told apart: "Chapter 86 – Testing (2 of 4)". */
function piecesNamed(names: readonly string[], rows: readonly Counted[]): string[] {
  const alike = (i: number, j: number) =>
    names[i] === names[j] && rows[i]?.piece !== '' && rows[i]?.count === rows[j]?.count;
  return names.map((name, i) => {
    const all = names.flatMap((_, j) => (alike(i, j) ? [j] : []));
    return all.length > 1 ? `${name} (${all.indexOf(i) + 1} of ${all.length})` : name;
  });
}

/** One name's own form: "Chapter 07 - Halls" is "Chapter 7 – Halls". */
function restyled(title: string): string {
  const unpadded = title.replace(
    new RegExp(`(^|[-–—:]\\s+)(${LABEL}\\s+)0+(?=\\d)`, 'giu'),
    '$1$2',
  );
  return unpadded.replace(
    new RegExp(`(^|\\s–\\s)(${LABEL}\\s+(?:\\d+|[ivxlc]+|${NUMBER_WORD}))\\s+-+\\s+`, 'giu'),
    '$1$2 – ',
  );
}

export function tidyTitles(given: readonly string[], bookTitle: string): string[] {
  const titles = given.map((title) => title.replace(/\s+/g, ' ').trim());
  if (titles.length < 2) return titles.map(restyled);
  const bare = withoutLead(titles, bookTitle);
  const rows = counted(bare ?? titles);
  if (rows === null) return withoutTitle(bare ?? titles, bookTitle).map(restyled);
  if (rows.every(({ rest }) => rest === '')) {
    // Numbers alone are parts of the file; with the book's name ahead of each they are its chapters.
    const word = bare === null ? 'Part' : 'Chapter';
    return rows.map(({ count, piece }) => (count === 0 ? 'Opening' : `${word} ${count}${piece}`));
  }
  const rests = withoutTitle(
    rows.map(({ rest }) => rest),
    bookTitle,
  );
  // The count is of files, not of chapters, when a chapter numbers itself or the first is no chapter.
  const ofFiles =
    rests.some((rest) => NUMBERED.test(rest)) ||
    rows.some(({ count }, i) => count === 1 && AROUND.test(rests[i]!));
  const names = rows.map(({ count, piece }, i) => {
    const rest = rests[i]!;
    if (rest === '') return count === 0 ? 'Opening' : `Chapter ${count}${piece}`;
    return restyled(count === 0 || ofFiles || AROUND.test(rest) ? rest : `${count}. ${rest}`);
  });
  return piecesNamed(names, rows);
}
