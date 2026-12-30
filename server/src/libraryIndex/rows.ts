/**
 * What the index keeps of each upstream item, and how each upstream's answer maps onto it. One
 * row per book, podcast, episode, album or track, keyed like a `MediaRef`: its source and its id
 * there. `ids` holds the external ids matching needs later (ASIN, feed URL, MusicBrainz ids).
 */
import { basename, extname } from 'node:path';
import type {
  BookSummary,
  ItemSummary,
  PodcastSummary,
} from '../adapters/audiobookshelf/schemas.js';
import type { FeedOrder, Feed, FeedEpisode } from '../adapters/feed/client.js';
import { mimeOfContainer } from '../adapters/jellyfin/formats.js';
import type { IndexItem } from '../adapters/jellyfin/schemas.js';
import { searchTokens } from '../text/fold.js';

export type IndexSource = 'abs' | 'jellyfin';
export type IndexKind = 'book' | 'podcast' | 'episode' | 'album' | 'track';

/**
 * A podcast's episode order as the index holds it: its feed's, or `unknown` while no read of its
 * feed has succeeded. Autoplay plays an unknown podcast newest first, as for episodic.
 */
export type PodcastEpisodeOrder = FeedOrder | 'unknown';

export interface Creator {
  /** The upstream's own id for the person, where it has one. */
  id?: string;
  name: string;
  role: 'author' | 'narrator' | 'host' | 'artist' | 'album-artist';
}

export interface SeriesEntry {
  id: string;
  name: string;
  sequence: string | null;
}

/** One audio file an item plays, as far as the upstream's item answer says. */
export interface IndexFile {
  /** Null where the answer does not say how it is typed. */
  mime: string | null;
  /** Seconds. */
  duration: number | null;
}

export interface IndexRow {
  source: IndexSource;
  id: string;
  kind: IndexKind;
  /** The podcast or album this belongs to, from the same source; null for a top-level item. */
  parentId: string | null;
  /** The upstream library it sits in, where the upstream has libraries the index pages. */
  libraryId: string | null;
  title: string;
  creators: Creator[];
  series: SeriesEntry[];
  genres: string[];
  /** Track or episode number, and disc or season, when the upstream gives them as numbers. */
  position: number | null;
  disc: number | null;
  /** Seconds. */
  duration: number | null;
  year: number | null;
  /** Milliseconds since the epoch; an episode's from its podcast's feed where the feed lists it. */
  publishedAt: number | null;
  /** The upstream's own change marker: ABS `updatedAt`, Jellyfin `Etag`. */
  upstreamVersion: string | null;
  /** External ids by scheme: `asin`, `feed_url`, `musicbrainz_album`, ... */
  ids: Record<string, string>;
  /** A podcast's episode order; null on every other row. */
  episodeOrder: PodcastEpisodeOrder | null;
  /**
   * Whether the upstream has art for the item: a book's or podcast's cover, an album's primary
   * image. False on episodes and tracks, whose art is their podcast's or album's.
   */
  hasArt: boolean;
  /** Whether the upstream holds lyrics for a track: Jellyfin's `HasLyrics`. False on every other row. */
  hasLyrics: boolean;
  /**
   * The files a book, an episode or a track plays, in play order: the tracks `/api/media` serves for
   * it, by their index. Absent on a podcast or an album, and where the answer lists none.
   */
  files?: IndexFile[];
}

/** Apple's default for a feed that names no order, and for a podcast with no feed: newest first. */
export const DEFAULT_EPISODE_ORDER: FeedOrder = 'episodic';

/**
 * How a podcast's episodes are ordered: its order, and each episode's date by Audiobookshelf
 * episode id where its feed lists it. An episode the feed doesn't list keeps Audiobookshelf's
 * date: feeds often carry only the latest episodes.
 */
export interface PodcastOrdering {
  order: PodcastEpisodeOrder;
  publishedAt: ReadonlyMap<string, number>;
  /** The audio address the feed gives each episode Audiobookshelf holds none for. */
  enclosureUrl?: ReadonlyMap<string, string>;
}

/** A title's letters and digits: what is left of it in the name of the file made for it. */
export const nameKey = (title: string): string => searchTokens(title).join('');

const fileName = (path: string | undefined): string | undefined =>
  path === undefined ? undefined : basename(path, extname(path));

/**
 * Matches each of the podcast's episodes to its feed item, by enclosure URL, else by guid. One that
 * Audiobookshelf found as a file has neither until something fills them in: it keeps the address it was
 * `known` by, else it is the one feed item whose title its file is named after, or its own title says. An
 * item that two such episodes could be, or that another episode is already, is neither's.
 */
