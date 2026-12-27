/**
 * Whether a file holds a feed item's episode. A shared title proves nothing: a show can have two
 * "Q&A"s, and a feed that lists only its newest episodes hides the older one. So the file's own
 * address decides, and where it has none, its length and date.
 */
import type { FeedEpisode } from '../adapters/feed/client.js';

/** What is known of a file besides its name. */
export interface FileFacts {
  /** Where its audio came from; null when nothing says. */
  readonly address: string | null;
  /** Bytes. */
  readonly size: number | null;
  /** Seconds. */
  readonly duration: number | null;
  /** As Audiobookshelf holds it: a feed's full date, or a file tag's, often the year alone. */
  readonly pubDate: string | null;
}

const SAME_DURATION_S = 2;
const NEAR = 0.01;
const SAME_DATE_MS = 2 * 24 * 3600 * 1000;
const AUDIO_NAME = /\.(?:mp3|m4a|m4b|mp4|aac|ogg|oga|opus|webm|flac|wav)$/i;

const withoutQuery = (url: string): string => url.split(/[?#]/)[0]!;

/** Feed items by a key, with null where two share one. An empty key is nobody's. */
export function byKey(
  episodes: readonly FeedEpisode[],
  keysOf: (episode: FeedEpisode) => readonly string[],
): Map<string, FeedEpisode | null> {
  const found = new Map<string, FeedEpisode | null>();
  for (const episode of episodes) {
    for (const key of new Set(keysOf(episode))) {
      if (key !== '') found.set(key, found.has(key) ? null : episode);
    }
  }
  return found;
}

/**
 * The feed's item at an address. The whole address counts, or the address without its query (a
 * token there changes) when it names an audio file only one item has: `play?id=1` is not `play?id=2`.
 */
export function addressBook(items: readonly FeedEpisode[]): (url: string) => FeedEpisode | null {
  const whole = byKey(items, (e) => [e.enclosureUrl ?? '']);
  const bare = byKey(items, (e) => [withoutQuery(e.enclosureUrl ?? '')]);
  return (url) => {
    const exact = whole.get(url);
    if (exact !== undefined) return exact;
    const path = withoutQuery(url);
    return AUDIO_NAME.test(path) ? (bare.get(path) ?? null) : null;
  };
}

/** Whether the dates agree; null when either is unknown, or only the year is known and agrees. */
function isSameDate(pubDate: string | null, publishedAt: number | null): boolean | null {
  if (pubDate === null || publishedAt === null) return null;
  const year = /^\s*(\d{4})\s*$/.exec(pubDate)?.[1];
  if (year !== undefined) {
    return Number(year) === new Date(publishedAt).getUTCFullYear() ? null : false;
  }
  const at = Date.parse(pubDate);
  return Number.isNaN(at) ? null : Math.abs(at - publishedAt) <= SAME_DATE_MS;
}

/** Whether nothing says the file is of another date than the item. */
export const mayShareDate = (facts: FileFacts, item: FeedEpisode): boolean =>
  isSameDate(facts.pubDate, item.publishedAt) !== false;

/** Whether the file holds the item's episode, given that its name says so. Unsure is no. */
export function holdsEpisode(
  facts: FileFacts,
  item: FeedEpisode,
  at: (url: string) => FeedEpisode | null,
): boolean {
  if (facts.address !== null) {
    const found = at(facts.address);
    if (found !== null) return found === item;
  }
  const date = isSameDate(facts.pubDate, item.publishedAt);
  if (date === false) return false;
  if (facts.size !== null && facts.size === item.enclosureLength) return true;
  // It names an address the feed no longer has, and its length is another.
  if (facts.address !== null) return false;
  if (!facts.duration || !item.duration) return date === true;
  const apart = Math.abs(facts.duration - item.duration);
  return apart <= SAME_DURATION_S || (date === true && apart <= item.duration * NEAR);
}
