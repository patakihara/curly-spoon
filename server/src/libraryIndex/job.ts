/**
 * The index job: mirrors the Audiobookshelf and Jellyfin libraries into the index tables.
 *
 * Each library is paged, oldest added first: every Audiobookshelf library, and every Jellyfin
 * music library by its id. A listed item's change marker (ABS `updatedAt`,
 * Jellyfin `Etag`) is compared with the one stored when its full answer was last read; only a
 * new or changed item, or one not read for `refreshAfterMs`, is read again. The daily re-read is
 * needed: ABS edits an episode without moving its show's `updatedAt` (recorded), so the marker
 * alone would miss it. Rows are written only where their content changed.
 *
 * A show read again has its feed read with it, for its episode order and its episodes' dates; a
 * feed that can't be read leaves the show with the ordering the index already holds. A show none
 * of whose feed reads has succeeded is stored as `unknown`, played newest first, and read again on
 * the next run until its feed answers. A followed YouTube channel's show also holds the videos
 * Audiobookshelf has no episode of yet (`libraryIndex/awaited.ts`).
 *
 * Top-level items a pass did not see are removed only after a complete pass, from the first page
 * to the last, and only once the upstream confirms each is gone; a window of pages (`pages`) never
 * removes anything.
 */
import type { AbsClient } from '../adapters/audiobookshelf/client.js';
import type { ItemSummary } from '../adapters/audiobookshelf/schemas.js';
import type { Feed } from '../adapters/feed/client.js';
import type { JellyfinClient } from '../adapters/jellyfin/client.js';
import type { Db } from '../store/connection.js';
import { applyAbsTree, type FedEpisode } from './awaited.js';
import { fedEpisodes } from './fed.js';
import {
  absTree,
  albumRow,
  type IndexSource,
  orderingFromFeed,
  type ShowOrdering,
  albumTree,
} from './rows.js';
import {
  applyRow,
  countIndexed,
  indexedRow,
  applyTree,
  emptyCounts,
  type IndexCounts,
  itemsOutside,
  readSync,
  recordRun,
  removeItem,
  storedOrdering,
  unseenItems,
  writeSync,
} from './store.js';

export const DEFAULT_PAGE_SIZE = 50;
export const DEFAULT_REFRESH_AFTER_MS = 24 * 60 * 60 * 1000;

export interface IndexJobOptions {
  db: Db;
  abs?: Pick<AbsClient, 'getLibraries' | 'getLibraryItems' | 'getItemSummary' | 'findItemSummary'>;
  jellyfin?: Pick<JellyfinClient, 'getLibraries' | 'getAlbums' | 'getAlbumTracks' | 'findAlbum'> &
    Partial<Pick<JellyfinClient, 'musicTotals'>>;
  /** Reads a show's feed from its URL. */
  feeds?: (url: string) => Promise<Feed>;
  now?: () => number;
  /** In [0, 1): spreads each item's next re-read, so the daily re-reads don't all land at once. */
  random?: () => number;
  pageSize?: number;
  /** A window of pages to read, from `first`, instead of every page. */
  pages?: { first: number; count: number };
  /** How long a full answer stays trusted while its change marker stands still. */
  refreshAfterMs?: number;
}

export interface SourceRun {
  complete: boolean;
  /** How the index differs from its upstream's own totals after a complete run; null when it does not. */
  differs: string | null;
  error: string | null;
  counts: IndexCounts;
}

export type IndexRun = Partial<Record<IndexSource, SourceRun>>;

/**
 * An item read now is next due between three quarters of `refreshAfterMs` and all of it, so a
 * library indexed in one run spreads its re-reads over the runs of the following quarter-day.
 */
const JITTER_SHARE = 0.25;

interface Pass {
  db: Db;
  feeds: IndexJobOptions['feeds'];
  size: number;
  first: number;
  count: number;
  now: number;
  refreshAfterMs: number;
  random: () => number;
  counts: IndexCounts;
}

function stale(pass: Pass, source: IndexSource, id: string, version: string | null): boolean {
  const sync = readSync(pass.db, source, id);
  return (
    sync === undefined ||
    sync.upstreamVersion !== version ||
    pass.now - sync.checkedAt >= pass.refreshAfterMs
  );
}

function markRead(pass: Pass, source: IndexSource, id: string, version: string | null): void {
  const jitter = Math.floor(pass.random() * pass.refreshAfterMs * JITTER_SHARE);
  writeSync(pass.db, source, id, version, pass.now - jitter);
}

/**
 * Removes the items a complete pass did not see, each only once its upstream confirms it is gone.
 * Offset paging skips an item whenever one before it is deleted mid-pass; a skipped item still
 * answers, so it stays.
 */
async function removeGone(
  pass: Pass,
  source: IndexSource,
  libraryId: string | null,
  seen: ReadonlySet<string>,
  isGone: (id: string) => Promise<boolean>,
): Promise<void> {
  for (const id of unseenItems(pass.db, source, libraryId, seen)) {
    if (await isGone(id)) removeItem(pass.db, source, id, pass.counts);
  }
}

