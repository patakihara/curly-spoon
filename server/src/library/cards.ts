/**
 * What a library item is as clients show it: a book's, a show's or an album's card, which is the head of
 * its page too, and a song's name, artist and length.
 */
import type { LibraryEntry, LibraryEntryKind, MediaRef } from '@auralis/schema';
import type { Creator } from '../libraryIndex/rows.js';
import type { Db } from '../store/connection.js';
import { type StoredRow, indexedRow } from '../libraryIndex/store.js';
import type { WholeAlbum } from './discSets.js';
import { artUrl } from './art.js';
import { channelOfFeed } from '../libraryIndex/channelFeed.js';
import { streamedTrack } from '../store/streamedTracks.js';

/** Who a list names under each title: a book's authors, a show's host, an album's artists. */
const SUB_ROLE: Record<LibraryEntryKind, Creator['role']> = {
  book: 'author',
  show: 'host',
  album: 'album-artist',
};

/** A list's entry for an indexed book, show or album: also the head of its page. */
export function entry(
  row: StoredRow,
  kind: LibraryEntryKind,
  progress: number | null,
): LibraryEntry {
  const ref: MediaRef = { source: row.source, id: row.id };
  const names = row.creators.filter((c) => c.role === SUB_ROLE[kind]).map((c) => c.name);
  return {
    ref,
    kind,
    title: row.title,
    sub: names.length > 0 ? names.join(', ') : null,
    art: row.hasArt ? artUrl(ref) : null,
    progress,
    availability: { kind: 'owned' },
    ...(channelOfFeed(row.ids['feed_url'] ?? '') === null ? {} : { youtube: true as const }),
  };
}

/** An album's entry, a set of discs as one. */
export const albumEntry = ({ row, title, cover }: WholeAlbum): LibraryEntry => ({
  ...entry(row, 'album', null),
  title,
  art: cover === null ? null : artUrl({ source: cover.source, id: cover.id }),
});

/** A song's title, first artist and length in seconds, wherever it is from. */
export function songOf(
  db: Db,
  ref: MediaRef,
): { title: string; artist: string; duration: number | null } | null {
  if (ref.source === 'ytmusic') {
    const song = streamedTrack(db, ref.id);
    return song === undefined
      ? null
      : { title: song.title, artist: song.artists[0] ?? '', duration: song.duration };
  }
  const row = indexedRow(db, ref.source, ref.id);
  if (row === undefined || row.kind !== 'track') return null;
  return { title: row.title, artist: row.creators[0]?.name ?? '', duration: row.duration };
}
