/** Asking for the lossless copy of an album whose every track is a song kept from YouTube Music. */
import { RequestRef } from '@auralis/schema';
import type { Db } from '../../store/connection.js';
import type { StoredRow } from '../../libraryIndex/store.js';
import { albumArtist } from '../../catalogues/albums.js';
import { keptByTrack, keptOnly } from '../../library/keptSongs.js';

/**
 * The request for this album's lossless copy: on an album whose every track is a kept song, all those
 * matched on MusicBrainz naming one release group; else null, as for songs kept on YouTube Music's
 * names alone.
 */
export function albumRequestOf(db: Db, album: StoredRow): RequestRef | null {
  if (album.kind !== 'album') return null;
  const songs = keptOnly(db, album, keptByTrack(db));
  if (songs === null) return null;
  const groups = new Set(songs.flatMap(({ releaseGroupId }) => releaseGroupId ?? []));
  const [mbid] = groups;
  if (groups.size !== 1 || mbid === undefined) return null;
  const ref = RequestRef.safeParse({
    medium: 'album',
    target: { title: album.title, creator: albumArtist(album), ids: { mbid } },
  });
  return ref.success ? ref.data : null;
}
