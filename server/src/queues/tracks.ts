/**
 * How an entry plays with no plan made for it: its tracks as `/api/media` serves them to anyone who
 * may play the item, with no play opened. The index keeps each item's files, so most entries ask no
 * upstream. The rest ask once and keep the answer: a Jellyfin track the index does not hold (Instant
 * Mix can name one), or whose container may hold a codec the clients do not play (an m4a may be
 * ALAC), is read from Jellyfin. An Audiobookshelf item with a file the clients do not play is a
 * transcode, which lives in an opened play, so it has no tracks here.
 */
import { type MediaRef, mediaRefKey, type PlaybackTrack } from '@auralis/schema';
import { SUPPORTED_MIME_TYPES } from '../adapters/audiobookshelf/schemas.js';
import { mimeOf } from '../adapters/jellyfin/formats.js';
import type { PlayableItem } from '../adapters/jellyfin/schemas.js';
import { indexedRow, type StoredRow } from '../libraryIndex/store.js';
import { MOST_SONG_SECONDS } from '../catalogues/songs.js';
import { keptTrack } from '../library/keptSongs.js';
import type { Db } from '../store/connection.js';
import { feedEpisode } from '../store/feedEpisodes.js';
import type { QueueEntry } from '../store/listeningSessions.js';
import { streamedTrack } from '../store/streamedTracks.js';
import type { IndexLookup } from '../listening/lookup.js';

/** The URL a Jellyfin track plays from, whichever plan it is in. */
export const jellyfinTrackUrl = (trackId: string) => `/api/media/jellyfin:${trackId}/tracks/0`;

export interface TrackDeps {
  db: Db;
  lookup: IndexLookup;
  /** A Jellyfin track as the person reaches it, asked once and kept; null when it cannot be read. */
  playable(id: string): Promise<PlayableItem | null>;
  /** How a streamed song's file is typed; null while it cannot play. */
  streamed(id: string): string | null;
}

/** An entry's tracks, and the span of the item it plays, in seconds from the item's start. */
export interface EntryTracks {
  tracks: PlaybackTrack[] | null;
  start: number;
  /** Where it ends, when that is not where its last track does. */
  end?: number;
  /** The whole item's length, when known. */
  length: number | null;
}

const plays = (mime: string | null): mime is string =>
  (SUPPORTED_MIME_TYPES as readonly string[]).includes(mime ?? '');

/** How far a chapter's edge may miss the edge of the file it falls on, in seconds, by rounding. */
const ROUNDING_S = 0.05;

const TICKS_PER_SECOND = 10_000_000;

const one = (url: string, mime: string, duration: number): EntryTracks => ({
  tracks: [{ url, mime, duration, offset: 0 }],
  start: 0,
  length: duration,
});

const unsaid = (length: number | null): EntryTracks => ({ tracks: null, start: 0, length });

/** The tracks `entry` plays. The lookup must hold the chapters of a book (`IndexLookup.load`). */
export async function tracksOf(entry: QueueEntry, deps: TrackDeps): Promise<EntryTracks> {
  const { ref } = entry;
  if (ref.source === 'jellyfin') return jellyfinTracks(ref, deps);
  if (ref.source === 'ytmusic') {
    const kept = keptTrack(deps.db, ref.id);
    if (kept !== null) return jellyfinTracks(kept, deps);
    const song = streamedTrack(deps.db, ref.id);
    const mime = song === undefined ? null : deps.streamed(ref.id);
    if (song === undefined || mime === null || song.duration > MOST_SONG_SECONDS) {
      return unsaid(song?.duration ?? null);
    }
    return one(`/api/media/${mediaRefKey(ref)}/tracks/0`, mime, song.duration);
  }
  const fromFeed = feedEpisode(deps.db, ref);
  if (fromFeed !== undefined) {
    return one(`/api/media/${mediaRefKey(ref)}/tracks/0`, fromFeed.mime, fromFeed.duration);
  }
  const row = indexedRow(deps.db, ref.source, ref.id);
  return row === undefined ? unsaid(null) : absTracks(row, entry, deps.lookup);
}

async function jellyfinTracks(ref: MediaRef, deps: TrackDeps): Promise<EntryTracks> {
  const url = jellyfinTrackUrl(ref.id);
  const row = indexedRow(deps.db, ref.source, ref.id);
  const file = row?.files[0];
  if (file !== undefined && plays(file.mime) && file.duration !== null) {
    return one(url, file.mime, file.duration);
  }
  const item = await deps.playable(ref.id);
  const mime = item?.Type === 'Audio' ? mimeOf(item) : null;
  const ticks = item?.RunTimeTicks ?? null;
  if (mime === null || ticks === null) return unsaid(row?.duration ?? null);
  return one(url, mime, ticks / TICKS_PER_SECOND);
}

/** An episode's one file, a book's files, or those a book's chapter plays from. */
function absTracks(row: StoredRow, entry: QueueEntry, lookup: IndexLookup): EntryTracks {
  const chapter =
    entry.chapter === undefined ? undefined : lookup.chapters(entry.ref)?.[entry.chapter];
  const span = chapter === undefined ? { start: 0 } : { start: chapter.start, end: chapter.end };
  const tracks: PlaybackTrack[] = [];
  let offset = 0;
  for (const [n, { mime, duration }] of row.files.entries()) {
    if (!plays(mime) || duration === null) return { ...unsaid(row.duration), ...span };
    tracks.push({
      url: `/api/media/${mediaRefKey(entry.ref)}/tracks/${n}`,
      mime,
      duration,
      offset,
    });
    offset += duration;
  }
  // A chapter the lookup does not hold cannot be placed in the book.
  if (entry.chapter !== undefined && chapter === undefined) return unsaid(row.duration);
  const own =
    chapter === undefined
      ? tracks
      : tracks.filter(
          (t) =>
            t.offset < chapter.end - ROUNDING_S &&
            t.offset + t.duration > chapter.start + ROUNDING_S,
        );
  return { tracks: own.length === 0 ? null : own, ...span, length: offset };
}