/** What a show's feed says: how its episodes are ordered, and what they are, where it was read now. */
interface ShowFeed {
  ordering: ShowOrdering | undefined;
  fed?: FedEpisode[];
}

/**
 * A show's ordering from its feed. A feed that fails leaves what the index holds, else `unknown`.
 * A show with no feed to read keeps what the index holds, else none (the default order).
 */
async function showFeed(
  pass: Pick<Pass, 'db' | 'feeds' | 'counts'>,
  item: ItemSummary,
): Promise<ShowFeed> {
  if (item.mediaType !== 'podcast') return { ordering: undefined };
  const stored = storedOrdering(pass.db, item.id);
  const url = item.media.metadata.feedUrl;
  if (pass.feeds === undefined || !url) {
    return { ordering: stored?.order === 'unknown' ? undefined : stored };
  }
  try {
    const feed = await pass.feeds(url);
    return { ordering: orderingFromFeed(item, feed, stored), fed: fedEpisodes(feed) };
  } catch {
    pass.counts.feedsFailed += 1;
    return { ordering: stored ?? { order: 'unknown', publishedAt: new Map() } };
  }
}

/**
 * One Audiobookshelf item into the index now, as a pass would, so a request that placed it turns
 * `inLibrary` on its next turn and not the next run. The answer is what the request names. A show whose
 * feed is not given, or can't be read, keeps the ordering the index holds and is read again on the next run.
 */
export async function indexOneAbsItem(
  db: Db,
  abs: Pick<AbsClient, 'getItemSummary'>,
  itemId: string,
  now: number,
  feeds?: IndexJobOptions['feeds'],
): Promise<ItemSummary> {
  const summary = await abs.getItemSummary(itemId);
  const counts = emptyCounts();
  const { ordering, fed } = await showFeed({ db, feeds, counts }, summary);
  applyAbsTree(db, absTree(summary, ordering), now, counts, fed);
  const unread = summary.mediaType === 'podcast' && (feeds === undefined || counts.feedsFailed > 0);
  writeSync(db, 'abs', itemId, unread ? null : String(summary.updatedAt), now);
  return summary;
}

/**
 * One Jellyfin album and its tracks into the index now, as a pass would, so a kept song's request
 * turns `inLibrary` on its next turn and not the next run. Throws when Jellyfin no longer has it.
 */
export async function indexOneJellyfinAlbum(
  db: Db,
  jellyfin: Pick<JellyfinClient, 'findAlbum' | 'getAlbumTracks'>,
  albumId: string,
  libraryId: string,
  now: number,
): Promise<void> {
  const album = await jellyfin.findAlbum(albumId);
  if (album === undefined) throw new Error('Jellyfin has no such album');
  const row = albumRow(album, libraryId);
  const tracks = await jellyfin.getAlbumTracks(albumId);
  applyTree(db, albumTree(row, tracks), now, emptyCounts());
  writeSync(db, 'jellyfin', albumId, row.upstreamVersion, now);
}

async function indexAbs(pass: Pass, abs: NonNullable<IndexJobOptions['abs']>): Promise<boolean> {
  let complete = true;
  for (const library of await abs.getLibraries()) {
    const seen = new Set<string>();
    let reachedEnd = false;
    for (let page = pass.first; page < pass.first + pass.count; page += 1) {
      const listed = await abs.getLibraryItems(library.id, {
        limit: pass.size,
        page,
        sort: 'addedAt',
      });
      for (const item of listed.results) {
        seen.add(item.id);
        const version = String(item.updatedAt);
        if (!stale(pass, 'abs', item.id, version)) continue;
        const summary = await abs.getItemSummary(item.id);
        pass.counts.fetched += 1;
        const { ordering, fed } = await showFeed(pass, summary);
        const tree = absTree(summary, ordering);
        applyAbsTree(pass.db, tree, pass.now, pass.counts, fed);
        // An unknown order is left unread, so the next run tries the show's feed again.
        if (tree.top.episodeOrder !== 'unknown') markRead(pass, 'abs', item.id, version);
      }
      if (listed.results.length === 0 || (page + 1) * pass.size >= listed.total) {
        reachedEnd = true;
        break;
      }
    }
    if (pass.first === 0 && reachedEnd) {
      await removeGone(pass, 'abs', library.id, seen, async (id) => {
        return (await abs.findItemSummary(id)) === null;
      });
    } else {
      complete = false;
    }
  }
  return complete;
}

