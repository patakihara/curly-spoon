/**
 * The SponsorBlock client: the parts of a YouTube video its viewers marked. It is a public service with no
 * key. It is asked by the first characters of the hash of the video's id and answers for every video whose hash
 * begins so, about a hundred, so it is never told which one is played. None of those marked is a 404.
 */
import { createHash } from 'node:crypto';
import { AdapterError, type FetchLike, requestJson } from '../http/fetch.js';
import { segmentsSchema, type SponsorSegment } from './schemas.js';

export const SPONSORBLOCK_URL = 'https://sponsor.ajay.app';

/**
 * What is asked for, by SponsorBlock's names; `interaction` is a reminder to like or subscribe. All of them, whatever
 * a person chose, so one answer does for everyone.
 */
export const CATEGORIES = [
  'sponsor',
  'selfpromo',
  'interaction',
  'intro',
  'outro',
  'preview',
  'hook',
  'filler',
  'music_offtopic',
] as const;

/** An answer larger than this is refused rather than read; a usual one is 30 KB. */
export const SPONSORBLOCK_MAX_BYTES = 2 * 1024 * 1024;
/** It usually answers within a fifth of a second. */
const TIMEOUT_MS = 4_000;
const HASH_PREFIX = 4;

export class SponsorblockClient {
  constructor(private readonly opts: { baseUrl: string; fetch: FetchLike }) {}

  /** The marked parts of one video, in no order; empty when it has none. */
  async segments(videoId: string): Promise<SponsorSegment[]> {
    const prefix = createHash('sha256').update(videoId).digest('hex').slice(0, HASH_PREFIX);
    const base = this.opts.baseUrl.endsWith('/') ? this.opts.baseUrl : `${this.opts.baseUrl}/`;
    const url = new URL(`api/skipSegments/${prefix}`, base);
    url.searchParams.set('categories', JSON.stringify(CATEGORIES));
    url.searchParams.set('actionTypes', JSON.stringify(['skip']));
    try {
      const videos = await requestJson(
        this.opts.fetch,
        url.toString(),
        { maxBytes: SPONSORBLOCK_MAX_BYTES, timeoutMs: TIMEOUT_MS },
        segmentsSchema,
      );
      return videos.filter(({ videoID }) => videoID === videoId).flatMap((one) => one.segments);
    } catch (error) {
      if (error instanceof AdapterError && error.kind === 'status' && error.status === 404) {
        return [];
      }
      throw error;
    }
  }
}