export function orderingFromFeed(
  item: PodcastSummary,
  feed: Feed,
  known?: Pick<PodcastOrdering, 'publishedAt' | 'enclosureUrl'>,
): PodcastOrdering {
  const byUrl = new Map<string, FeedEpisode>();
  const byGuid = new Map<string, FeedEpisode>();
  const byName = new Map<string, FeedEpisode | null>();
  for (const e of feed.episodes) {
    if (e.enclosureUrl !== null) byUrl.set(e.enclosureUrl, e);
    if (e.guid !== null) byGuid.set(e.guid, e);
    const name = nameKey(e.title);
    if (name !== '') byName.set(name, byName.has(name) ? null : e);
  }
  const publishedAt = new Map<string, number>();
  const enclosureUrl = new Map<string, string>();
  const taken = new Set<FeedEpisode>();
  const claims = new Map<FeedEpisode, string[]>();
  const date = (id: string, found: FeedEpisode) => {
    taken.add(found);
    if (found.publishedAt !== null) publishedAt.set(id, found.publishedAt);
  };
  const named = (name: string | undefined) => byName.get(nameKey(name ?? '')) ?? undefined;
  for (const e of item.media.episodes) {
    const url = e.enclosure?.url;
    if (present(url) || present(e.guid)) {
      const found =
        (url ? byUrl.get(url) : undefined) ?? (present(e.guid) ? byGuid.get(e.guid) : undefined);
      if (found !== undefined) date(e.id, found);
      continue;
    }
    const address = known?.enclosureUrl?.get(e.id);
    if (address !== undefined) {
      enclosureUrl.set(e.id, address);
      const at = known?.publishedAt.get(e.id);
      if (at !== undefined) publishedAt.set(e.id, at);
      const found = byUrl.get(address);
      if (found !== undefined) date(e.id, found);
      continue;
    }
    const found = named(fileName(e.audioFile?.metadata?.path)) ?? named(e.title);
    if (found !== undefined) claims.set(found, [...(claims.get(found) ?? []), e.id]);
  }
  for (const [found, [id, ...others]] of claims) {
    if (id === undefined || others.length > 0 || taken.has(found)) continue;
    date(id, found);
    if (found.enclosureUrl !== null) enclosureUrl.set(id, found.enclosureUrl);
  }
  return { order: feed.order ?? DEFAULT_EPISODE_ORDER, publishedAt, enclosureUrl };
}

/** A top-level item and everything under it, as one upstream answer gives them. */
export interface IndexTree {
  top: IndexRow;
  children: IndexRow[];
}

function present(value: string | null | undefined): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

function whole(value: string | null | undefined): number | null {
  return present(value) && /^\d+$/.test(value.trim()) ? Number(value.trim()) : null;
}

function idsOf(entries: [string, string | null | undefined][]): Record<string, string> {
  const ids: Record<string, string> = {};
  for (const [scheme, value] of entries) if (present(value)) ids[scheme] = value.trim();
  return ids;
}

const base = {
  parentId: null,
  libraryId: null,
  creators: [],
  series: [],
  genres: [],
  position: null,
  disc: null,
  duration: null,
  year: null,
  publishedAt: null,
  upstreamVersion: null,
  ids: {},
  episodeOrder: null,
  hasArt: false,
  hasLyrics: false,
} satisfies Partial<IndexRow>;

const fileOf = (file: {
  mimeType?: string | null | undefined;
  duration?: number | null | undefined;
}): IndexFile => ({ mime: file.mimeType ?? null, duration: file.duration ?? null });

function bookTree(item: BookSummary): IndexTree {
  const meta = item.media.metadata;
  const played = item.media.audioFiles.filter((f) => f.exclude !== true);
  const duration = played.reduce((sum, f) => sum + (f.duration ?? 0), 0);
  return {
    top: {
      ...base,
      source: 'abs',
      id: item.id,
      kind: 'book',
      libraryId: item.libraryId,
      title: meta.title,
      creators: [
        ...meta.authors.map((a): Creator => ({ id: a.id, name: a.name, role: 'author' })),
        ...meta.narrators.map((name): Creator => ({ name, role: 'narrator' })),
      ],
      series: meta.series.map((s) => ({ id: s.id, name: s.name, sequence: s.sequence ?? null })),
      genres: meta.genres,
      duration: played.length > 0 ? duration : null,
      files: played.map(fileOf),
      year: whole(meta.publishedYear),
      upstreamVersion: String(item.updatedAt),
      hasArt: present(item.media.coverPath),
      ids: idsOf([
        ['asin', meta.asin],
        ['isbn', meta.isbn],
      ]),
    },
    children: [],
  };
}

