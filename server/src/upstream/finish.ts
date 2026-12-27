/**
 * Marking an episode played for a person: told to their own Audiobookshelf where it reaches the episode,
 * else held in Auralis, one Audiobookshelf does not have yet among them, which it is told once it does.
 */
import type { MediaRef } from '@auralis/schema';
import type { AbsClient } from '../adapters/audiobookshelf/client.js';
import type { StoredRow } from '../libraryIndex/store.js';
import type { Db } from '../store/connection.js';
import { dropHeld, keepHeld, oweHeld } from '../store/heldProgress.js';
import { keepPlayed } from '../store/played.js';
import { awaitedVideo } from '../youtube/awaited.js';
import type { ActingAs } from './reach.js';

/** Whether what a person does with an episode is held here, not told to their Audiobookshelf. */
export const isHeldHere = (ref: MediaRef, acting: ActingAs<AbsClient>): boolean =>
  acting.household || awaitedVideo(ref) !== null;

/** Marks the episode `row` is played at `now`, as `acting`. A failure of Audiobookshelf's is thrown. */
export async function finishEpisode(
  db: Db,
  userId: string,
  row: StoredRow & { parentId: string },
  acting: ActingAs<AbsClient>,
  now: () => number,
): Promise<void> {
  const ref: MediaRef = { source: row.source, id: row.id };
  if (isHeldHere(ref, acting)) {
    const end = row.duration ?? 0;
    keepHeld(db, userId, ref, { position: end, duration: end }, now());
    if (!acting.household) oweHeld(db, userId, ref, 0, now());
    return;
  }
  await acting.client.markEpisodeFinished(row.parentId, row.id);
  dropHeld(db, userId, ref, now());
  keepPlayed(db, userId, ref.source, [{ id: ref.id, at: now() }]);
}
