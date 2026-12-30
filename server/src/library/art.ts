/**
 * Where this server serves an item's art, `GET /api/media/{ref}/art`, and which items it serves
 * art for: a book, podcast or album the library index holds at the top level (`routes/items.ts`
 * serves their pages), an episode's under its podcast, or one's own where it plays from its podcast's feed, and a streamed song's where its row names any. A
 * kept song's art is its Jellyfin track's: its album's. A Spotify playlist Search names has its
 * cover served by Spotify image id, from `i.scdn.co` only, and a podcast iTunes found its cover by
 * iTunes collection id, from Apple's image hosts only; one PodcastIndex found, by its id there, from the address it gave.
 */
import {
  type ArtSize,
  type ArtUrl,
  type LibraryEntryKind,
  type MediaRef,
  mediaRefKey,
} from '@auralis/schema';
import { indexedRow, topLevelOf } from '../libraryIndex/store.js';
import { keptTrack } from './keptSongs.js';
import type { Db } from '../store/connection.js';
import { feedEpisode } from '../store/feedEpisodes.js';
import { streamedTrack } from '../store/streamedTracks.js';

/** The kinds art is served for, and a page at the top level. */
export const PAGE_KINDS: readonly string[] = [
  'book',
  'podcast',
  'album',
] satisfies LibraryEntryKind[];

/** Pixel widths the art route asks the upstream for, by size. */
export const ART_WIDTH: Record<ArtSize, number> = { small: 192, medium: 512, large: 1024 };

/** The art route's URL for `ref`. */
export const artUrl = (ref: MediaRef): ArtUrl => `/api/media/${mediaRefKey(ref)}/art`;

/**
 * `ref`'s art where the art route serves it: an indexed book, podcast or album its upstream has art
 * for, the album or podcast of a track or an episode, a kept song's album, a streamed song's own, the podcast's picture of an episode that plays from
 * its feed; else null.
 */
export function artOf(db: Db, ref: MediaRef): ArtUrl | null {
  if (ref.source === 'ytmusic') {
    const kept = keptTrack(db, ref.id);
    if (kept !== null) return artOf(db, kept);
    return (streamedTrack(db, ref.id)?.artUrl ?? null) === null ? null : artUrl(ref);
  }
  const fromFeed = feedEpisode(db, ref);
  if (fromFeed !== undefined) return fromFeed.artUrl === null ? null : artUrl(ref);
  const top = topLevelOf(db, ref);
  const row = indexedRow(db, top.source, top.id);
  return row !== undefined && PAGE_KINDS.includes(row.kind) && row.hasArt ? artUrl(top) : null;
}

/** A Spotify cover's image id, from its address on Spotify's image host; else null. */
export function spotifyImageId(cover: string): string | null {
  return /^https:\/\/i\.scdn\.co\/image\/([0-9a-f]{40})$/.exec(cover)?.[1] ?? null;
}

/** Where Search serves a Spotify playlist's cover; null for one not on Spotify's image host. */
export function spotifyArtUrl(cover: string | null): ArtUrl | null {
  const image = cover === null ? null : spotifyImageId(cover);
  return image === null ? null : `/api/search/playlists/${image}/art`;
}

/** Where Search serves the cover of a podcast iTunes found, by its collection id. */
export const itunesArtUrl = (itunesId: string): ArtUrl => `/api/search/podcasts/${itunesId}/art`;

/** Where Search serves the cover of a podcast PodcastIndex found, by its id there. */
export const indexArtUrl = (indexId: string): ArtUrl => `/api/search/index-podcasts/${indexId}/art`;

/** Where Search serves the picture of a YouTube channel, by its id. */
export const channelArtUrl = (channelId: string): ArtUrl => `/api/search/channels/${channelId}/art`;