function podcastTree(item: PodcastSummary, ordering: PodcastOrdering | undefined): IndexTree {
  const meta = item.media.metadata;
  const hosts: Creator[] = present(meta.author) ? [{ name: meta.author, role: 'host' }] : [];
  return {
    top: {
      ...base,
      source: 'abs',
      id: item.id,
      kind: 'podcast',
      libraryId: item.libraryId,
      title: meta.title,
      creators: hosts,
      genres: meta.genres,
      upstreamVersion: String(item.updatedAt),
      episodeOrder: ordering?.order ?? DEFAULT_EPISODE_ORDER,
      hasArt: present(item.media.coverPath),
      ids: idsOf([
        ['feed_url', meta.feedUrl],
        ['itunes_id', meta.itunesId],
      ]),
    },
    children: item.media.episodes.map((e) => ({
      ...base,
      source: 'abs',
      id: e.id,
      kind: 'episode',
      parentId: item.id,
      libraryId: item.libraryId,
      title: e.title,
      creators: hosts,
      genres: meta.genres,
      position: whole(e.episode),
      disc: whole(e.season),
      duration: e.audioFile?.duration ?? null,
      files: e.audioFile ? [fileOf(e.audioFile)] : [],
      publishedAt: ordering?.publishedAt.get(e.id) ?? e.publishedAt ?? null,
      upstreamVersion: String(e.updatedAt),
      ids: idsOf([
        ['guid', e.guid],
        ['enclosure_url', e.enclosure?.url || ordering?.enclosureUrl?.get(e.id)],
      ]),
    })),
  };
}

/**
 * A book with no children, or a podcast with its episodes, ordered by `ordering` where given, else
 * by the default order and Audiobookshelf's own dates.
 */
export function absTree(item: ItemSummary, ordering?: PodcastOrdering): IndexTree {
  return item.mediaType === 'book' ? bookTree(item) : podcastTree(item, ordering);
}

/** `MusicBrainzReleaseGroup` becomes `musicbrainz_release_group`, `AudioDbAlbum` `audiodb_album`. */
function providerScheme(key: string): string {
  return key
    .replace(/^MusicBrainz/, 'Musicbrainz')
    .replace(/^AudioDb/, 'Audiodb')
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toLowerCase();
}

const TICKS_PER_SECOND = 10_000_000;

function jellyfinRow(
  item: IndexItem,
  kind: 'album' | 'track',
  parentId: string | null,
  libraryId: string,
): IndexRow {
  const people =
    kind === 'album'
      ? (item.AlbumArtists ?? []).map((a): Creator => ({
          id: a.Id,
          name: a.Name ?? '',
          role: 'album-artist',
        }))
      : (item.ArtistItems ?? []).map((a): Creator => ({
          id: a.Id,
          name: a.Name ?? '',
          role: 'artist',
        }));
  const duration = item.RunTimeTicks == null ? null : item.RunTimeTicks / TICKS_PER_SECOND;
  const premiere = item.PremiereDate ? Date.parse(item.PremiereDate) : NaN;
  return {
    ...base,
    source: 'jellyfin',
    id: item.Id,
    kind,
    parentId,
    libraryId,
    title: item.Name ?? '',
    creators: people,
    genres: item.Genres ?? [],
    position: kind === 'track' ? (item.IndexNumber ?? null) : null,
    disc: kind === 'track' ? (item.ParentIndexNumber ?? null) : null,
    duration,
    ...(kind === 'track' ? { files: [{ mime: mimeOfContainer(item.Container), duration }] } : {}),
    year: item.ProductionYear ?? null,
    publishedAt: Number.isNaN(premiere) ? null : premiere,
    upstreamVersion: item.Etag ?? null,
    hasArt: kind === 'album' && present(item.ImageTags?.Primary),
    hasLyrics: kind === 'track' && item.HasLyrics === true,
    ids: idsOf(Object.entries(item.ProviderIds ?? {}).map(([k, v]) => [providerScheme(k), v])),
  };
}

/** An album, in the music library it was listed from. */
export function albumRow(album: IndexItem, libraryId: string): IndexRow {
  return jellyfinRow(album, 'album', null, libraryId);
}

/**
 * An album with its tracks. One Jellyfin names no artist of takes those named on every track, so that a
 * folder without the tag still says whose it is.
 */
export function albumTree(album: IndexRow, tracks: IndexItem[]): IndexTree {
  const children = trackRows(album.id, album.libraryId ?? '', tracks);
  const [first, ...others] = children.map(({ creators }) => creators);
  if (album.creators.length > 0 || first === undefined) return { top: album, children };
  const shared = first.filter(({ id }) => others.every((on) => on.some((c) => c.id === id)));
  const creators = shared.map((creator): Creator => ({ ...creator, role: 'album-artist' }));
  return { top: { ...album, creators }, children };
}

/** An album's tracks, in its music library. */
export function trackRows(albumId: string, libraryId: string, tracks: IndexItem[]): IndexRow[] {
  return tracks.map((t) => jellyfinRow(t, 'track', albumId, libraryId));
}
