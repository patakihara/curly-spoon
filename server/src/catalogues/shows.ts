/**
 * What Search lists of podcasts: the shows iTunes' search finds, or the one show a pasted feed
 * address names, and for each the row a person sees. A search waits for iTunes only up to the limit,
 * and anything going wrong is no rows, never a failed search.
 *
 * With a PodcastIndex key, the shows it finds that iTunes did not list follow those. It gets
 * a shorter limit, since Apple's rows wait for it. What it found is kept an hour, an answer past the
 * limit too. Their covers sit on any host, so they are fetched by address only as PodcastIndex gave it,
 * public addresses alone.
 *
 * A pasted feed address is read through the feed guard (`feedFetch`): every hop must resolve to
 * public addresses only, so a private one answers no row, having connected nowhere. Its failure is
 * logged without the address, which a client named. At most `MOST_PASTED_READS` run at once, and a
 * read still running when Search answers is stopped.
 *
 * While YouTube channels can be followed, a search lists those YouTube finds for it too, among the
 * podcasts (`among`), each marked as YouTube, and a pasted channel address answers that channel
 * alone. Their pictures come only from YouTube's image hosts. What a search found is kept an hour, so
 * the same words ask YouTube once.
 *
 * A row names the household's show when the index holds one with its feed, iTunes id or channel; it then
 * says whether the person follows it, as their own library counts it. A cover comes from the
 * address iTunes or PodcastIndex gave in a search, iTunes' only from Apple's image hosts, never from a
 * client.
 */
import {
  type MediaRef,
  type RequestIds,
  RequestRef as RequestRefSchema,
  type RequestStatus,
  type SearchShow,
} from '@auralis/schema';
import { readNamedFeed } from '../adapters/feed/client.js';
import { type FeedPageEpisode, readNamedPage } from '../adapters/feed/page.js';
import type { FetchLike } from '../adapters/http/fetch.js';
import { type FeedFetch, FeedRefused, readCapped } from '../adapters/http/publicFetch.js';
import { type ItunesClient, isItunesArtHost } from '../adapters/itunes/client.js';
import { isChannelAddress } from '../adapters/youtube/client.js';
import { isYoutubeArtHost, type YtChannel, type YtUpload } from '../adapters/youtube/schemas.js';
import type { PodcastIndexClient } from '../adapters/podcastindex/client.js';
import type { JobLog } from '../jobs/schedule.js';
import { personalView } from '../library/personal.js';
import { storiesOf, together } from '../libraryIndex/parts.js';
import { feedKey, heldShows } from '../library/heldShows.js';
import { askedCard } from '../library/cards.js';
import { NOT_ASKED, requestStanding } from '../library/standing.js';
import { channelArtUrl, indexArtUrl, itunesArtUrl } from '../library/art.js';
import type { Db } from '../store/connection.js';
import { type Failed, noneOf, within } from './within.js';

const SEARCH_LIMIT_MS = 3_000;
/** PodcastIndex's own limit: well within the 2 s the one ranking gives all podcasts together. */
const INDEX_LIMIT_MS = 1_000;
/** Pasted feeds read at once; another meanwhile answers no row. */
const MOST_PASTED_READS = 4;
const MOST_KEPT = 500;
const ART_LIMIT_MS = 5_000;
const MAX_ART_BYTES = 2 * 1024 * 1024;
/** PodcastIndex's covers are as large as their makers left them. */
const MAX_INDEX_ART_BYTES = 5 * 1024 * 1024;
/** What a cover may be: anything else could carry script, which would run on the app's own address. */
const ART_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

/**
 * A show found for a search: from iTunes, from PodcastIndex, from YouTube, whose channel has no feed until it is asked
 * for, or from a pasted feed, which has no iTunes id or art.
 */
export interface FoundShow {
  itunesId: string | null;
  title: string;
  host: string | null;
  feedUrl: string;
  episodes: number | null;
  art: string | null;
  youtubeChannelId?: string;
  /** PodcastIndex's id for it, by which its cover is served. */
  indexId?: string;
  /** About how many subscribe to a channel, where YouTube says it. */
  subscribers?: number;
}

/** A show from outside the library as its page shows it. */
export interface ShowPage {
  show: FoundShow;
  description: string | null;
  episodes: FeedPageEpisode[];
}

