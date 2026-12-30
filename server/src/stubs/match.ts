/**
 * Whether a file holds a feed item's episode. A shared title proves nothing: a podcast can have two
 * "Q&A"s, and a feed that lists only its newest episodes hides the older one. So the address in the
 * file's own tags decides, and where the feed has none such, its length and date.
 */
import type { FeedEpisode } from '../adapters/feed/client.js';

/** What is known of a file besides its name. */
export interface FileFacts {
  /** Where its audio came from, by its own tags; null when they do not say. */
  readonly address: string | null;
  /**
   * The address Audiobookshelf has for it. It may have found that by title, giving an old file a new
   * episode's address and date, so the length has to agree too.
   */
  readonly linked: string | null;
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
  const own = facts.address === null ? null : at(facts.address);
  if (own !== null) return own === item;
  const linked = facts.linked === null ? null : at(facts.linked);
  if (linked !== null && linked !== item) return false;
  const date = isSameDate(facts.pubDate, item.publishedAt);
  if (date === false) return false;
  if (facts.size !== null && facts.size === item.enclosureLength) return true;

  const areTimed = Boolean(facts.duration && item.duration);
  const apart = Math.abs((facts.duration ?? 0) - (item.duration ?? 0));
  const isExact = areTimed && apart <= SAME_DURATION_S;
  const isNear = isExact || (areTimed && apart <= item.duration! * NEAR);
  if (linked !== null) return isNear;
  // Its address is one the feed no longer has: another episode's, or this one's at an earlier host.
  if (facts.address !== null || facts.linked !== null) return date === true && isNear;
  return areTimed ? isExact || (date === true && isNear) : date === true;
}
