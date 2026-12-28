/**
 * YouTube as one signed-in person, by their browser's cookies: how far they are in videos, and telling
 * it a new place.
 *
 * - `signedIn()`: which account it is, by YouTube's own id, or null when the answer does not say; throws
 *   `YoutubeSignedOut` unless YouTube takes the sign-in.
 * - `history(wanted, pages)`: where they are in each of the `wanted` videos their watch history names,
 *   the last watched first. Every other row is dropped as it is read.
 * - `place(id, place)`: sets where they are in a video as YouTube's own player does, from the
 *   signed-in watch page; finished is its whole length.
 *
 * The cookies go to `https://www.youtube.com`, and to `https://s.youtube.com` for the two addresses there a
 * watch page names for a place; each keeps to its own domain, and no redirect is followed. `cookies` holds them as YouTube last changed them. A refusal is `YoutubeBlocked`, anything else that
 * goes wrong an `AdapterError`; neither says what was sent.
 */
import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { AdapterError, type FetchLike, requestJson } from '../http/fetch.js';
import { askYoutube, blockedOr, stoppedBy, YOUTUBE_URL } from './client.js';
import { afterSetCookie, cookieHeader, type Cookies } from './cookies.js';
import {
  collect,
  historyRowSchema,
  read,
  signedInSchema,
  type WatchPlayer,
  watchPlayerSchema,
  type YtHistoryPlace,
  type YtPlace,
} from './schemas.js';

/** YouTube answered as it answers anybody: it no longer takes the sign-in. */
export class YoutubeSignedOut extends Error {
  constructor() {
    super('YouTube does not take this sign-in');
    this.name = 'YoutubeSignedOut';
  }
}

export interface YoutubeAccountOptions {
  fetch: FetchLike;
  cookies: Cookies;
  now: () => number;
  signal?: AbortSignal;
}

/** A browser's own, as the cookies come from one. */
const USER_AGENT =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const MOST_PAGE_BYTES = 16 * 1024 * 1024;

const TRACKING_URL = 'https://s.youtube.com';
const TRACKING_PATHS = new Set(['/api/stats/playback', '/api/stats/watchtime']);

/** Whether the cookies may go to an address. */
const isAllowed = ({ origin, pathname }: URL): boolean =>
  origin === YOUTUBE_URL || (origin === TRACKING_URL && TRACKING_PATHS.has(pathname));

const SCHEMES = [
  ['SAPISIDHASH', ['SAPISID', '__Secure-3PAPISID']],
  ['SAPISID1PHASH', ['__Secure-1PAPISID']],
  ['SAPISID3PHASH', ['__Secure-3PAPISID']],
] as const;

const PLAYER = 'ytInitialPlayerResponse = ';

