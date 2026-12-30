/**
 * What Search lists of podcasts: the podcasts iTunes' search finds, or the one podcast a pasted feed
 * address names, and for each the row a person sees. A search waits for iTunes only up to the limit,
 * and anything going wrong is no rows, never a failed search.
 *
 * With a PodcastIndex key, the podcasts it finds that iTunes did not list follow those. It gets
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
 * A row names the household's podcast when the index holds one with its feed, iTunes id or channel; it then
 * says whether the person follows it, as their own library counts it. A cover comes from the
 * address iTunes or PodcastIndex gave in a search, iTunes' only from Apple's image hosts, never from a
 * client.
 */
import {
  type MediaRef,
  type RequestIds,
  RequestRef as RequestRefSchema,
  type RequestStatus,
  type SearchPodcast,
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
import { feedKey, heldPodcasts } from '../library/heldPodcasts.js';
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
 * A podcast found for a search: from iTunes, from PodcastIndex, from YouTube, whose channel has no feed until it is asked
 * for, or from a pasted feed, which has no iTunes id or art.
 */
export interface FoundPodcast {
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

/** A podcast from outside the library as its page shows it. */
export interface PodcastPage {
  podcast: FoundPodcast;
  description: string | null;
  episodes: FeedPageEpisode[];
}

/** A page's episodes, which have no ids, with the parts of each story together, as in a podcast kept here. */
function inStories(episodes: readonly FeedPageEpisode[]): FeedPageEpisode[] {
  const known = episodes.map((episode, at) => ({ ...episode, id: String(at) }));
  return together(known, storiesOf(known), ({ id }) => id).map(
    ({ id: _id, ...episode }) => episode,
  );
}

export interface PodcastArt {
  type: string;
  bytes: Uint8Array;
}

export interface PodcastCatalogue {
  /** The podcasts found for these words; none past the limit, on any failure, or once `gone` aborts. */
  search(q: string, gone: AbortSignal, failed: Failed): Promise<FoundPodcast[]>;
  /** The podcast a pasted feed address names, once the guard has read its feed; else none. */
  pasted(address: string, gone: AbortSignal, failed: Failed): Promise<FoundPodcast[]>;
  /**
   * A podcast to look at before following it: a channel, or the podcast a feed address names, its iTunes id
   * vouched for as in a request. Null when there is none; throws while YouTube is resting.
   */
  page(ids: RequestIds, gone: AbortSignal): Promise<PodcastPage | null>;
  /** A found podcast's cover, by its iTunes id; null when there is none to give. */
  art(itunesId: string, gone: AbortSignal): Promise<PodcastArt | null>;
  /** The cover of a podcast PodcastIndex found, by its id there; null when there is none to give. */
  indexArt(indexId: string, gone: AbortSignal): Promise<PodcastArt | null>;
  /** A YouTube channel's picture; null when there is none to give. */
  channelArt(channelId: string, gone: AbortSignal): Promise<PodcastArt | null>;
  /** Whether YouTube turned the server away lately, so that it is asked for no channels. */
  youtubeResting(): boolean;
  /**
   * A request's ids as the server can vouch for them: the iTunes id only when Auralis's own iTunes
   * answer listed it with this feed, so a client cannot pin one podcast's id on another's feed.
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

export interface PodcastCatalogueDeps {
  itunes: Pick<ItunesClient, 'searchPodcasts' | 'listed'>;
  /** PodcastIndex, where its key is. */
  podcastIndex?: Pick<PodcastIndexClient, 'searchPodcasts'> | null;
  /** Reads a feed address a client named: `feedFetch` where it runs. */
  feed: FeedFetch;
  /** Asks an address iTunes or PodcastIndex wrote: `publicFetch` where it runs. */
  fetchArt: FetchLike;
  /** Where the cover of a podcast Browse holds is, by its iTunes id: no search has to have found it. */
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

/** Channels listed for one search: enough for the one meant, and few beside the podcasts. */
const MOST_CHANNELS = 6;
const FOUND_KEPT_MS = 3_600_000;
/** Podcasts only PodcastIndex lists, for one search. */
const MOST_INDEPENDENT = 10;

const plain = (text: string) => text.normalize('NFKD').replace(/\p{M}/gu, '').trim().toLowerCase();

/**
 * Podcasts and channels as one list: those named exactly as searched first, then turn by turn, a
 * podcast before a channel, each in its own catalogue's order.
 */
export function among(
  q: string,
  podcasts: FoundPodcast[],
  channels: FoundPodcast[],
): FoundPodcast[] {
  const turns = Array.from({ length: Math.max(podcasts.length, channels.length) }, (_, n) => [
    ...podcasts.slice(n, n + 1),
    ...channels.slice(n, n + 1),
  ]).flat();
  const named = (podcast: FoundPodcast) => plain(podcast.title) === plain(q);
  return [...turns.filter(named), ...turns.filter((podcast) => !named(podcast))];
}

/**
 * `podcasts`, and after them those `others` that are none of them, by feed or iTunes id. One that Apple
 * does not know, named exactly as a podcast it does, is left out: those are mostly imitations.
 */
function andOthers(podcasts: FoundPodcast[], others: FoundPodcast[]): FoundPodcast[] {
  const feeds = new Set(podcasts.map((podcast) => feedKey(podcast.feedUrl)));
  const ids = new Set(podcasts.map((podcast) => podcast.itunesId));
  const names = new Set(podcasts.map((podcast) => plain(podcast.title)));
  const news = others.filter(({ title, feedUrl, itunesId }) => {
    const isKnown = itunesId === null ? names.has(plain(title)) : ids.has(itunesId);
    const isNew = !isKnown && !feeds.has(feedKey(feedUrl));
    feeds.add(feedKey(feedUrl));
    ids.add(itunesId);
    return isNew;
  });
  return [...podcasts, ...news.slice(0, MOST_INDEPENDENT)];
}

/** Keeps `value`, letting the oldest go past the most kept. */
function keep<T>(kept: Map<string, T>, key: string, value: T): void {
  kept.delete(key);
  kept.set(key, value);
  const oldest = kept.keys().next().value;
  if (kept.size > MOST_KEPT && oldest !== undefined) kept.delete(oldest);
}

export function podcastCatalogue(deps: PodcastCatalogueDeps): PodcastCatalogue {
  const { itunes, feed, fetchArt, log } = deps;
  const limitMs = deps.limitMs ?? SEARCH_LIMIT_MS;
  const covers = new Map<string, string>();
  const now = deps.now ?? Date.now;
  let pastedReading = 0;

  const channelsFound = new Map<string, { at: number; found: FoundPodcast[] }>();
  const pictures = new Map<string, string>();

  const channelPodcast = (channel: YtChannel): FoundPodcast => {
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
  ): Promise<FoundPodcast[]> => {
    if (!deps.channels) return [];
    const none = noneOf(failed);
    const { channels } = deps;
    const kept = channelsFound.get(plain(q));
    if (kept !== undefined && now() - kept.at < FOUND_KEPT_MS) return kept.found;
    try {
      const asked = channels.search(q, pasted, gone).then((list) => {
        const found = list.slice(0, MOST_CHANNELS).map(channelPodcast);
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
  const indexFound = new Map<string, { at: number; found: FoundPodcast[] }>();
  /** `found`, their covers kept anew: a kept search outlives its covers. */
  const covered = (found: FoundPodcast[]): FoundPodcast[] => {
    for (const { indexId, art } of found) {
      if (indexId !== undefined && art !== null) keep(indexCovers, indexId, art);
    }
    return found;
  };
  /** The podcasts PodcastIndex finds; none without its key, or when it does not answer. */
  const indexRows = async (
    q: string,
    gone: AbortSignal,
    failed: Failed,
  ): Promise<FoundPodcast[]> => {
    if (!deps.podcastIndex) return [];
    const none = noneOf(failed);
    const kept = indexFound.get(plain(q));
    if (kept !== undefined && now() - kept.at < FOUND_KEPT_MS) return covered(kept.found);
    try {
      const asked = deps.podcastIndex.searchPodcasts(q).then((podcasts) => {
        const found = covered(podcasts.map((podcast): FoundPodcast => ({ ...podcast })));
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
  ): Promise<PodcastArt | null> => {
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
      log.error({ err: err instanceof Error ? err.message : 'unknown' }, 'no podcast cover');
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
      const found = itunes.searchPodcasts(q).then((podcasts) =>
        podcasts.map((podcast): FoundPodcast => {
          if (podcast.art !== null) keep(covers, podcast.itunesId, podcast.art);
          return { ...podcast };
        }),
      );
      const none = noneOf(failed);
      const podcasts = await within(found, limitMs, gone, none).catch((err: unknown) => {
        log.error({ err: err instanceof Error ? err.message : 'unknown' }, 'no podcast rows');
        return none();
      });
      return among(q, andOthers(podcasts, await others), await channels);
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
        ({ feed: podcast, url }): FoundPodcast[] =>
          podcast.title === null
            ? []
            : [
                {
                  itunesId: null,
                  title: podcast.title,
                  host: null,
                  feedUrl: url,
                  episodes: podcast.episodes.length,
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
          podcast: channelPodcast(channel),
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
        return listed && { podcast: listed, description: null, episodes: [] };
      }
      pastedReading += 1;
      try {
        const { feed: read, url } = await readNamedPage(feed, feedUrl, { stop: gone });
        const title = listed?.title ?? read.title;
        if (title === null) return null;
        return {
          podcast: {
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
        return listed && { podcast: listed, description: null, episodes: [] };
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

/** What a request names a found podcast by. A channel's feed is this server's own, so it goes unnamed. */
const idsOf = (podcast: FoundPodcast): RequestIds =>
  podcast.youtubeChannelId !== undefined
    ? { youtubeChannelId: podcast.youtubeChannelId }
    : {
        feedUrl: podcast.feedUrl,
        ...(podcast.itunesId === null ? {} : { itunesId: podcast.itunesId }),
      };

/** Where a row's cover is served; null when it has none. */
function artUrlOf(podcast: FoundPodcast) {
  if (podcast.art === null) return null;
  if (podcast.youtubeChannelId !== undefined) return channelArtUrl(podcast.youtubeChannelId);
  if (podcast.indexId !== undefined) return indexArtUrl(podcast.indexId);
  return podcast.itunesId === null ? null : itunesArtUrl(podcast.itunesId);
}

/** Whether the household holds any of the podcasts found. */
export function holdsAny(db: Db, podcasts: readonly FoundPodcast[]): boolean {
  const held = heldPodcasts(db);
  return podcasts.some((podcast) => held(idsOf(podcast)) !== null);
}

/**
 * The rows a person sees for the podcasts found, in their order; one a request cannot take is left
 * out, and so is a second one of a podcast the household holds, listed under two feeds.
 */
export function podcastRows(
  db: Db,
  userId: string,
  podcasts: readonly FoundPodcast[],
): SearchPodcast[] {
  if (podcasts.length === 0) return [];
  const listed = new Set<string>();
  const heldAs = heldPodcasts(db);
  const mine = personalView(db, userId);
  return podcasts.flatMap((podcast) => {
    const ids = idsOf(podcast);
    const ref = RequestRefSchema.safeParse({
      medium: 'podcast',
      target: { title: podcast.title, creator: podcast.host, ids },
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
    const creators = podcast.host === null ? [] : [podcast.host];
    const card = { title: podcast.title, creators, art: artUrlOf(podcast) };
    return [
      {
        ref: ref.data,
        ...askedCard('podcast', card, { status, progress }),
        host: podcast.host,
        episodes: podcast.episodes,
        status,
        item,
        following: item !== null && mine.holds(item),
        ...(podcast.youtubeChannelId === undefined ? {} : { youtube: true as const }),
        ...(podcast.subscribers === undefined ? {} : { subscribers: podcast.subscribers }),
      },
    ];
  });
}
