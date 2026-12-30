/**
 * The parts of one story, told by their titles, stand together: in the order of their numbers, where the
 * order they are in comes to the first of them. Everything else keeps its order. A wrong story is worse
 * than a missed one, so where titles leave it open the parts stay ordinary episodes.
 *
 * A part has a number ("Part One", "Pt. 2", "(1/3)", "2 of 3"), and its story is the title before that,
 * or after it where the title begins with it. What stands before may be a label instead, as in "Rewind: Part
 * One: Kissinger": then the parts of several stories would come under it, and it takes both to name one.
 */
import { searchTokens } from '../text/fold.js';

/** What tells the parts of a story, of an episode of one podcast. */
export interface Titled {
  id: string;
  title: string;
  publishedAt: number | null;
}

/** Each part's story, by its id: the ids of all its parts, in order. No other episode is in it. */
export type Stories = ReadonlyMap<string, readonly string[]>;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Parts of one title further apart than this are of a story and its repeat. */
const REPEATED_AFTER_MS = 120 * DAY_MS;

/** How far apart two that follow each other may be when only their numbers say they are one story, and two of one number. */
const FOLLOWS_WITHIN_MS = 21 * DAY_MS;

const WORDS = 'one two three four five six seven eight nine ten eleven twelve'.split(' ');
const ROMAN = 'i ii iii iv v vi vii viii ix x xi xii'.split(' ');

const NUMBER = String.raw`\d{1,2}|${WORDS.join('|')}|[ivx]+`;
/** "Part One", "pt. 2", "Part 3 of 4", "Part 1 & 2". */
const PART = new RegExp(
  String.raw`\b(?:part|pt)\b\.?\s*(${NUMBER})\b(?:\s*(?:&|\+|and)\s*(${NUMBER})\b|\s+of\s+(?:\d{1,2}|${WORDS.join('|')})\b)?`,
  'i',
);
/** "(1/3)", "(1 of 3)", "1 of 3". */
const OF = /[([]\s*(\d{1,2})\s*(?:\/|of)\s*(\d{1,2})\s*[)\]]|\b(\d{1,2}) of (\d{1,2})\b/i;

/** What numbers an episode in its podcast, at the front of its title: "Episode 28:", "Ep. 125 -", "S2 E3:", "12." */
const NUMBERED =
  /^\s*(?:(?:s(?:eason)?\s*\d+\W*)?\b(?:episode|ep|e)\.?\s*#?\d+(?:\.\d+)?|#?\d+(?:\.\d+)?(?=\s*[-–—:.|)]))[\s\-–—:.|)]*/i;
/** Notes in brackets at the end: "[TEASER]", "(Encore)". */
const NOTES = /(?:\s*[([][^()[\]]*[)\]])+\s*$/;

interface Part extends Titled {
  number: number;
  /** The last number of one that is several: 2 for "Part 1 & 2". */
  last: number;
  /** The words of the title before the number, and after it. */
  before: string;
  after: string;
}

const numberOf = (text: string): number => {
  const word = text.toLowerCase();
  if (/^\d/.test(word)) return Number(word);
  return Math.max(WORDS.indexOf(word), ROMAN.indexOf(word)) + 1;
};

/** Whether a title numbers a part. */
export const isPart = (title: string): boolean =>
  partOf({ id: '', title, publishedAt: null }) !== null;

/** `episode` as a part, or null for one its title does not number. */
function partOf(episode: Titled): Part | null {
  const { title } = episode;
  const found = PART.exec(title) ?? OF.exec(title);
  if (found === null) return null;
  const [all, first, second, bare, total] = found;
  const number = numberOf(first ?? bare!);
  const isOf = /^\W*\d/.test(all);
  const after = title.slice(found.index + all.length);
  // "The part I liked" and "9 of 5" number nothing.
  if (number === 0 || (first === 'I' && /^\s+\p{Ll}/u.test(after))) return null;
  if (isOf && number > Number(second ?? total)) return null;
  const words = (text: string) => searchTokens(text).join(' ');
  return {
    ...episode,
    number,
    last: isOf || second === undefined ? number : Math.max(number, numberOf(second)),
    before: words(title.slice(0, found.index).replace(NUMBERED, '')),
    after: words(after.replace(NOTES, '')),
  };
}

function grouped<T>(items: readonly T[], keyOf: (item: T) => string): T[][] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const its = groups.get(key);
    if (its === undefined) groups.set(key, [item]);
    else its.push(item);
  }
  return [...groups.values()];
}

/** `parts`, the oldest first, cut wherever the next came out long after. */
function runsOf(parts: readonly Part[]): Part[][] {
  const runs: Part[][] = [];
  let was: Part | undefined;
  for (const part of parts) {
    const gap = (part.publishedAt ?? Infinity) - (was?.publishedAt ?? Infinity);
    if (was === undefined || gap > REPEATED_AFTER_MS) runs.push([part]);
    else runs.at(-1)!.push(part);
    was = part;
  }
  return runs;
}

