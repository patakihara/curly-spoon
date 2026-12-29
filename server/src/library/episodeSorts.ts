/**
 * The order each person chose for a show's episodes (migrations 53 and 67): its page lists them in it, and
 * a run of the show begun while it stands goes that way (`runs/rules.ts`). A show with no row keeps its own
 * order. A row with a seed is in the random order of it, whatever its `sort` says.
 */
import { randomInt } from 'node:crypto';
import { EpisodeOrder, type ShowSort } from '@auralis/schema';
import type { StoredRow } from '../libraryIndex/store.js';
import type { Db } from '../store/connection.js';

/** A show's order; `seed` is what a random one is made of, null in any other. */
export type Sorted = { sort: EpisodeOrder; seed: null } | { sort: 'random'; seed: number };

/** The order `userId` chose for the show, or undefined while they keep its own. */
function chosenSort(db: Db, userId: string, showId: string): Sorted | undefined {
  const row = db
    .prepare<[string, string], { sort: string; seed: number | null }>(
      'SELECT sort, seed FROM episode_sorts WHERE user_id = ? AND show_id = ?',
    )
    .get(userId, showId);
  if (row === undefined) return undefined;
  return row.seed === null
    ? { sort: EpisodeOrder.parse(row.sort), seed: null }
    : { sort: 'random', seed: row.seed };
}

/**
 * The order a show's page has for `userId`: theirs, else its own, oldest first when its feed says
 * serial and newest first otherwise.
 */
export const sortFor = (db: Db, userId: string, show: StoredRow): Sorted =>
  chosenSort(db, userId, show.id) ?? {
    sort: show.episodeOrder === 'serial' ? 'oldest' : 'newest',
    seed: null,
  };

/** Keeps the person's order for the show, random made anew each time; null puts the show's own back. */
export function chooseSort(db: Db, userId: string, showId: string, sort: ShowSort | null): void {
  if (sort === null) {
    db.prepare('DELETE FROM episode_sorts WHERE user_id = ? AND show_id = ?').run(userId, showId);
    return;
  }
  const isRandom = sort === 'random';
  db.prepare(
    `INSERT INTO episode_sorts (user_id, show_id, sort, seed) VALUES (?, ?, ?, ?)
     ON CONFLICT (user_id, show_id) DO UPDATE SET sort = excluded.sort, seed = excluded.seed`,
  ).run(userId, showId, isRandom ? 'newest' : sort, isRandom ? randomInt(0, 2 ** 32) : null);
}
