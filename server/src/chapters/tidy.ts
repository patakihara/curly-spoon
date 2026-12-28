/**
 * A book's chapter names as a person reads them. Files name their chapters for sorting, not for
 * reading: "HPMOR 007 - Chapter 7 - Reciprocation" is shown as "Chapter 7 – Reciprocation".
 *
 * What goes is only what sorts them: the book's name or initials ahead of a count, and a count that
 * runs on from each to the next. A name that breaks the pattern stays as it is, and the rest lose
 * theirs all the same. Times and their number never change here. Tidy names come out as they went in.
 */
import { searchTokens } from '../text/fold.js';

/** What a chapter calls itself, ahead of its number. */
const LABEL =
  '(?:chapter|part|book|prologue|epilogue|interlude|appendix|section|act|scene|story|volume|letter|luku|osa|kapitel|teil|chapitre|partie|capítulo|parte)';
/** What a file calls itself: said of the file, not of the book. */
const FILE_WORDS = new Set(['track', 'file', 'disc', 'disk', 'cd', 'audio']);
const LABEL_ALONE = new RegExp(`^${LABEL}$`, 'iu');
const LABEL_LAST = new RegExp(`(?:^|\\s)${LABEL}$`, 'iu');
const NUMBER_WORD =
  '(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|(?:thir|four|fif|six|seven|eigh|nine)teen|(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[- ](?:one|two|three|four|five|six|seven|eight|nine))?)';
/** A chapter that numbers itself, as "Chapter 7 - Halls" does. */
const NUMBERED = new RegExp(`^${LABEL}\\s+(?:\\d+|[ivxlc]+|${NUMBER_WORD})(?![\\p{L}\\d])`, 'iu');
const ONLY_NUMBER = new RegExp(`^(?:${LABEL}\\s+)?(?:\\d+|[ivxlc]+|${NUMBER_WORD})[.:]?$`, 'iu');
/** What stands before or after a book's own text. */
const AROUND =
  /^(?:(?:intro(?:duction)?|opening(?: credits| titles)?|(?:end |closing )?credits|title(?: page)?|dedication|epigraph|foreword|preface|prologue|epilogue|afterword|outro|glossary|references)\b|end$)/i;

const SEPARATORS = '[\\s\\-–—:._)\\]]';
/** A file's code with no words in it, as "MURDERBOTDIARIES01P" ahead of "02" is. */
const CODE = /^(?=.*\d)[\p{Lu}\d_-]+$/u;
/** A section's name, the padded count of the chapters in it, and one chapter's name. */
const IN_SECTION = new RegExp(`^(\\p{L}.*?)[\\s\\-–—_(\\[]+(\\d{2,4}${SEPARATORS}+\\S.*)$`, 'su');
/** A name with a padded count after it, as "Exiles 01" has. */
const COUNT_AFTER = /^(.*\p{L}.*?)\s+(0\d+|[1-9]\d+)$/su;
/** How many chapters in a row it takes to call their numbers a count, where not all have one. */
const FEWEST_COUNTED = 3;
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

/** Whether these words ahead of a count say nothing of the chapter: the book's name, or a file's. */
const isOfFiles = (lead: string, bookTitle: string): boolean =>
  namesBook(lead, bookTitle) || FILE_WORDS.has(lead.toLowerCase()) || CODE.test(lead);

function commonStart(titles: readonly string[]): string {
  let start = titles[0] ?? '';
  for (const title of titles) {
    while (!title.startsWith(start)) start = start.slice(0, -1);
  }
  return start;
}

