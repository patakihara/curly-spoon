/**
 * What a list holds now, by its rules. A digest holds its shows' new, unplayed episodes: new is
 * published within the last `DIGEST_NEW_DAYS` days, and unplayed is neither finished on
 * Audiobookshelf nor marked played by Auralis since Audiobookshelf last changed it, so marking an
 * episode unplayed there brings it back; a mark Audiobookshelf never took holds regardless. An episode
 * in progress stays in. How a digest alternates between its shows is `digests.ts`'s to say. The Digest's
 * shows are the shows the person follows: the Audiobookshelf shows in their own library
 * (`store/claims.ts`).
 */
import type { EpisodeOrder } from '@auralis/schema';
import { personalRows } from '../library/personal.js';
import { episodesInOrder, episodesOut, type StoredRow } from '../libraryIndex/store.js';
import type { Db } from '../store/connection.js';
import type { PlayedMark } from '../store/lists.js';
import type { AbsAccess, Standing } from '../upstream/reach.js';

/** How many days an episode stays new. */
export const DIGEST_NEW_DAYS = 14;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Whether an episode counts as played: finished on Audiobookshelf, or marked played by Auralis
 * (`mark`) no earlier than Audiobookshelf last changed it, or with no change there at all. A mark
 * at the very moment of the change wins: only a later change there unmarks it. A mark
 * Audiobookshelf never took holds whatever it says later: a later change there, such as a play
 * session's close, cannot have meant to unmark what it never heard of.
 */
export function isPlayed(standing: Standing, mark: PlayedMark | undefined): boolean {
  if (standing.finished) return true;
  if (mark === undefined) return false;
  return !mark.confirmed || standing.updatedAt === null || mark.at >= standing.updatedAt;
}

/** The shows The Digest covers, the ones the person follows: the Audiobookshelf shows in their own library. */
export function subscribedShows(db: Db, userId: string): StoredRow[] {
  return personalRows(db, userId, 'show').filter((row) => row.source === 'abs');
}

/** The new episodes of `shows` at `now`, by show, each show's in `order`; an undated one is never new. */
export const newEpisodes = (
  db: Db,
  shows: readonly StoredRow[],
  order: EpisodeOrder,
  now: number,
): Map<string, StoredRow[]> =>
  episodesOut(
    db,
    shows.map(({ id }) => id),
    { since: now - DIGEST_NEW_DAYS * DAY_MS, until: now },
    order,
  );

/** Whether a show on a listening list is finished: it has episodes, and every one is finished. */
export function showFinished(db: Db, show: StoredRow, access: AbsAccess | null): boolean {
  const episodes = episodesInOrder(db, show.id);
  return (
    access !== null &&
    episodes.length > 0 &&
    episodes.every((row) => access.standing(row.id).finished)
  );
}
