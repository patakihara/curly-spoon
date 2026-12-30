/**
 * Apple Podcasts' "You Might Also Like" for a podcast, read from its public page
 * (`new ApplePodcastsClient({ baseUrl, fetch, timeoutMs? })`): no key, no account. Apple's own API
 * for it needs a developer token, and iTunes' search has no such list. It answers iTunes ids;
 * `ItunesClient.lookup` says which feed each one is.
 */
import { type FetchLike, requestJson } from '../http/fetch.js';
import { alsoLikeSchema } from './schemas.js';

export const APPLE_PODCASTS_URL = 'https://podcasts.apple.com';
/** The storefront asked: the shelf is found by its English title. */
const STOREFRONT = 'us';
const LIMIT_MS = 15_000;
/** A page is about 600 KB. */
const MAX_BYTES = 6 * 1024 * 1024;

export interface ApplePodcastsClientOptions {
  baseUrl: string;
  fetch: FetchLike;
  timeoutMs?: number;
}

export class ApplePodcastsClient {
  constructor(private readonly opts: ApplePodcastsClientOptions) {}

  /** The iTunes ids of the podcasts this one's listeners also like, best first. */
  alsoLike(itunesId: string): Promise<string[]> {
    const base = this.opts.baseUrl.endsWith('/') ? this.opts.baseUrl : `${this.opts.baseUrl}/`;
    return requestJson(
      this.opts.fetch,
      new URL(`${STOREFRONT}/podcast/id${encodeURIComponent(itunesId)}`, base).toString(),
      {
        headers: { accept: 'text/html' },
        maxBytes: MAX_BYTES,
        timeoutMs: this.opts.timeoutMs ?? LIMIT_MS,
      },
      alsoLikeSchema,
    );
  }
}
