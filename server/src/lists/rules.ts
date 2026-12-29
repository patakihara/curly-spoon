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

/** How many days an episode stays new. */
export const DIGEST_NEW_DAYS = 14;

const DAY_MS = 24 * 60 * 60 * 1000;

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

/** Whether a show on a listening list is finished: it has episodes, and every one is `played`. */
export function showFinished(
  db: Db,
  show: StoredRow,
  played: (episode: StoredRow) => boolean,
): boolean {
  const episodes = episodesInOrder(db, show.id);
  return episodes.length > 0 && episodes.every(played);
}
