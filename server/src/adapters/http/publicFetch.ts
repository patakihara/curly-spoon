/**
 * A fetch for an address some other service wrote, reaching only the public internet: https, a
 * public address, never a redirect. The name is looked up once and every address checked, and the
 * connection is held to those addresses, so a name that answers differently a moment later (DNS
 * rebinding) still cannot reach the household's own network. TLS is still checked against the name.
 * It goes through `https.request` rather than `fetch`, whose connection cannot be given an address
 * without the `undici` package.
 */
import { lookup as lookupName } from 'node:dns/promises';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { BlockList, type LookupFunction, isIP } from 'node:net';
import { Readable } from 'node:stream';
import type { FetchLike } from './fetch.js';

/** Every address range that is not the public internet. */
const NOT_PUBLIC = new BlockList();
for (const [address, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 3],
] as const) {
  NOT_PUBLIC.addSubnet(address, prefix, 'ipv4');
}

/**
 * IPv6's global unicast range, the only IPv6 that is the public internet. Reserved `::/8` (the IPv4
 * mapped and translated forms among it), unique local, link local and multicast all lie outside.
 */
const GLOBAL_V6 = new BlockList();
GLOBAL_V6.addSubnet('2000::', 3, 'ipv6');
/** The special ranges inside it: Teredo and other IETF use, documentation, 6to4. */
for (const [address, prefix] of [
  ['2001::', 32],
  ['2001:db8::', 32],
  ['2002::', 16],
] as const) {
  NOT_PUBLIC.addSubnet(address, prefix, 'ipv6');
}

const familyOf = (address: string) => (isIP(address) === 6 ? 6 : 4);

const isPublicAddress = (address: string) =>
  familyOf(address) === 6
    ? GLOBAL_V6.check(address, 'ipv6') && !NOT_PUBLIC.check(address, 'ipv6')
    : !NOT_PUBLIC.check(address, 'ipv4');

const PRIVATE = 'a private address';

const hostOf = (url: URL) => url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '');

/** Why the host alone rules this out, or null. A name with no dot is a container's or the LAN's. */
function refusedHost(url: URL): string | null {
  const host = hostOf(url);
  if (isIP(host) !== 0) return isPublicAddress(host) ? null : 'a private address';
  if (!host.includes('.') || /\.(?:localhost|local|internal|lan)$/i.test(host)) {
    return PRIVATE;
  }
  return null;
}

/** Why the address alone rules this out, or null: https to a public host only. */
export function refusedUrl(url: URL): string | null {
  if (url.protocol !== 'https:') return 'not https';
  return refusedHost(url);
}

/** Why a feed address alone rules it out, or null: http or https, any port, no credentials. */
export function refusedFeedUrl(url: URL): string | null {
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return 'not http or https';
  if (url.username !== '' || url.password !== '') return 'credentials';
  return refusedHost(url);
}

/** A feed's address as a catalogue lists it, or null when that alone rules it out. */
export function publicFeedUrl(address: string): string | null {
  const url = URL.canParse(address) ? new URL(address) : null;
  return url === null || refusedFeedUrl(url) !== null ? null : url.toString();
}

/** `https.request`'s shape, so a test can hold a connection to a local server. */
export type PinnedRequest = typeof httpsRequest;

/** A name's lookup that answers only these addresses. */
const pinnedLookup = (addresses: readonly string[]): LookupFunction =>
  ((_host: string, options: { all?: boolean }, done: (...answer: unknown[]) => void) => {
    const found = addresses.map((address) => ({ address, family: familyOf(address) }));
    if (options.all === true) done(null, found);
    else done(null, found[0]?.address, found[0]?.family);
  }) as LookupFunction;

/** A GET connecting only to `addresses`, whatever the name says now. A redirect is its answer. */
export function pinnedGet(
  url: URL,
  addresses: readonly string[],
  init?: RequestInit,
  request: PinnedRequest = httpsRequest,
): Promise<Response> {
  return new Promise((resolve, reject) => {
    const asked = request(
      url,
      {
        method: 'GET',
        lookup: pinnedLookup(addresses),
        headers: Object.fromEntries(new Headers(init?.headers).entries()),
        ...(init?.signal ? { signal: init.signal } : {}),
      },
      (answer) => {
        const headers = new Headers();
        for (const [name, value] of Object.entries(answer.headers)) {
          if (typeof value === 'string') headers.set(name, value);
        }
        const status = answer.statusCode ?? 502;
        const empty = status === 204 || status === 205 || status === 304;
        if (empty) answer.resume();
        // A client that stops reading has this body's stream cancelled, which closes the socket.
        const body = empty ? null : (Readable.toWeb(answer) as ReadableStream<Uint8Array>);
        resolve(new Response(body, { status, headers }));
      },
    );
    asked.on('error', reject);
    asked.end();
  });
}

/** Every address a name stands for, as the system's resolver answers. */
export const addressesOf = async (host: string): Promise<string[]> =>
  (await lookupName(host, { all: true })).map(({ address }) => address);

export interface PublicFetchOptions {
  /** What a name resolves to, every address of it; the system's own answer unless given. */
  lookup?: (host: string) => Promise<string[]>;
  request?: PinnedRequest;
}

/** Every address `url`'s host stands for, each one public; throws otherwise. */
async function publicAddresses(url: URL, lookup: typeof addressesOf): Promise<string[]> {
  const host = hostOf(url);
  const addresses = isIP(host) !== 0 ? [host] : await lookup(host);
  if (addresses.length === 0 || !addresses.every(isPublicAddress)) {
    throw new Error(PRIVATE);
  }
  return addresses;
}