/** Pages one music library's albums, each with its tracks; true when the pass reached its end. */
async function indexMusicLibrary(
  pass: Pass,
  jellyfin: NonNullable<IndexJobOptions['jellyfin']>,
  libraryId: string,
): Promise<boolean> {
  const seen = new Set<string>();
  let reachedEnd = false;
  for (let page = pass.first; page < pass.first + pass.count; page += 1) {
    const listed = await jellyfin.getAlbums({
      limit: pass.size,
      startIndex: page * pass.size,
      parentId: libraryId,
    });
    for (const album of listed.Items) {
      seen.add(album.Id);
      const row = albumRow(album, libraryId);
      if (stale(pass, 'jellyfin', album.Id, row.upstreamVersion)) {
        const tracks = await jellyfin.getAlbumTracks(album.Id);
        pass.counts.fetched += 1;
        applyTree(pass.db, albumTree(row, tracks), pass.now, pass.counts);
        markRead(pass, 'jellyfin', album.Id, row.upstreamVersion);
      } else {
        const held = row.creators.length > 0 ? null : indexedRow(pass.db, 'jellyfin', row.id);
        applyRow(
          pass.db,
          { ...row, ...(held && { creators: held.creators }) },
          pass.now,
          pass.counts,
        );
      }
    }
    if (listed.Items.length === 0 || (page + 1) * pass.size >= listed.TotalRecordCount) {
      reachedEnd = true;
      break;
    }
  }
  const complete = pass.first === 0 && reachedEnd;
  if (complete) {
    await removeGone(pass, 'jellyfin', libraryId, seen, async (id) => {
      return (await jellyfin.findAlbum(id)) === undefined;
    });
  }
  return complete;
}

/**
 * Jellyfin's albums, library by library: each music library is paged by its id, so every album
 * and track keeps the library it sits in, which says who may see it. After a complete pass, an
 * album in no music library Jellyfin still lists (its library is gone, or it was indexed before
 * albums kept their library and no library lists it now) is removed with its tracks: no one could
 * see it. A list with no music library removes nothing: an empty answer is more likely a fault
 * than every music library gone.
 */
async function indexJellyfin(
  pass: Pass,
  jellyfin: NonNullable<IndexJobOptions['jellyfin']>,
): Promise<boolean> {
  let complete = true;
  const music = (await jellyfin.getLibraries()).filter((l) => l.CollectionType === 'music');
  for (const library of music) {
    if (!(await indexMusicLibrary(pass, jellyfin, library.Id))) complete = false;
  }
  if (complete && music.length > 0) {
    const listed = new Set(music.map((library) => library.Id));
    for (const id of itemsOutside(pass.db, 'jellyfin', listed)) {
      removeItem(pass.db, 'jellyfin', id, pass.counts);
    }
  }
  return complete;
}

/** How many albums and songs the index holds against Jellyfin's own totals, when they are not the same. */
async function differsFromJellyfin(
  db: Db,
  jellyfin: NonNullable<IndexJobOptions['jellyfin']>,
): Promise<string | null> {
  if (jellyfin.musicTotals === undefined) return null;
  const there = { album: 0, track: 0 };
  for (const library of await jellyfin.getLibraries()) {
    if (library.CollectionType !== 'music') continue;
    const { albums, songs } = await jellyfin.musicTotals(library.Id);
    there.album += albums;
    there.track += songs;
  }
  const here = (kind: 'album' | 'track') => countIndexed(db, 'jellyfin', kind);
  if (here('album') === there.album && here('track') === there.track) return null;
  return `${here('album')} of ${there.album} albums, ${here('track')} of ${there.track} songs`;
}

/**
 * One run over every configured upstream. A failing upstream is recorded in `index_runs` and
 * leaves the other to run; what it indexed before failing stays.
 */
export async function runIndex(options: IndexJobOptions): Promise<IndexRun> {
  const now = options.now ?? Date.now;
  const result: IndexRun = {};
  const { abs, jellyfin } = options;
  const sources: [IndexSource, ((pass: Pass) => Promise<boolean>) | undefined][] = [
    ['abs', abs && ((pass) => indexAbs(pass, abs))],
    ['jellyfin', jellyfin && ((pass) => indexJellyfin(pass, jellyfin))],
  ];
  for (const [source, index] of sources) {
    if (!index) continue;
    const startedAt = now();
    const pass: Pass = {
      db: options.db,
      feeds: options.feeds,
      size: options.pageSize ?? DEFAULT_PAGE_SIZE,
      first: options.pages?.first ?? 0,
      count: options.pages?.count ?? Number.POSITIVE_INFINITY,
      now: startedAt,
      refreshAfterMs: options.refreshAfterMs ?? DEFAULT_REFRESH_AFTER_MS,
      random: options.random ?? Math.random,
      counts: emptyCounts(),
    };
    let complete = false;
    let error: string | null = null;
    let differs: string | null = null;
    try {
      complete = await index(pass);
      if (complete && source === 'jellyfin' && jellyfin) {
        // The pass itself is done, so totals that cannot be read leave it unchecked, not failed.
        differs = await differsFromJellyfin(options.db, jellyfin).catch(() => null);
      }
    } catch (cause) {
      error = cause instanceof Error ? cause.message : String(cause);
    }
    const { counts } = pass;
    recordRun(options.db, {
      source,
      startedAt,
      finishedAt: now(),
      complete,
      error,
      differs,
      counts,
    });
    result[source] = { complete, error, differs, counts };
  }
  return result;
}