/** A page's episodes, which have no ids, with the parts of each story together, as in a show kept here. */
function inStories(episodes: readonly FeedPageEpisode[]): FeedPageEpisode[] {
  const known = episodes.map((episode, at) => ({ ...episode, id: String(at) }));
  return together(known, storiesOf(known), ({ id }) => id).map(
    ({ id: _id, ...episode }) => episode,
  );
}

export interface ShowArt {
  type: string;
  bytes: Uint8Array;
}

export interface ShowCatalogue {
  /** The shows found for these words; none past the limit, on any failure, or once `gone` aborts. */
  search(q: string, gone: AbortSignal, failed: Failed): Promise<FoundShow[]>;
  /** The show a pasted feed address names, once the guard has read its feed; else none. */
  pasted(address: string, gone: AbortSignal, failed: Failed): Promise<FoundShow[]>;
  /**
   * A show to look at before following it: a channel, or the show a feed address names, its iTunes id
   * vouched for as in a request. Null when there is none; throws while YouTube is resting.
   */
  page(ids: RequestIds, gone: AbortSignal): Promise<ShowPage | null>;
  /** A found show's cover, by its iTunes id; null when there is none to give. */
  art(itunesId: string, gone: AbortSignal): Promise<ShowArt | null>;
  /** The cover of a show PodcastIndex found, by its id there; null when there is none to give. */
  indexArt(indexId: string, gone: AbortSignal): Promise<ShowArt | null>;
  /** A YouTube channel's picture; null when there is none to give. */
  channelArt(channelId: string, gone: AbortSignal): Promise<ShowArt | null>;
  /** Whether YouTube turned the server away lately, so that it is asked for no channels. */
  youtubeResting(): boolean;
  /**
   * A request's ids as the server can vouch for them: the iTunes id only when Auralis's own iTunes
   * answer listed it with this feed, so a client cannot pin one show's id on another's feed.
   */
  confirmed(ids: RequestIds): RequestIds;
}

/** YouTube's channels as a search needs them (`youtube/channels.ts`). */
export interface ChannelSource {
  search(q: string, pasted: boolean, signal: AbortSignal): Promise<YtChannel[]>;
  look(
    channelId: string,
    signal?: AbortSignal,
  ): Promise<{ channel: YtChannel; uploads: YtUpload[] } | null>;
  feedUrl(channelId: string): string;
  picture(channelId: string): string | null;
  /** Until when YouTube turns this server away; null while it answers. */
  resting(): number | null;
}

export interface ShowCatalogueDeps {
  itunes: Pick<ItunesClient, 'searchShows' | 'listed'>;
  /** PodcastIndex, where its key is. */
  podcastIndex?: Pick<PodcastIndexClient, 'searchShows'> | null;
  /** Reads a feed address a client named: `feedFetch` where it runs. */
  feed: FeedFetch;
  /** Asks an address iTunes or PodcastIndex wrote: `publicFetch` where it runs. */
  fetchArt: FetchLike;
  /** Where the cover of a show Browse holds is, by its iTunes id: no search has to have found it. */
  keptArt?: (itunesId: string) => string | null;
  /** YouTube's channels, while they can be followed. */
  channels?: ChannelSource | null;
  log: JobLog;
  now?: () => number;
  limitMs?: number;
}

