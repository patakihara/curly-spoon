/**
 * What a queue row shows of an entry: what it is, its title, its artist, author or podcast (`sub`), its
 * length in seconds, its picture and its album or podcast, from the library index. A book's chapter entry shows the chapter, under the
 * book's title, from the chapters the lookup read. An item the index does not hold is read from
 * its upstream as the person, each once: a Jellyfin track (Instant Mix can name one) from
 * Jellyfin; an Audiobookshelf episode from its podcast, found through the person's own progress on
 * it (`GET /api/me`); any other Audiobookshelf id as a book, from its expanded answer. A read that
 * fails is logged and leaves the entry unlabelled. A streamed song is read from its own table, with
 * no upstream call; a kept one is its Jellyfin track's row.
 */
import { mediaRefKey, type MediaRef, type QueuedItem, type QueueViewItem } from '@auralis/schema';
import type { ItemSummary } from '../adapters/audiobookshelf/schemas.js';
import {
  type Card,
  feedCard,
  heldIn,
  holderOf,
  line,
  rowCard,
  streamedCard,
} from '../library/cards.js';
import { indexedRow, type StoredRow } from '../libraryIndex/store.js';
import { keptTrack } from '../library/keptSongs.js';
import type { Db } from '../store/connection.js';
import type { QueueEntry } from '../store/listeningSessions.js';
import { feedEpisode, isFeedEpisode } from '../store/feedEpisodes.js';
import { streamedTrack } from '../store/streamedTracks.js';
import type { BookChapter } from '../chapters/choose.js';
import { shownChapters } from '../chapters/kept.js';
import type { IndexLookup } from '../listening/lookup.js';

/** What a queue's row shows of its entry. */
export type EntryLabel = Omit<QueueViewItem, keyof QueuedItem>;

/** What reads a Jellyfin item the index does not hold, as the person. */
interface JellyfinItems {
  getPlayable(itemId: string): Promise<{
    Name?: string | null;
    Artists?: string[] | null;
    AlbumArtist?: string | null;
    RunTimeTicks?: number | null;
  }>;
}

/** What reads an Audiobookshelf book or episode the index does not hold, as the person. */
interface AbsItems {
  getBookDetail(itemId: string): Promise<{
    title: string;
    authors: string[];
    duration: number;
    chapters: BookChapter[];
  }>;
  getItemSummary(itemId: string): Promise<ItemSummary>;
}

/** A label read from an upstream: one for the item, or one per chapter entry of a book. */
type ReadLabel = (entry: QueueEntry) => EntryLabel;

const UNLABELLED: EntryLabel = {
  kind: null,
  title: '',
  sub: null,
  duration: null,
  art: null,
  parent: null,
};
const TICKS_PER_SECOND = 10_000_000;

/** What a row shows of an item but for its words: what it is, its picture and what it is part of. */
const looksOf = ({
  kind,
  art,
  parent,
  youtube,
}: Card): Omit<EntryLabel, 'title' | 'sub' | 'duration'> => ({
  kind,
  art,
  parent,
  ...(youtube === undefined ? {} : { youtube }),
});

/** An indexed item's label, `of` being the album or the podcast it is in. */
function fromIndex(
  row: StoredRow,
  of: StoredRow | null,
  entry: QueueEntry,
  lookup: IndexLookup,
): EntryLabel {
  const card = rowCard(row, of);
  const { title } = card;
  const looks = looksOf(card);
  const sub = row.kind === 'episode' ? (of?.title ?? null) : line(card.creators);
  if (row.kind !== 'book' || entry.chapter === undefined) {
    return { ...looks, title, sub, duration: row.duration };
  }
  const chapter = lookup.chapters(entry.ref)?.[entry.chapter];
  return chapter === undefined
    ? { ...looks, title, sub, duration: null }
    : { ...looks, title: chapter.title, sub: title, duration: chapter.end - chapter.start };
}

async function fromJellyfin(jellyfin: JellyfinItems, id: string): Promise<ReadLabel> {
  const item = await jellyfin.getPlayable(id);
  const ticks = item.RunTimeTicks;
  const label: EntryLabel = {
    ...UNLABELLED,
    kind: 'track',
    title: item.Name ?? '',
    sub: line(item.Artists) ?? item.AlbumArtist ?? null,
    duration: ticks === null || ticks === undefined ? null : ticks / TICKS_PER_SECOND,
  };
  return () => label;
}

