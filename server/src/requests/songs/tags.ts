/**
 * A kept song's tags: the shared track tags (`audioFiles/tags.ts`) as Vorbis comments. A MusicBrainz
 * match writes its ids, place on the release and dates; a song MusicBrainz does not know writes only
 * YouTube Music's names. Every file carries `YOUTUBE_MUSIC_ID`, which is how a file already placed
 * is known to be this song's own.
 */
import { type TrackTags, trackComments } from '../../audioFiles/tags.js';
import type { VorbisComment } from '../../audioFiles/vorbis.js';
import type { MusicBrainzMatch, SongMatch } from '../../library/keptSongs.js';

/** The comment a kept file is known by. */
export const YOUTUBE_MUSIC_ID = 'YOUTUBE_MUSIC_ID';

/** A MusicBrainz match's tags: its names, its place on the release, its dates and its ids. */
export function musicBrainzTags(match: MusicBrainzMatch): TrackTags {
  return {
    title: match.title,
    artist: match.artist,
    artists: match.artists,
    album: match.album,
    albumArtist: match.albumArtist,
    albumArtists: match.albumArtists,
    trackNumber: match.trackNumber,
    trackTotal: match.trackTotal,
    discNumber: match.discNumber,
    discTotal: match.discTotal,
    date: match.date,
    originalDate: match.originalDate,
    recordingId: match.recordingId,
    releaseTrackId: match.releaseTrackId,
    releaseId: match.releaseId,
    releaseGroupId: match.releaseGroupId,
  };
}

/** The comments a kept song's file is written with: the track's own, then `YOUTUBE_MUSIC_ID`. */
export function songComments(youtubeMusicId: string, match: SongMatch): VorbisComment[] {
  const tags: TrackTags =
    match.source === 'MusicBrainz'
      ? musicBrainzTags(match)
      : {
          title: match.title,
          artist: match.artist,
          artists: match.artists,
          album: match.album,
          albumArtist: match.artists[0]?.name ?? match.artist,
        };
  return [...trackComments(tags), { key: YOUTUBE_MUSIC_ID, value: youtubeMusicId }];
}
