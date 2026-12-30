/**
 * PodcastIndex's podcast search (`new PodcastIndexClient({ baseUrl, key, secret, fetch })`), which lists
 * independent podcasts Apple's directory lacks. Each call is signed: `Authorization` is the SHA-1 of the
 * key, the secret and the time, which is sent beside it, so the secret itself never leaves the server.
 *
 * `searchPodcasts(words)` answers the podcasts that can be subscribed to, those named by the words first. A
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

/** A podcast a person can subscribe to, as PodcastIndex lists it. */
export interface IndexPodcast {
  /** PodcastIndex's own id, digits. */
  indexId: string;
  title: string;
  /** Who makes it; null when the feed names no one. */
  host: string | null;
  feedUrl: string;
  /** Digits; null when PodcastIndex knows none. */
  itunesId: string | null;
  episodes: number;
  /** Its cover's address, on any host, always https; null when it names none. */
  art: string | null;
}

export interface PodcastIndexClientOptions {
  baseUrl: string;
  key: string;
  secret: string;
  fetch: FetchLike;
  now?: () => number;
}

/** A cover's address, over https whatever the feed wrote, as most hosts only send http on to it. */
function coverOf(address: string | null | undefined): string | null {
  const named = address ? publicFeedUrl(address) : null;
  return named === null ? null : named.replace(/^http:/, 'https:');
}

function podcastOf(row: PodcastIndexRow): IndexPodcast | null {
  const feedUrl = publicFeedUrl(row.url);
  if (feedUrl === null || row.dead === 1 || !row.episodeCount) return null;
  return {
    indexId: String(row.id),
    title: row.title,
    host: row.author?.trim() || null,
    feedUrl,
    itunesId: row.itunesId ? String(row.itunesId) : null,
    episodes: row.episodeCount,
    art: coverOf(row.artwork),
  };
}

export class PodcastIndexClient {
  constructor(private readonly opts: PodcastIndexClientOptions) {}

  async searchPodcasts(words: string): Promise<IndexPodcast[]> {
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
    return rows.flatMap((row) => podcastOf(row) ?? []);
  }
}
