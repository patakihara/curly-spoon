/**
 * The order each person chose for a show's episodes (migration 53): its page lists them in it, and
 * a run of the show begun from its top goes that way (`queues/runs.ts`). A show with no row keeps its own order.
 */
import { EpisodeOrder } from '@auralis/schema';
import type { StoredRow } from '../libraryIndex/store.js';
import type { Db } from './connection.js';

/** The order `userId` chose for the show, or undefined while they keep its own. */
export function chosenSort(db: Db, userId: string, showId: string): EpisodeOrder | undefined {
  const row = db
    .prepare<[string, string], { sort: string }>(
      'SELECT sort FROM episode_sorts WHERE user_id = ? AND show_id = ?',
    )
    .get(userId, showId);
  return row === undefined ? undefined : EpisodeOrder.parse(row.sort);
}

/**
 * The order a show's page has for `userId`: theirs, else its own, oldest first when its feed says
 * serial and newest first otherwise.
 */
export const sortFor = (db: Db, userId: string, show: StoredRow): EpisodeOrder =>
  chosenSort(db, userId, show.id) ?? (show.episodeOrder === 'serial' ? 'oldest' : 'newest');

/** Keeps the person's order for the show; null puts the show's own order back. */
export function chooseSort(
  db: Db,
  userId: string,
  showId: string,
  sort: EpisodeOrder | null,
): void {
  if (sort === null) {
    db.prepare('DELETE FROM episode_sorts WHERE user_id = ? AND show_id = ?').run(userId, showId);
    return;
  }
  db.prepare(
    `INSERT INTO episode_sorts (user_id, show_id, sort) VALUES (?, ?, ?)
     ON CONFLICT (user_id, show_id) DO UPDATE SET sort = excluded.sort`,
  ).run(userId, showId, sort);
}
