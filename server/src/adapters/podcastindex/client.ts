/**
 * PodcastIndex's podcast search (`new PodcastIndexClient({ baseUrl, key, secret, fetch })`), which lists
 * independent shows Apple's directory lacks. Each call is signed: `Authorization` is the SHA-1 of the
 * key, the secret and the time, which is sent beside it, so the secret itself never leaves the server.
 *
 * `searchShows(words)` answers the shows that can be subscribed to, those named by the words first. A
 * row is dropped when PodcastIndex no longer reads its feed, when it counts no episodes, or when the
 * feed's address alone is refused (`publicFeedUrl`). A failure is an `AdapterError`.
 */
import { createHash } from 'node:crypto';
import { type FetchLike, requestJson } from '../http/fetch.js';
import { publicFeedUrl } from '../http/publicFetch.js';
import { type PodcastIndexRow, searchAnswerSchema } from './schemas.js';

export const PODCASTINDEX_URL = 'https://api.podcastindex.org/api/1.0';
/** How many rows a search asks for. */
const SEARCH_LIMIT = 25;
const LIMIT_MS = 10_000;
const MAX_BYTES = 2 * 1024 * 1024;

/** A show a person can subscribe to, as PodcastIndex lists it. */
export interface PodcastIndexShow {
  title: string;
  /** Who makes it; null when the feed names no one. */
  host: string | null;
  feedUrl: string;
  /** Digits; null when PodcastIndex knows none. */
  itunesId: string | null;
  episodes: number;
}

export interface PodcastIndexClientOptions {
  baseUrl: string;
  key: string;
  secret: string;
  fetch: FetchLike;
  now?: () => number;
}

function showOf(row: PodcastIndexRow): PodcastIndexShow | null {
  const feedUrl = publicFeedUrl(row.url);
  if (feedUrl === null || row.dead === 1 || !row.episodeCount) return null;
  return {
    title: row.title,
    host: row.author?.trim() || null,
    feedUrl,
    itunesId: row.itunesId ? String(row.itunesId) : null,
    episodes: row.episodeCount,
  };
}

export class PodcastIndexClient {
  constructor(private readonly opts: PodcastIndexClientOptions) {}

  async searchShows(words: string): Promise<PodcastIndexShow[]> {
    const { baseUrl, key, secret, fetch, now = Date.now } = this.opts;
    const url = new URL(`${baseUrl}/search/byterm`);
    url.searchParams.set('q', words);
    url.searchParams.set('max', String(SEARCH_LIMIT));
    url.searchParams.set('similar', 'true');
    const at = String(Math.floor(now() / 1000));
    const rows = await requestJson(
      fetch,
      url.toString(),
      {
        maxBytes: MAX_BYTES,
        timeoutMs: LIMIT_MS,
        headers: {
          'user-agent': 'Auralis',
          'x-auth-key': key,
          'x-auth-date': at,
          authorization: createHash('sha1').update(`${key}${secret}${at}`).digest('hex'),
        },
      },
      searchAnswerSchema,
    );
    return rows.flatMap((row) => showOf(row) ?? []);
  }
}
