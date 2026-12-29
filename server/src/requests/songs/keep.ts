/**
 * Keeping a song from YouTube Music, by hand or by playing it through (`autoKeep.ts`). A client names the song only by the ref
 * search or radio gave it; the target is built here from `streamed_tracks`, so nothing a client
 * says reaches a request but which of those songs it means. Any other ref answers 404, as one
 * never named does. A song the household already owns, by the words of its title and its artists
 * as Search tells it, is answered from the library at once, its track claimed and nothing written
 * to Music. The rest is a request like any other (joined, retried, or found in the library), and the
 * job is woken so the keep starts at once rather than at its next turn.
 */
import { RequestRef } from '@auralis/schema';
import { Refusal } from '../../route.js';
import { type RequestDoorDeps, requestDoor } from '../ask.js';
import type { StoredRequest } from '../../store/requests.js';
import { type Wake } from '../job.js';
import { ownedTrack, ownedTracks } from '../../catalogues/songs.js';
import { streamedTrack } from '../../store/streamedTracks.js';

/** The longest title or artist a request's target holds. */
const TARGET_LENGTH = 300;

/** Keeps a song search or radio named for a person, waking the job; 404 for any other. */
export function songKeeper(
  deps: RequestDoorDeps & { wake: Wake },
): (userId: string, youtubeMusicId: string) => Promise<StoredRequest> {
  const { askFor } = requestDoor(deps);
  return async (userId, youtubeMusicId) => {
    const song = streamedTrack(deps.db, youtubeMusicId);
    if (song === undefined) throw new Refusal(404, 'not_found');
    // Parsed, so a name past a target's length is cut rather than stored unreadable.
    const asked = RequestRef.parse({
      medium: 'song',
      target: {
        title: song.title.slice(0, TARGET_LENGTH),
        creator: song.artists[0]?.slice(0, TARGET_LENGTH) ?? null,
        ids: { youtubeMusicId },
      },
    });
    const owned = ownedTrack(ownedTracks(deps.db), song);
    const kept = await askFor(
      userId,
      asked,
      owned === null ? null : { source: 'jellyfin', id: owned },
    );
    deps.wake.now();
    return kept;
  };
}
