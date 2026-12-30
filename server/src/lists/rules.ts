/**
 * What a list holds now, by its rules. A digest holds its podcasts' new, unplayed episodes: new is
 * published within the last `DIGEST_NEW_DAYS` days, and unplayed is neither finished on
 * Audiobookshelf nor marked played by Auralis since Audiobookshelf last changed it, so marking an
 * episode unplayed there brings it back; a mark Audiobookshelf never took holds regardless. An episode
 * in progress stays in. How a digest alternates between its podcasts is `digests.ts`'s to say. The Digest's
 * podcasts are the podcasts the person follows: the Audiobookshelf podcasts in their own library
 * (`store/claims.ts`).
 */
import type { EpisodeOrder } from '@auralis/schema';
import { personalRows } from '../library/personal.js';
import { episodesInOrder, episodesOut, type StoredRow } from '../libraryIndex/store.js';
import type { Db } from '../store/connection.js';

/** How many days an episode stays new. */
export const DIGEST_NEW_DAYS = 14;

const DAY_MS = 24 * 60 * 60 * 1000;

/** The podcasts The Digest covers, the ones the person follows: the Audiobookshelf podcasts in their own library. */
export function subscribedPodcasts(db: Db, userId: string): StoredRow[] {
  return personalRows(db, userId, 'podcast').filter((row) => row.source === 'abs');
}

/** The new episodes of `podcasts` at `now`, by podcast, each podcast's in `order`; an undated one is never new. */
export const newEpisodes = (
  db: Db,
  podcasts: readonly StoredRow[],
  order: EpisodeOrder,
  now: number,
): Map<string, StoredRow[]> =>
  episodesOut(
    db,
    podcasts.map(({ id }) => id),
    { since: now - DIGEST_NEW_DAYS * DAY_MS, until: now },
    order,
  );

/** Whether a podcast on a listening list is finished: it has episodes, and every one is `played`. */
export function podcastFinished(
  db: Db,
  podcast: StoredRow,
  played: (episode: StoredRow) => boolean,
): boolean {
  const episodes = episodesInOrder(db, podcast.id);
  return episodes.length > 0 && episodes.every(played);
}
