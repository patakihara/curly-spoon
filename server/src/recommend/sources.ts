/**
 * Who says what a listener of one thing also likes: YouTube Music's radio for a song, Audible's
 * similar books, and Apple Podcasts' "You Might Also Like". Browse's job asks them; a radio of an episode asks
 * the last as well, for podcasts the pool has no late answer for (`recommend/podcastRadio/`).
 *
 * A seed is looked up by its id at the service before its title: a book without an Audible id is
 * searched for by title and author once, and what was found is kept.
 */
import { type MediaRef, mediaRefKey } from '@auralis/schema';
import type { ApplePodcastsClient } from '../adapters/applepodcasts/client.js';
import type { AudibleClient } from '../adapters/audible/client.js';
import type { ItunesClient } from '../adapters/itunes/client.js';
import type { MusicBrainzClient } from '../adapters/musicbrainz/client.js';
import type { ReleaseGroupHit as ReleaseGroup } from '../adapters/musicbrainz/schemas.js';
import { indexedRow } from '../libraryIndex/store.js';
import type { Music } from '../streaming/index.js';
import { isOwned, ownedBook } from '../catalogues/books.js';
import { feedKey } from '../library/heldPodcasts.js';
import { type BrowseMedium, type Candidate, foundAsin, keepAsin } from '../store/browse.js';
import type { Db } from '../store/connection.js';
import { searchFold } from '../text/fold.js';
import { channelOfFeed } from '../libraryIndex/channelFeed.js';

export interface BrowseSource {
  /** How long to leave the service alone after each ask. */
  gapMs: number;
  /** Whether it can be asked now. */
  ready?: () => boolean;
  /** What listeners of this item also like, best first; none when the service does not know it. */
  similar(seed: MediaRef): Promise<Candidate[]>;
}

export type BrowseSources = Partial<Record<BrowseMedium, BrowseSource>>;

/**
 * An artist's own studio albums, the newest first: credited to them alone, and none of them live, a
 * compilation or a soundtrack. Two artists may share a name, and then the one with more albums is meant.
 */
export async function albumsBy(
  musicBrainz: Pick<MusicBrainzClient, 'albumsBy'>,
  artist: string,
): Promise<Candidate[]> {
  const { releaseGroups } = await musicBrainz.albumsBy(artist);
  const byArtist = new Map<string, ReleaseGroup[]>();
  for (const album of releaseGroups) {
    const [credit, ...others] = album.artistCredit;
    if (credit === undefined || others.length > 0 || album.secondaryTypes.length > 0) continue;
    if (searchFold(credit.name) !== searchFold(artist) || album.firstReleaseDate === null) continue;
    byArtist.set(credit.artistId, [...(byArtist.get(credit.artistId) ?? []), album]);
  }
  const [albums = []] = [...byArtist.values()].sort((a, b) => b.length - a.length);
  return albums
    .sort((a, b) => b.firstReleaseDate!.localeCompare(a.firstReleaseDate!))
    .map((album) => ({ source: 'musicbrainz', id: album.id, item: album }));
}

export function musicSource(radio: Music['radio']): BrowseSource {
  return {
    gapMs: 2_000,
    ready: () => radio.available(),
    async similar(seed) {
      const id = seed.source === 'ytmusic' ? seed.id : await radio.seedFor(seed.id);
      if (id === null) return [];
      return (await radio.radio(id)).flatMap((ref) =>
        ref.source === 'ytmusic' ? [{ source: 'ytmusic', id: ref.id, item: null }] : [],
      );
    },
  };
}

export function bookSource(deps: {
  db: Db;
  audible: Pick<AudibleClient, 'search' | 'similar'>;
  now: () => number;
}): BrowseSource {
  const { db, audible, now } = deps;

  const asinOf = async (seed: MediaRef): Promise<string | null> => {
    const row = indexedRow(db, seed.source, seed.id);
    if (row === undefined) return null;
    const known = row.ids['asin'] ?? foundAsin(db, mediaRefKey(seed));
    if (known !== undefined) return known;
    const book = ownedBook(row);
    const author = row.creators.find(({ role }) => role === 'author')?.name ?? '';
    const products = await audible.search(`${row.title} ${author}`.trim());
    const asin = products.find((product) => isOwned(product, [book]))?.asin ?? null;
    keepAsin(db, mediaRefKey(seed), asin, now());
    return asin;
  };

  return {
    gapMs: 1_000,
    async similar(seed) {
      const asin = await asinOf(seed);
      if (asin === null) return [];
      return (await audible.similar(asin)).map((product) => ({
        source: 'audible',
        id: product.asin,
        item: product,
      }));
    },
  };
}

export interface PodcastSource extends BrowseSource {
  /** An indexed podcast's id in iTunes; null for one that has none, such as a YouTube channel. */
  itunesIdOf(podcast: MediaRef): Promise<string | null>;
  /** What listeners of the podcast of this iTunes id also like, best first. */
  alsoLike(itunesId: string): Promise<Candidate[]>;
}

export function podcastSource(deps: {
  db: Db;
  apple: Pick<ApplePodcastsClient, 'alsoLike'>;
  itunes: Pick<ItunesClient, 'searchPodcasts' | 'lookup'>;
}): PodcastSource {
  const { db, apple, itunes } = deps;

  const itunesIdOf = async (seed: MediaRef): Promise<string | null> => {
    const row = indexedRow(db, seed.source, seed.id);
    if (row === undefined) return null;
    const known = row.ids['itunes_id'];
    if (known !== undefined) return known;
    // A YouTube channel is not in iTunes.
    if (channelOfFeed(row.ids['feed_url'] ?? '') !== null) return null;
    const feed = feedKey(row.ids['feed_url'] ?? '');
    if (feed === null) return null;
    const podcasts = await itunes.searchPodcasts(row.title);
    return podcasts.find(({ feedUrl }) => feedKey(feedUrl) === feed)?.itunesId ?? null;
  };

  const alsoLike = async (itunesId: string): Promise<Candidate[]> =>
    (await itunes.lookup(await apple.alsoLike(itunesId))).map((podcast) => ({
      source: 'applepodcasts',
      id: podcast.itunesId,
      item: podcast,
    }));

  return {
    gapMs: 3_000,
    itunesIdOf,
    alsoLike,
    async similar(seed) {
      const id = await itunesIdOf(seed);
      return id === null ? [] : alsoLike(id);
    },
  };
}
