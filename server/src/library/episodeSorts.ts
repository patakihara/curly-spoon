/**
 * The order each person chose for a podcast's episodes (migrations 53 and 67): its page lists them in it, and
 * a run of the podcast begun while it stands goes that way (`runs/rules.ts`). A podcast with no row keeps its own
 * order. A row with a seed is in the random order of it, whatever its `sort` says.
 */
import { randomInt } from 'node:crypto';
import { EpisodeOrder, type PodcastSort } from '@auralis/schema';
import type { StoredRow } from '../libraryIndex/store.js';
import type { Db } from '../store/connection.js';

/** A podcast's order; `seed` is what a random one is made of, null in any other. */
export type Sorted = { sort: EpisodeOrder; seed: null } | { sort: 'random'; seed: number };

/** The order `userId` chose for the podcast, or undefined while they keep its own. */
function chosenSort(db: Db, userId: string, podcastId: string): Sorted | undefined {
  const row = db
    .prepare<[string, string], { sort: string; seed: number | null }>(
      'SELECT sort, seed FROM episode_sorts WHERE user_id = ? AND podcast_id = ?',
    )
    .get(userId, podcastId);
  if (row === undefined) return undefined;
  return row.seed === null
    ? { sort: EpisodeOrder.parse(row.sort), seed: null }
    : { sort: 'random', seed: row.seed };
}

/**
 * The order a podcast's page has for `userId`: theirs, else its own, oldest first when its feed says
 * serial and newest first otherwise.
 */
export const sortFor = (db: Db, userId: string, podcast: StoredRow): Sorted =>
  chosenSort(db, userId, podcast.id) ?? {
    sort: podcast.episodeOrder === 'serial' ? 'oldest' : 'newest',
    seed: null,
  };

/** Keeps the person's order for the podcast, random made anew each time; null puts the podcast's own back. */
export function chooseSort(
  db: Db,
  userId: string,
  podcastId: string,
  sort: PodcastSort | null,
): void {
  if (sort === null) {
    db.prepare('DELETE FROM episode_sorts WHERE user_id = ? AND podcast_id = ?').run(
      userId,
      podcastId,
    );
    return;
  }
  const isRandom = sort === 'random';
  db.prepare(
    `INSERT INTO episode_sorts (user_id, podcast_id, sort, seed) VALUES (?, ?, ?, ?)
     ON CONFLICT (user_id, podcast_id) DO UPDATE SET sort = excluded.sort, seed = excluded.seed`,
  ).run(userId, podcastId, isRandom ? 'newest' : sort, isRandom ? randomInt(0, 2 ** 32) : null);
}