/** The JSON object that begins at `from` in a page's script, up to its own closing brace. */
function objectAt(page: string, from: number): unknown {
  let depth = 0;
  let quoted = false;
  for (let i = from; i < page.length; i += 1) {
    const c = page[i];
    if (quoted) {
      if (c === '\\') i += 1;
      else if (c === '"') quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === '{') depth += 1;
    else if (c === '}' && --depth === 0) {
      try {
        return JSON.parse(page.slice(from, i + 1));
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

/** What asks for the page after `answer`; undefined on the last. YouTube wraps one such command in another. */
function nextPage(answer: unknown): string | undefined {
  const commands = collect(answer, 'continuationCommand').flatMap((one) => [
    one,
    ...collect(one, 'continuationCommand'),
  ]);
  const schema = z.object({
    token: z.string().min(1),
    request: z.literal('CONTINUATION_REQUEST_TYPE_BROWSE'),
  });
  return read(commands, schema).at(-1)?.token;
}

export class YoutubeAccountClient {
  cookies: Cookies;

  constructor(private readonly opts: YoutubeAccountOptions) {
    this.cookies = opts.cookies;
  }

  async signedIn(): Promise<string | null> {
    const answer = await this.browse({ browseId: 'FEhistory' });
    const [context] = read(
      collect(answer, 'mainAppWebResponseContext'),
      z.object({ datasyncId: z.string().min(1) }),
    );
    return context?.datasyncId ?? null;
  }

  async history(wanted: ReadonlySet<string>, pages: number): Promise<Map<string, YtHistoryPlace>> {
    const found = new Map<string, YtHistoryPlace>();
    let body: Record<string, unknown> = { browseId: 'FEhistory' };
    for (let page = 1; page <= pages; page += 1) {
      const answer = await this.browse(body);
      const rows = collect(answer, 'lockupViewModel');
      for (const { id, place } of read(rows, historyRowSchema)) {
        if (wanted.has(id) && !found.has(id)) found.set(id, place);
      }
      const next = nextPage(answer);
      if (rows.length === 0 || next === undefined) break;
      body = { continuation: next };
    }
    return found;
  }

  async place(id: string, place: YtPlace): Promise<void> {
    const { playbackTracking: tracking, videoDetails } = await this.player(id);
    const length = videoDetails.lengthSeconds;
    const at = (place.finished ? length : Math.min(place.position, length)).toFixed(3);
    const cpn = randomBytes(12).toString('base64url');
    const said = { ver: '2', cpn, cmt: at, el: 'detailpage' };
    const { videostatsPlaybackUrl: play, videostatsWatchtimeUrl: watched } = tracking;
    await this.tell(play.baseUrl, id, said);
    await this.tell(watched.baseUrl, id, { ...said, st: '0', et: at, state: 'paused' });
  }

  private async browse(body: Record<string, unknown>): Promise<unknown> {
    const { now, signal } = this.opts;
    let answer: unknown;
    try {
      answer = await askYoutube({ baseUrl: YOUTUBE_URL, fetch: this.fetch, now }, 'browse', body, {
        headers: this.signature(),
        ...(signal === undefined ? {} : { signal }),
      });
    } catch (error) {
      throw this.refusal(error);
    }
    const [said] = read(collect(answer, 'params'), signedInSchema);
    if (said === undefined) {
      throw new AdapterError('parse', 'POST /youtubei/v1/browse', 'it does not say who asked');
    }
    if (!said) throw new YoutubeSignedOut();
    return answer;
  }

  private async player(id: string): Promise<WatchPlayer> {
    const url = `${YOUTUBE_URL}/watch?v=${encodeURIComponent(id)}&hl=en`;
    const page = await this.get(url, {}, z.string());
    if (!page.includes('"LOGGED_IN":true')) {
      if (page.includes('"LOGGED_IN":false')) throw new YoutubeSignedOut();
      throw new AdapterError('parse', 'GET /watch', 'it does not say who asked');
    }
    const at = page.indexOf(PLAYER);
    const player = watchPlayerSchema.safeParse(
      at === -1 ? undefined : objectAt(page, at + PLAYER.length),
    );
    if (!player.success) {
      throw new AdapterError('parse', 'GET /watch', 'the page tells no way to say a place');
    }
    return player.data;
  }

  private async tell(address: string, id: string, said: Record<string, string>): Promise<void> {
    const url = new URL(address);
    if (!isAllowed(url) || !TRACKING_PATHS.has(url.pathname)) {
      throw new AdapterError('parse', 'GET /watch', 'a place would go to another address');
    }
    for (const [name, value] of Object.entries(said)) url.searchParams.set(name, value);
    const headers = { origin: YOUTUBE_URL, referer: `${YOUTUBE_URL}/watch?v=${id}` };
    await this.get(url.toString(), headers, z.unknown());
  }

  private async get<T>(
    url: string,
    headers: Record<string, string>,
    schema: z.ZodType<T>,
  ): Promise<T> {
    const init = { headers: { accept: '*/*', ...headers }, maxBytes: MOST_PAGE_BYTES };
    try {
      return await requestJson(stoppedBy(this.fetch, this.opts.signal), url, init, schema);
    } catch (error) {
      throw this.refusal(error);
    }
  }

  private refusal(error: unknown): unknown {
    return error instanceof AdapterError && error.status === 401
      ? new YoutubeSignedOut()
      : blockedOr(error);
  }

  /** `Authorization` as YouTube's page signs a call, from the cookies as they are now. */
  private signature(): Record<string, string> {
    const at = Math.floor(this.opts.now() / 1000);
    const hashes = SCHEMES.flatMap(([scheme, names]) => {
      const value = names.map((name) => this.cookies[name]?.value).find((v) => v !== undefined);
      if (value === undefined) return [];
      const hash = createHash('sha1').update(`${at} ${value} ${YOUTUBE_URL}`).digest('hex');
      return [`${scheme} ${at}_${hash}`];
    });
    return {
      authorization: hashes.join(' '),
      origin: YOUTUBE_URL,
      'x-origin': YOUTUBE_URL,
      'x-goog-authuser': '0',
    };
  }

  /** The one way out: the cookies go nowhere else, and what YouTube changes of them is kept. */
  private readonly fetch: FetchLike = async (url, init) => {
    const to = new URL(url);
    if (!isAllowed(to)) throw new Error('no address for a sign-in');
    const { fetch, now } = this.opts;
    const response = await fetch(url, {
      ...init,
      redirect: 'manual',
      headers: {
        ...(init?.headers as Record<string, string> | undefined),
        'user-agent': USER_AGENT,
        'accept-language': 'en',
        cookie: cookieHeader(this.cookies, to.host, now()),
      },
    });
    const set = response.headers.getSetCookie();
    this.cookies = afterSetCookie(this.cookies, set, to.host, now());
    return response;
  };
}