/** The parts of one title before the number: one story, or several under one label, told by what follows it. */
function told(parts: Part[]): Part[][] {
  const isLabel = grouped(parts, ({ number }) => String(number)).some(
    (same) => new Set(same.map(({ after }) => after)).size > 1,
  );
  return isLabel ? grouped(parts, ({ after }) => after) : [parts];
}

/** `story`, the oldest part first, cut where a number it has comes again long after: then it is told anew. */
function toldAgain(story: readonly Part[]): Part[][] {
  const rounds: Part[][] = [];
  for (const part of story) {
    const had = rounds.at(-1)?.find(({ number }) => number === part.number);
    const gap = (part.publishedAt ?? Infinity) - (had?.publishedAt ?? Infinity);
    if (rounds.length === 0 || gap > FOLLOWS_WITHIN_MS) rounds.push([part]);
    else rounds.at(-1)!.push(part);
  }
  return rounds;
}

/** The stories among `episodes`, all those of one podcast, in any order. */
export function storiesOf(episodes: readonly Titled[]): Stories {
  // Two without a date are NaN apart, and so go by their ids too.
  const oldest = episodes
    .flatMap((episode) => partOf(episode) ?? [])
    .sort(
      (a, b) => (a.publishedAt ?? Infinity) - (b.publishedAt ?? Infinity) || (a.id < b.id ? -1 : 1),
    );
  const named = grouped(oldest, ({ id, before, after }) =>
    before !== '' ? `before ${before}` : after !== '' ? `after ${after}` : id,
  )
    .flatMap(runsOf)
    .flatMap(told)
    .flatMap(toldAgain);
  const storyOf = new Map(named.flatMap((story) => story.map(({ id }) => [id, story] as const)));
  // Under two titles, the next part to come out goes on with the story whose number it follows.
  for (const [n, one] of oldest.entries()) {
    const next = oldest[n + 1];
    if (next?.number !== one.last + 1 || !follows(one, next)) continue;
    const [mine, theirs] = [storyOf.get(one.id)!, storyOf.get(next.id)!];
    const numbers = new Set(mine.map(({ number }) => number));
    if (theirs.some(({ number }) => numbers.has(number))) continue;
    const both = [...mine, ...theirs];
    for (const part of both) storyOf.set(part.id, both);
  }
  const stories = new Map<string, readonly string[]>();
  for (const story of new Set(storyOf.values())) {
    for (const whole of unbroken(story)) {
      if (whole.length < 2) continue;
      const ids = whole.map(({ id }) => id);
      for (const id of ids) stories.set(id, ids);
    }
  }
  return stories;
}

/**
 * `story` by its numbers, those of one number in the order they came out, cut where one is missing: that may
 * be there under another title, and would come after what follows it.
 */
function unbroken(story: readonly Part[]): Part[][] {
  const cut: Part[][] = [];
  let last = -1;
  for (const part of story.toSorted((a, b) => a.number - b.number)) {
    if (cut.length > 0 && part.number <= last + 1) cut.at(-1)!.push(part);
    else cut.push([part]);
    last = Math.max(last, part.last);
  }
  return cut;
}

/** Whether `next` came out on a later day than `one`, and soon. */
function follows(one: Part, next: Part): boolean {
  if (one.publishedAt === null || next.publishedAt === null) return false;
  const day = (at: number) => Math.floor(at / DAY_MS);
  return (
    day(one.publishedAt) !== day(next.publishedAt) &&
    next.publishedAt - one.publishedAt <= FOLLOWS_WITHIN_MS
  );
}

/** `items` with the parts of each story together, where the first of them stands. */
export function together<T>(items: readonly T[], stories: Stories, idOf: (item: T) => string): T[] {
  if (stories.size === 0) return [...items];
  const byId = new Map(items.map((item) => [idOf(item), item]));
  const placed = new Set<readonly string[]>();
  return items.flatMap((item) => {
    const story = stories.get(idOf(item));
    if (story === undefined) return [item];
    if (placed.has(story)) return [];
    placed.add(story);
    return story.flatMap((id) => byId.get(id) ?? []);
  });
}

/** How long after it came out an episode may reach the index and still be news, and not a podcast's back catalogue. */
const LATE_MS = 14 * DAY_MS;

/** When each of `episodes` that was news then reached the index, by its id. */
export const arrivals = (
  episodes: readonly { id: string; publishedAt: number | null; createdAt: number }[],
): ReadonlyMap<string, number> =>
  new Map(
    episodes.flatMap(({ id, publishedAt, createdAt }) =>
      publishedAt !== null && createdAt - publishedAt <= LATE_MS ? [[id, createdAt]] : [],
    ),
  );

/**
 * Whether `id` arrived after `since`, or a later part of its story did, which brings the parts before it along.
 * When it came to the index counts, not its date, which is earlier.
 */
export function cameSince(
  id: string,
  arrived: ReadonlyMap<string, number>,
  stories: Stories,
  since: number,
): boolean {
  const story = stories.get(id) ?? [id];
  return story.slice(story.indexOf(id)).some((part) => (arrived.get(part) ?? 0) > since);
}