/**
 * An Audiobookshelf id the index does not hold: an episode of the podcast the person's progress
 * names it under, else a book.
 */
async function fromAbs(
  db: Db,
  abs: AbsItems,
  id: string,
  podcastOf: (id: string) => Promise<string | null>,
): Promise<ReadLabel> {
  const podcastId = await podcastOf(id);
  if (podcastId !== null) {
    const podcast = await abs.getItemSummary(podcastId);
    const episode =
      podcast.mediaType === 'podcast' ? podcast.media.episodes.find((e) => e.id === id) : undefined;
    if (episode === undefined) throw new Error('the podcast no longer lists the episode');
    const { title } = podcast.media.metadata;
    const label: EntryLabel = {
      kind: 'episode',
      title: episode.title,
      sub: title,
      duration: episode.audioFile?.duration ?? null,
      art: null,
      parent: null,
      ...heldIn(db, { source: 'abs', id: podcastId }),
    };
    return () => label;
  }
  const book = await abs.getBookDetail(id);
  const chapters = shownChapters(db, id, book);
  const looks = { kind: 'book', art: null, parent: null } as const;
  return (entry) => {
    const chapter = entry.chapter === undefined ? undefined : chapters[entry.chapter];
    return chapter === undefined
      ? { ...looks, title: book.title, sub: line(book.authors), duration: book.duration }
      : {
          ...looks,
          title: chapter.title,
          sub: book.title,
          duration: chapter.end - chapter.start,
        };
  };
}

/**
 * Labels `entries`, reading from its upstream only each item the index does not hold, once.
 * The lookup must hold the chapters of the books among them (`IndexLookup.load`).
 */
export async function labelled(
  deps: {
    db: Db;
    lookup: IndexLookup;
    jellyfin: JellyfinItems | null;
    abs: AbsItems | null;
    /** The podcast an episode is of, by the person's progress. */
    podcastOf: (id: string) => Promise<string | null>;
    log: { warn(detail: object, message: string): void };
  },
  entries: readonly QueueEntry[],
): Promise<(entry: QueueEntry) => EntryLabel> {
  const { db, lookup, jellyfin, abs, podcastOf, log } = deps;
  const unindexed = new Map<string, MediaRef>();
  for (const { ref } of entries) {
    if (ref.source === 'ytmusic' || isFeedEpisode(ref)) continue;
    if (indexedRow(db, ref.source, ref.id) === undefined) unindexed.set(mediaRefKey(ref), ref);
  }
  const read = new Map<string, ReadLabel>();
  await Promise.all(
    [...unindexed.values()].map(async (ref) => {
      try {
        if (ref.source === 'jellyfin') {
          if (jellyfin !== null) read.set(mediaRefKey(ref), await fromJellyfin(jellyfin, ref.id));
        } else if (abs !== null) {
          read.set(mediaRefKey(ref), await fromAbs(db, abs, ref.id, podcastOf));
        }
      } catch (err) {
        log.warn(
          { err, ref },
          'a queued item could not be read from its upstream; it is unlabelled',
        );
      }
    }),
  );
  // Many entries are of one album or podcast, which is read once.
  const holders = new Map<string | null, StoredRow | null>();
  const indexed = (row: StoredRow, entry: QueueEntry) => {
    const { parentId } = row;
    if (!holders.has(parentId)) holders.set(parentId, holderOf(db, row));
    return fromIndex(row, holders.get(parentId)!, entry, lookup);
  };
  return (entry) => {
    if (entry.ref.source === 'ytmusic') {
      const kept = keptTrack(db, entry.ref.id);
      const row = kept === null ? undefined : indexedRow(db, kept.source, kept.id);
      if (row !== undefined) return indexed(row, entry);
      const song = streamedTrack(db, entry.ref.id);
      if (song === undefined) return UNLABELLED;
      const { title, artists, duration } = song;
      return { ...looksOf(streamedCard(song)), title, sub: artists.join(', '), duration };
    }
    const fromFeed = feedEpisode(db, entry.ref);
    if (fromFeed !== undefined) {
      const card = feedCard(fromFeed);
      const { title, sub } = card;
      return { ...looksOf(card), title, sub, duration: fromFeed.duration };
    }
    const row = indexedRow(db, entry.ref.source, entry.ref.id);
    if (row !== undefined) return indexed(row, entry);
    return read.get(mediaRefKey(entry.ref))?.(entry) ?? UNLABELLED;
  };
}