/** The words all names begin with, ahead of what tells them apart. */
const leadOf = (titles: readonly string[]): string =>
  commonStart(titles)
    .replace(/\d+$/, '')
    .replace(/[\s\-–—:._([]+$/, '');

/** The names without the book's name ahead of a count, when each has it. */
function withoutLead(titles: readonly string[], bookTitle: string): string[] | null {
  const lead = commonStart(titles).replace(/\d+$/, '');
  const words = leadOf(titles);
  if (words === '' || LABEL_ALONE.test(words)) return null;
  const rests = titles.map((title) => title.slice(lead.length));
  if (!rests.every((rest) => COUNTED.test(rest))) return null;
  if (isOfFiles(words, bookTitle)) return rests;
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

/**
 * The count ahead of most names, null for those without one, when it runs on by one through all that
 * have it: a book's songs or credits can stand uncounted between its chapters.
 */
function mostlyCounted(titles: readonly string[]): (Counted | null)[] | null {
  const has = titles.map((title) => COUNTED.test(title) && !/^\d+$/.test(title));
  const rows = counted(titles.filter((_, i) => has[i]));
  if (rows === null || rows.length < FEWEST_COUNTED || rows.length * 2 < titles.length) return null;
  let next = 0;
  return has.map((is) => (is ? rows[next++]! : null));
}

/**
 * Names that count within a section of the book, or ahead of which the book's own name stands: "Malafrena
 * 02: Exiles" is "Malafrena – 2. Exiles". Null when no few in a row count on from the first.
 */
function bySection(titles: readonly string[], bookTitle: string): string[] | null {
  const names = [...titles];
  const found = titles.map((title) => IN_SECTION.exec(title));
  let any = false;
  for (let from = 0, to; from < titles.length; from = to) {
    const lead = found[from]?.[1];
    to = from + 1;
    if (lead === undefined || LABEL_LAST.test(lead)) continue;
    while (found[to]?.[1] === lead) to += 1;
    const rows =
      to - from < FEWEST_COUNTED ? null : counted(found.slice(from, to).map((f) => f![2]!));
    if (rows === null) continue;
    any = true;
    const own = isOfFiles(lead, bookTitle);
    named(rows, bookTitle).forEach((name, i) => {
      names[from + i] = own ? name : `${lead} – ${name}`;
    });
  }
  return any ? names : null;
}

/** "Exiles 01", "Exiles 02" as "Exiles 1", "Exiles 2"; null when no names count on so. */
function countedAfter(names: readonly string[]): string[] | null {
  const found = names.map((name) => COUNT_AFTER.exec(name));
  const count = (i: number) => Number(found[i]?.[2]);
  const isNext = (i: number) =>
    found[i] != null && found[i][1] === found[i - 1]?.[1] && count(i) === count(i - 1) + 1;
  const starts = (i: number) => found[i]?.[2] === '01' && isNext(i + 1);
  let on = false;
  let any = false;
  const plain = names.map((name, i) => {
    on = starts(i) || (on && isNext(i));
    any ||= on;
    return on ? `${found[i]![1]!} ${count(i)}` : name;
  });
  return any ? plain : null;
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

/** The names of chapters with a count ahead of each, without the count where it is only of files. */
function named(rows: readonly Counted[], bookTitle: string): string[] {
  const titled = withoutTitle(
    rows.map(({ rest }) => rest),
    bookTitle,
  );
  const after = countedAfter(titled);
  const rests = after ?? titled;
  // The count is of files, not of chapters, when a chapter numbers itself or the first is no chapter.
  const ofFiles =
    after !== null ||
    rests.some((rest) => NUMBERED.test(rest)) ||
    rows.some(({ count }, i) => count === 1 && AROUND.test(rests[i]!));
  const names = rows.map(({ count, piece }, i) => {
    const rest = rests[i]!;
    if (rest === '') return count === 0 ? 'Opening' : `Chapter ${count}${piece}`;
    return restyled(count === 0 || ofFiles || AROUND.test(rest) ? rest : `${count}. ${rest}`);
  });
  return piecesNamed(names, rows);
}

export function tidyTitles(given: readonly string[], bookTitle: string): string[] {
  const titles = given.map((title) => title.replace(/\s+/g, ' ').trim());
  if (titles.length < 2) return titles.map(restyled);
  const bare = withoutLead(titles, bookTitle);
  const rows = counted(bare ?? titles);
  if (rows === null) {
    const most = mostlyCounted(bare ?? titles);
    if (most !== null) {
      const names = named(
        most.filter((row) => row !== null),
        bookTitle,
      );
      let next = 0;
      return most.map((row, i) => (row === null ? restyled((bare ?? titles)[i]!) : names[next++]!));
    }
    const sections = bySection(bare ?? titles, bookTitle);
    return sections ?? withoutTitle(bare ?? titles, bookTitle).map(restyled);
  }
  if (rows.every(({ rest }) => rest === '')) {
    // Numbers alone are parts of the file, as those after a code are; with the book's name ahead of each
    // they are its chapters.
    const word = bare === null || CODE.test(leadOf(titles)) ? 'Part' : 'Chapter';
    return rows.map(({ count, piece }) => (count === 0 ? 'Opening' : `${word} ${count}${piece}`));
  }
  return named(rows, bookTitle);
}