/** Whether a search's text is a feed address to read, not words to search for. */
export function isFeedAddress(q: string): boolean {
  if (!/^https?:\/\//i.test(q)) return false;
  try {
    new URL(q);
    return true;
  } catch {
    return false;
  }
}

const SCHEME = /^(?:feed|podcasts?|pcast|itpc):(?:\/\/)?(?=\S+$)/i;
const BARE = /^(?:[\w-]+\.)+[a-z]{2,}(?::\d+)?[/?]\S*$/i;

/** The address a search's text is, as read: one copied with a podcast app's scheme, or none, too. Null for words. */
export function addressIn(q: string): string | null {
  const text = q.trim();
  const rest = text.replace(SCHEME, '');
  const address = /^https?:\/\//i.test(rest)
    ? rest
    : rest !== text || BARE.test(text)
      ? `https://${rest}`
      : null;
  return address !== null && isFeedAddress(address) ? address : null;
}

/** Channels listed for one search: enough for the one meant, and few beside the podcasts. */
const MOST_CHANNELS = 6;
const FOUND_KEPT_MS = 3_600_000;
/** Shows only PodcastIndex lists, for one search. */
const MOST_INDEPENDENT = 10;

const plain = (text: string) => text.normalize('NFKD').replace(/\p{M}/gu, '').trim().toLowerCase();

/**
 * Podcasts and channels as one list: those named exactly as searched first, then turn by turn, a
 * podcast before a channel, each in its own catalogue's order.
 */
export function among(q: string, shows: FoundShow[], channels: FoundShow[]): FoundShow[] {
  const turns = Array.from({ length: Math.max(shows.length, channels.length) }, (_, n) => [
    ...shows.slice(n, n + 1),
    ...channels.slice(n, n + 1),
  ]).flat();
  const named = (show: FoundShow) => plain(show.title) === plain(q);
  return [...turns.filter(named), ...turns.filter((show) => !named(show))];
}

/**
 * `shows`, and after them those `others` that are none of them, by feed or iTunes id. One that Apple
 * does not know, named exactly as a show it does, is left out: those are mostly imitations.
 */
function andOthers(shows: FoundShow[], others: FoundShow[]): FoundShow[] {
  const feeds = new Set(shows.map((show) => feedKey(show.feedUrl)));
  const ids = new Set(shows.map((show) => show.itunesId));
  const names = new Set(shows.map((show) => plain(show.title)));
  const news = others.filter(({ title, feedUrl, itunesId }) => {
    const isKnown = itunesId === null ? names.has(plain(title)) : ids.has(itunesId);
    const isNew = !isKnown && !feeds.has(feedKey(feedUrl));
    feeds.add(feedKey(feedUrl));
    ids.add(itunesId);
    return isNew;
  });
  return [...shows, ...news.slice(0, MOST_INDEPENDENT)];
}

/** Keeps `value`, letting the oldest go past the most kept. */
function keep<T>(kept: Map<string, T>, key: string, value: T): void {
  kept.delete(key);
  kept.set(key, value);
  const oldest = kept.keys().next().value;
  if (kept.size > MOST_KEPT && oldest !== undefined) kept.delete(oldest);
}

export function showCatalogue(deps: ShowCatalogueDeps): ShowCatalogue {
  const { itunes, feed, fetchArt, log } = deps;
  const limitMs = deps.limitMs ?? SEARCH_LIMIT_MS;
  const covers = new Map<string, string>();
  const now = deps.now ?? Date.now;
  let pastedReading = 0;

  const channelsFound = new Map<string, { at: number; found: FoundShow[] }>();
  const pictures = new Map<string, string>();

  const channelShow = (channel: YtChannel): FoundShow => {
    if (channel.art !== null) keep(pictures, channel.id, channel.art);
    return {
      itunesId: null,
      title: channel.title,
      host: channel.handle,
      feedUrl: deps.channels?.feedUrl(channel.id) ?? '',
      episodes: null,
      art: channel.art,
      youtubeChannelId: channel.id,
      ...(channel.subscribers === undefined ? {} : { subscribers: channel.subscribers }),
    };
  };

  /** The channels for a search, or the one a pasted address names; none when YouTube does not answer. */
  const channelRows = async (
    q: string,
    pasted: boolean,
    gone: AbortSignal,
    failed: Failed,
  ): Promise<FoundShow[]> => {
    if (!deps.channels) return [];
    const none = noneOf(failed);
    const { channels } = deps;
    const kept = channelsFound.get(plain(q));
    if (kept !== undefined && now() - kept.at < FOUND_KEPT_MS) return kept.found;
    try {
      const asked = channels.search(q, pasted, gone).then((list) => {
        const found = list.slice(0, MOST_CHANNELS).map(channelShow);
        keep(channelsFound, plain(q), { at: now(), found });
        return found;
      });
      return await within(asked, limitMs, gone, none);
    } catch (err) {
      log.error({ reason: err instanceof Error ? err.name : 'unknown' }, 'no channel rows');
      return none();
    }
  };

  const indexCovers = new Map<string, string>();
  const indexFound = new Map<string, { at: number; found: FoundShow[] }>();
  /** `found`, their covers kept anew: a kept search outlives its covers. */
  const covered = (found: FoundShow[]): FoundShow[] => {
    for (const { indexId, art } of found) {
      if (indexId !== undefined && art !== null) keep(indexCovers, indexId, art);
    }
    return found;
  };
  /** The shows PodcastIndex finds; none without its key, or when it does not answer. */
  const indexRows = async (q: string, gone: AbortSignal, failed: Failed): Promise<FoundShow[]> => {
    if (!deps.podcastIndex) return [];
    const none = noneOf(failed);
    const kept = indexFound.get(plain(q));
    if (kept !== undefined && now() - kept.at < FOUND_KEPT_MS) return covered(kept.found);
    try {
      const asked = deps.podcastIndex.searchShows(q).then((shows) => {
        const found = covered(shows.map((show): FoundShow => ({ ...show })));
        keep(indexFound, plain(q), { at: now(), found });
        return found;
      });
      return await within(asked, INDEX_LIMIT_MS, gone, none);
    } catch (err) {
      log.error({ err: err instanceof Error ? err.message : 'unknown' }, 'no PodcastIndex rows');
      return none();
    }
  };

  /** A picture from one of `hosts` alone; null for anything else, or none. */
  const picture = async (
    address: string | null,
    isHost: (host: string) => boolean,
    gone: AbortSignal,
    maxBytes = MAX_ART_BYTES,
  ): Promise<ShowArt | null> => {
    if (address === null || !isHost(new URL(address).hostname)) return null;
    try {
      const response = await fetchArt(address, {
        redirect: 'manual',
        signal: AbortSignal.any([gone, AbortSignal.timeout(ART_LIMIT_MS)]),
      });
      const named = (response.headers.get('content-type') ?? '')
        .split(';')[0]!
        .trim()
        .toLowerCase();
      // Some of the largest podcast hosts name JPEG so.
      const type = named === 'image/jpg' ? 'image/jpeg' : named;
      if (!response.ok || !ART_TYPES.has(type)) {
        await response.body?.cancel();
        return null;
      }
      const bytes = await readCapped(response, maxBytes);
      return bytes === null ? null : { type, bytes };
    } catch (err) {
      log.error({ err: err instanceof Error ? err.message : 'unknown' }, 'no show cover');
      return null;
    }
  };

  const confirmed = ({ itunesId, ...ids }: RequestIds): RequestIds => {
    const listed = itunesId === undefined ? null : itunes.listed(itunesId);
    const vouched =
      listed !== null &&
      ids.feedUrl !== undefined &&
      feedKey(listed.feedUrl) === feedKey(ids.feedUrl);
    return vouched ? { ...ids, itunesId: listed.itunesId } : ids;
  };

  return {
    async search(q, gone, failed) {
      const channels = channelRows(q, false, gone, failed);
      const others = indexRows(q, gone, failed);
      const found = itunes.searchShows(q).then((shows) =>
        shows.map((show): FoundShow => {
          if (show.art !== null) keep(covers, show.itunesId, show.art);
          return { ...show };
        }),
      );
      const none = noneOf(failed);
      const shows = await within(found, limitMs, gone, none).catch((err: unknown) => {
        log.error({ err: err instanceof Error ? err.message : 'unknown' }, 'no show rows');
        return none();
      });
      return among(q, andOthers(shows, await others), await channels);
    },

    async pasted(address, gone, failed) {
      const none = noneOf(failed);
      if (deps.channels && isChannelAddress(address)) {
        return channelRows(address, true, gone, failed);
      }
      if (pastedReading >= MOST_PASTED_READS) {
        log.error({ reason: 'busy' }, 'no row for a pasted feed');
        return none();
      }
      pastedReading += 1;
      const answered = new AbortController();
      const read = readNamedFeed(feed, address, { stop: answered.signal }).then(
        ({ feed: show, url }): FoundShow[] =>
          show.title === null
            ? []
            : [
                {
                  itunesId: null,
                  title: show.title,
                  host: null,
                  feedUrl: url,
                  episodes: show.episodes.length,
                  art: null,
                },
              ],
      );
      try {
        return await within(read, limitMs, gone, none);
      } catch (err) {
        // The address is the client's own: it is never logged.
        const reason =
          err instanceof FeedRefused
            ? err.privateAddress
              ? 'private address'
              : 'refused'
            : 'unread';
        log.error({ reason }, 'no row for a pasted feed');
        return none();
      } finally {
        // Search has answered: a read still running is stopped, and frees its place.
        answered.abort();
        pastedReading -= 1;
      }
    },

    async page(named, gone) {
      if (named.youtubeChannelId !== undefined) {
        const looked = (await deps.channels?.look(named.youtubeChannelId, gone)) ?? null;
        if (looked === null) return null;
        const { channel, uploads } = looked;
        return {
          show: channelShow(channel),
          description: channel.description,
          episodes: inStories(
            uploads.map(({ title, duration }) => ({ title, duration, publishedAt: null })),
          ),
        };
      }
      const { feedUrl, itunesId } = confirmed(named);
      if (feedUrl === undefined) return null;
      const listed = itunesId === undefined ? null : itunes.listed(itunesId);
      if (pastedReading >= MOST_PASTED_READS) {
        log.error({ reason: 'busy' }, 'no page for a feed');
        return listed && { show: listed, description: null, episodes: [] };
      }
      pastedReading += 1;
      try {
        const { feed: read, url } = await readNamedPage(feed, feedUrl, { stop: gone });
        const title = listed?.title ?? read.title;
        if (title === null) return null;
        return {
          show: {
            itunesId: itunesId ?? null,
            title,
            host: listed?.host ?? read.author,
            feedUrl: listed?.feedUrl ?? url,
            episodes: read.count,
            art: listed?.art ?? null,
          },
          description: read.description,
          episodes: inStories(read.episodes),
        };
      } catch (err) {
        // The address is the client's own: it is never logged.
        log.error({ reason: err instanceof Error ? err.name : 'unknown' }, 'no page for a feed');
        return listed && { show: listed, description: null, episodes: [] };
      } finally {
        pastedReading -= 1;
      }
    },

    confirmed,

    async art(itunesId, gone) {
      const address = covers.get(itunesId) ?? deps.keptArt?.(itunesId) ?? null;
      return picture(address, isItunesArtHost, gone);
    },

    async indexArt(indexId, gone) {
      return picture(indexCovers.get(indexId) ?? null, () => true, gone, MAX_INDEX_ART_BYTES);
    },

    youtubeResting: () => (deps.channels?.resting() ?? null) !== null,

    async channelArt(channelId, gone) {
      const address = pictures.get(channelId) ?? deps.channels?.picture(channelId) ?? null;
      return picture(address, isYoutubeArtHost, gone);
    },
  };
}

/** What a request names a found show by. A channel's feed is this server's own, so it goes unnamed. */
const idsOf = (show: FoundShow): RequestIds =>
  show.youtubeChannelId !== undefined
    ? { youtubeChannelId: show.youtubeChannelId }
    : {
        feedUrl: show.feedUrl,
        ...(show.itunesId === null ? {} : { itunesId: show.itunesId }),
      };

/** Where a row's cover is served; null when it has none. */
function artUrlOf(show: FoundShow) {
  if (show.art === null) return null;
  if (show.youtubeChannelId !== undefined) return channelArtUrl(show.youtubeChannelId);
  if (show.indexId !== undefined) return indexArtUrl(show.indexId);
  return show.itunesId === null ? null : itunesArtUrl(show.itunesId);
}

/** Whether the household holds any of the shows found. */
export function holdsAny(db: Db, shows: readonly FoundShow[]): boolean {
  const held = heldShows(db);
  return shows.some((show) => held(idsOf(show)) !== null);
}

/**
 * The rows a person sees for the shows found, in their order; one a request cannot take is left
 * out, and so is a second one of a show the household holds, listed under two feeds.
 */
export function showRows(db: Db, userId: string, shows: readonly FoundShow[]): SearchShow[] {
  if (shows.length === 0) return [];
  const listed = new Set<string>();
  const heldAs = heldShows(db);
  const mine = personalView(db, userId);
  return shows.flatMap((show) => {
    const ids = idsOf(show);
    const ref = RequestRefSchema.safeParse({
      medium: 'podcast',
      target: { title: show.title, creator: show.host, ids },
    });
    if (!ref.success) return [];
    const held = heldAs(ids);
    if (held !== null) {
      const key = `${held.source}/${held.id}`;
      if (listed.has(key)) return [];
      listed.add(key);
    }
    let status: RequestStatus | null = 'inLibrary';
    let progress: number | null = null;
    let item: MediaRef | null = held;
    if (held === null) {
      const standing = requestStanding(db, userId, ref.data, false);
      ({ status, progress, item } =
        standing === null || standing === 'owned' ? NOT_ASKED : standing);
    }
    const creators = show.host === null ? [] : [show.host];
    const card = { title: show.title, creators, art: artUrlOf(show) };
    return [
      {
        ref: ref.data,
        ...askedCard('show', card, { status, progress }),
        host: show.host,
        episodes: show.episodes,
        status,
        item,
        following: item !== null && mine.holds(item),
        ...(show.youtubeChannelId === undefined ? {} : { youtube: true as const }),
        ...(show.subscribers === undefined ? {} : { subscribers: show.subscribers }),
      },
    ];
  });
}