/** The fetch, which throws when the address is not public, having asked nothing. */
export function publicFetch({ lookup = addressesOf, request }: PublicFetchOptions = {}): FetchLike {
  return async (input, init) => {
    const url = new URL(input);
    const refused = refusedUrl(url);
    if (refused !== null) throw new Error(refused);
    return pinnedGet(url, await publicAddresses(url, lookup), init, request);
  };
}

/**
 * A feed address `feedFetch` refused without reading it: a hop off the public internet
 * (`privateAddress`), or another scheme, credentials, too many redirects, a malformed redirect, a
 * name that does not exist or a host that refuses the connection. None of these mends itself soon.
 */
export class FeedRefused extends Error {
  override readonly name = 'FeedRefused';
  readonly privateAddress: boolean;
  constructor(reason: string) {
    super(reason);
    this.privateAddress = reason === PRIVATE;
  }
}

/** A system error's code, such as `ENOTFOUND`, or undefined. */
const codeOf = (error: unknown) =>
  error instanceof Error ? (error as NodeJS.ErrnoException).code : undefined;

/** At most this many redirects are followed before a feed is refused. */
export const FEED_MAX_REDIRECTS = 5;

export interface FeedFetchOptions {
  /** What a name resolves to, every address of it; the system's own answer unless given. */
  lookup?: (host: string) => Promise<string[]>;
  /** The request each scheme goes through, so a test can hold a connection to a local server. */
  requests?: Record<'http:' | 'https:', PinnedRequest>;
  /**
   * The one origin allowed though it is not public: this household's own feeds (`FEEDS_ORIGIN`). Only
   * an address given at it counts, never a redirect to it.
   */
  ownOrigin?: string | undefined;
  /** How many redirects are followed; `FEED_MAX_REDIRECTS` unless given. */
  maxRedirects?: number;
}

/** The feed's answer, its address after permanent redirects (301, 308) only, and the one that answered. */
export type FeedFetch = (
  input: string,
  init?: RequestInit,
) => Promise<{ response: Response; url: string; at: string }>;

/**
 * A fetch for a feed address a client named: http or https, any port. Every hop's name is looked
 * up once, every address must be public, and the connection is held to them. Redirects are
 * followed by hand, each hop checked the same way, at most `maxRedirects`.
 */
export function feedFetch({
  lookup = addressesOf,
  requests = { 'http:': httpRequest as unknown as PinnedRequest, 'https:': httpsRequest },
  ownOrigin,
  maxRedirects = FEED_MAX_REDIRECTS,
}: FeedFetchOptions = {}): FeedFetch {
  return async (input, init) => {
    let url = new URL(input);
    let named = url;
    let permanent = true;
    for (let hop = 0; ; hop++) {
      const refused = refusedFeedUrl(url);
      const isOwn = hop === 0 && url.origin === ownOrigin && (refused ?? PRIVATE) === PRIVATE;
      if (refused !== null && !isOwn) throw new FeedRefused(refused);
      const addresses = await (isOwn ? lookup(hostOf(url)) : publicAddresses(url, lookup)).catch(
        (error: unknown) => {
          if (error instanceof Error && error.message === PRIVATE) throw new FeedRefused(PRIVATE);
          throw codeOf(error) === 'ENOTFOUND' ? new FeedRefused('an unknown host') : error;
        },
      );
      const request = requests[url.protocol as 'http:' | 'https:'];
      const response = await pinnedGet(url, addresses, init, request).catch((error: unknown) => {
        throw codeOf(error) === 'ECONNREFUSED'
          ? new FeedRefused('the connection was refused')
          : error;
      });
      const location = response.headers.get('location');
      if (response.status < 300 || response.status > 399 || location === null) {
        return { response, url: named.href, at: url.href };
      }
      await response.body?.cancel();
      if (hop >= maxRedirects) throw new FeedRefused('too many redirects');
      permanent &&= response.status === 301 || response.status === 308;
      if (!URL.canParse(location, url.href)) throw new FeedRefused('a malformed redirect');
      url = new URL(location, url);
      if (permanent) named = url;
    }
  };
}

/** The body, reading no further than the cap whatever its length says; null past it. */
export async function readCapped(response: Response, cap: number): Promise<Uint8Array | null> {
  if (response.body === null) return new Uint8Array();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(chunks);
    total += value.byteLength;
    if (total > cap) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
}

/** What an enclosure read asks: the client's `Range`, if any, and a way to stop it. */
export interface EnclosureInit {
  /** The name it is asked under, where not the stubs'. */
  readonly agent?: string;
  readonly range?: string | null;
  readonly signal?: AbortSignal;
}

/** An episode's audio from its feed's enclosure address. */
export type EnclosureFetch = (url: string, init?: EnclosureInit) => Promise<Response>;

/**
 * Reads an enclosure as `feedFetch` reads a feed (http or https, every hop's every address public,
 * pinned, redirects by hand, no credentials), passing on a `Range` and streaming the body: nothing
 * is buffered or capped, so a whole episode flows straight to its reader. A server that ignores
 * `Range` answers 200, passed on as is.
 */
export function enclosureFetch(options: FeedFetchOptions): EnclosureFetch {
  const fetchFeed = feedFetch(options);
  return async (url, init = {}) => {
    const headers: Record<string, string> = { 'user-agent': init.agent ?? 'auralis-stubs' };
    if (init.range != null) headers['range'] = init.range;
    const { response } = await fetchFeed(url, {
      headers,
      ...(init.signal ? { signal: init.signal } : {}),
    });
    return response;
  };
}
