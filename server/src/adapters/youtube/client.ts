/**
 * YouTube channels, read as its web page reads them: no key, cookie or account, one call at a time.
 *
 * - `search(q)`: the channels YouTube finds for these words, in its order, less the ones it makes itself
 *   to hold an artist's songs.
 * - `named(address)`: the channel a pasted address names (`/channel/UC…`, `/@name`, `/c/…`,
 *   `/user/…`), or null for any other address.
 * - `channel(id)`: a channel's own title, description and picture; null when there is none.
 * - `uploads(id)`: its newest 100 ordinary videos, newest first, in one call. YouTube keeps a list
 *   per channel of its videos without Shorts and streams (`UULF…`), and that is the one read.
 * - `video(id)`: what one video says of itself; null when it is gone.
 *
 * A refusal (403, 429) is thrown as `YoutubeBlocked`; anything else that goes wrong is an
 * `AdapterError`.
 */
import { z } from 'zod';
import { AdapterError, type FetchLike, requestJson } from '../http/fetch.js';
import {
  CHANNEL_ID,
  channelPageSchema,
  channelRowSchema,
  collect,
  read,
  uploadRowSchema,
  videoSchema,
  type YtChannel,
  type YtUpload,
  type YtVideo,
} from './schemas.js';

export const YOUTUBE_URL = 'https://www.youtube.com';

/** The search page's own filter for channels alone. */
export const CHANNELS_FILTER = 'EgIQAg==';

/** YouTube turned this server away; asking again soon only makes it longer. */
export class YoutubeBlocked extends Error {
  constructor() {
    super('YouTube refused');
    this.name = 'YoutubeBlocked';
  }
}

export interface YoutubeClientOptions {
  baseUrl: string;
  fetch: FetchLike;
  now: () => number;
  timeoutMs?: number;
}

/** `fetch` that also stops when `signal` aborts. */
export const stoppedBy = (fetch: FetchLike, signal: AbortSignal | undefined): FetchLike =>
  signal === undefined
    ? fetch
    : (input, init) =>
        fetch(input, {
          ...init,
          signal: init?.signal ? AbortSignal.any([init.signal, signal]) : signal,
        });

/** One call as YouTube's own web page makes it. */
export async function askYoutube(
  opts: YoutubeClientOptions,
  endpoint: string,
  body: Record<string, unknown>,
  { headers, signal }: { headers?: Record<string, string>; signal?: AbortSignal } = {},
): Promise<unknown> {
  const { baseUrl, fetch, now, timeoutMs } = opts;
  const url = new URL(`youtubei/v1/${endpoint}`, `${baseUrl.replace(/\/+$/, '')}/`);
  url.searchParams.set('prettyPrint', 'false');
  const today = new Date(now()).toISOString().slice(0, 10).replace(/-/g, '');
  const client = {
    clientName: 'WEB',
    clientVersion: `2.${today}.01.00`,
    hl: 'en',
    gl: 'US',
  };
  try {
    return await requestJson(
      stoppedBy(fetch, signal),
      url.toString(),
      {
        method: 'POST',
        json: { context: { client }, ...body },
        ...(headers === undefined ? {} : { headers }),
        ...(timeoutMs === undefined ? {} : { timeoutMs }),
      },
      z.unknown(),
    );
  } catch (error) {
    throw blockedOr(error);
  }
}

/** `YoutubeBlocked` for a refusal (403, 429), else the failure as it was. */
export const blockedOr = (error: unknown): unknown =>
  error instanceof AdapterError && (error.status === 403 || error.status === 429)
    ? new YoutubeBlocked()
    : error;

/** A channel YouTube makes itself to hold an artist's songs. */
const MUSIC_CHANNEL = / - Topic$/;

const PAGE_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com']);

/** The page a pasted address names, when it is one of a channel's. */
function channelPage(address: string): string | null {
  const given = /^https?:\/\//i.test(address) ? address : `https://${address}`;
  if (!URL.canParse(given)) return null;
  const { hostname, pathname } = new URL(given);
  if (!PAGE_HOSTS.has(hostname.toLowerCase())) return null;
  const found = /^\/(?:channel\/UC[\w-]{22}|@[^/]+|c\/[^/]+|user\/[^/]+)/.exec(pathname);
  return found === null ? null : `https://www.youtube.com${found[0]}`;
}

/** Whether `q` is a channel's address, which names one channel and is searched for nowhere else. */
export const isChannelAddress = (q: string): boolean => channelPage(q.trim()) !== null;

export class YoutubeClient {
  constructor(private readonly opts: YoutubeClientOptions) {}

  async search(q: string, signal?: AbortSignal): Promise<YtChannel[]> {
    const answer = await this.ask('search', { query: q, params: CHANNELS_FILTER }, signal);
    return read(collect(answer, 'channelRenderer'), channelRowSchema).filter(
      ({ title }) => !MUSIC_CHANNEL.test(title),
    );
  }

  async named(address: string, signal?: AbortSignal): Promise<YtChannel | null> {
    const url = channelPage(address.trim());
    if (url === null) return null;
    const own = /\/channel\/(UC[\w-]{22})/.exec(url)?.[1];
    if (own !== undefined) return this.channel(own, signal);
    const answer = await this.ask('navigation/resolve_url', { url }, signal);
    const [id] = read(collect(answer, 'browseId'), z.string().regex(CHANNEL_ID));
    return id === undefined ? null : this.channel(id, signal);
  }

  async channel(id: string, signal?: AbortSignal): Promise<YtChannel | null> {
    const answer = await this.ask('browse', { browseId: id }, signal);
    const [page] = read(collect(answer, 'channelMetadataRenderer'), channelPageSchema);
    return page ?? null;
  }

  async uploads(id: string, signal?: AbortSignal): Promise<YtUpload[]> {
    const answer = await this.ask('browse', { browseId: `VLUULF${id.slice(2)}` }, signal);
    return read(collect(answer, 'lockupViewModel'), uploadRowSchema);
  }

  async video(id: string, signal?: AbortSignal): Promise<YtVideo | null> {
    const answer = await this.ask('player', { videoId: id }, signal);
    const video = videoSchema.safeParse(answer);
    return video.success && video.data.id === id ? video.data : null;
  }

  private ask(
    endpoint: string,
    body: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<unknown> {
    return askYoutube(this.opts, endpoint, body, signal === undefined ? {} : { signal });
  }
}
