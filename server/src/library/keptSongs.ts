/**
 * Which songs from YouTube Music the household now holds as its own files. A kept song is the
 * Jellyfin track its keep named on arrival, for as long as the library index holds that track: a
 * play, a queue row, its art, Search and radio then all go by the track. Once the index no longer
 * holds it, the song streams again. A keep still under way leaves the song streaming, and a person
 * on it sees where it stands.
 *
 * What a keep's request says of its song is here too: which one, what it was matched to and is tagged from,
 * and which albums hold nothing but kept songs.
 */
import type { MediaRef, RequestRef } from '@auralis/schema';
import { z } from 'zod';
import { indexedRow, type StoredRow, albumTracks } from '../libraryIndex/store.js';
import type { Db } from '../store/connection.js';
import type { RequestState } from '../store/requestMachine.js';
import {
  arrivedRequests,
  requestsInLibrary,
  requestsOf,
  type StoredRequest,
} from '../store/requests.js';

/** A song's request as the requests store finds it: by its id alone. */
const songRef = (youtubeMusicId: string): RequestRef => ({
  medium: 'song',
  target: { title: youtubeMusicId, creator: null, ids: { youtubeMusicId } },
});

/** The Jellyfin track this song was kept as, while the index holds it; else null. */
export function keptTrack(db: Db, youtubeMusicId: string): MediaRef | null {
  for (const { result } of arrivedRequests(db, songRef(youtubeMusicId))) {
    if (result?.source === 'jellyfin' && indexedRow(db, 'jellyfin', result.id) !== undefined) {
      return result;
    }
  }
  return null;
}

/** Where the person's keeps under way stand, by the song's id; one that failed is among them. */
export const liveKeeps = (db: Db, userId: string): ReadonlyMap<string, RequestState> =>
  new Map(
    requestsOf(db, userId).flatMap(({ medium, target, state }) => {
      const { youtubeMusicId: id } = target.ids;
      const isLive = medium === 'song' && state.status !== 'inLibrary';
      return isLive && id !== undefined ? [[id, state] as const] : [];
    }),
  );

export interface MatchedArtist {
  name: string;
  id: string;
}

/** A song found on MusicBrainz: what its tags are written from. */
export interface MusicBrainzMatch {
  source: 'MusicBrainz';
  by: 'release' | 'recording';
  title: string;
  /** The track's credit as written, joins and all. */
  artist: string;
  artists: MatchedArtist[];
  album: string;
  albumArtist: string;
  albumArtists: MatchedArtist[];
  trackNumber: number;
  trackTotal: number;
  discNumber: number;
  discTotal: number;
  /** The release's date, and its group's first. */
  date: string | null;
  originalDate: string | null;
  recordingId: string;
  releaseTrackId: string;
  releaseId: string;
  releaseGroupId: string;
  hasFrontCover: boolean;
}

/** A song MusicBrainz does not know, kept on what YouTube Music says. */
export interface YouTubeMusicMatch {
  source: 'YouTube Music';
  title: string;
  artist: string;
  artists: { name: string }[];
  /** The album, or the song's own title for a single. */
  album: string;
}

export type SongMatch = MusicBrainzMatch | YouTubeMusicMatch;

const artist = z.object({ name: z.string(), id: z.string() }).strict();

/** The match a release's details hold, as the search saved it. */
export const SongMatchSchema = z.discriminatedUnion('source', [
  z
    .object({
      source: z.literal('MusicBrainz'),
      by: z.enum(['release', 'recording']),
      title: z.string(),
      artist: z.string(),
      artists: z.array(artist),
      album: z.string(),
      albumArtist: z.string(),
      albumArtists: z.array(artist),
      trackNumber: z.number().int(),
      trackTotal: z.number().int(),
      discNumber: z.number().int(),
      discTotal: z.number().int(),
      date: z.string().nullable(),
      originalDate: z.string().nullable(),
      recordingId: z.string(),
      releaseTrackId: z.string(),
      releaseId: z.string(),
      releaseGroupId: z.string(),
      hasFrontCover: z.boolean(),
    })
    .strict(),
  z
    .object({
      source: z.literal('YouTube Music'),
      title: z.string(),
      artist: z.string(),
      artists: z.array(z.object({ name: z.string() }).strict()),
      album: z.string(),
    })
    .strict(),
]) satisfies z.ZodType<SongMatch>;

/** What a song's release holds: the song, and the match it is tagged from. */
export const SongDetails = z
  .object({
    youtubeMusicId: z.string().regex(/^[\w-]{1,64}$/),
    match: z
      .object({ source: z.enum(['MusicBrainz', 'YouTube Music']), album: z.string() })
      .passthrough(),
  })
  .strict();
export type SongDetails = z.infer<typeof SongDetails>;

/** A song's download: which song, then the folders under Music its import made, noted as it makes them. */
export const SongHandle = z.object({
  id: z.string().regex(/^[\w-]{1,64}$/),
  made: z.array(z.string()).optional(),
});
export type SongHandle = z.infer<typeof SongHandle>;

/** A song request's match and handle, or null for one that is not a kept song's. */
export function keptSong(request: StoredRequest) {
  const details = SongDetails.safeParse(request.release?.details);
  if (!details.success) return null;
  const match = SongMatchSchema.safeParse(details.data.match);
  if (!match.success) return null;
  const handle = SongHandle.safeParse(request.handle);
  return {
    youtubeMusicId: details.data.youtubeMusicId,
    match: match.data,
    made: handle.success ? (handle.data.made ?? []) : [],
  };
}

/** A kept song by the Jellyfin track it arrived as. */
export interface Kept {
  request: StoredRequest;
  releaseGroupId: string | null;
}

/** Every kept song the library holds, by its Jellyfin track. */
export function keptByTrack(db: Db): Map<string, Kept> {
  const byTrack = new Map<string, Kept>();
  for (const request of requestsInLibrary(db, 'song')) {
    const { result } = request;
    if (result?.source !== 'jellyfin') continue;
    const song = keptSong(request);
    const releaseGroupId = song?.match.source === 'MusicBrainz' ? song.match.releaseGroupId : null;
    byTrack.set(result.id, { request, releaseGroupId });
  }
  return byTrack;
}

/** The kept songs an album holds, one a track, or null when any track is the household's own. */
export function keptOnly(db: Db, album: StoredRow, kept: Map<string, Kept>): Kept[] | null {
  const tracks = albumTracks(db, album.id);
  if (tracks.length === 0) return null;
  const songs = tracks.map(({ id }) => kept.get(id));
  return songs.every((song) => song !== undefined) ? (songs as Kept[]) : null;
}
