/**
 * How fast each person plays a book or a podcast's episodes (migration 65), on every device. A YouTube
 * channel is a podcast, and so is what an episode a radio plays from its feed is of. One with no row plays at normal speed.
 */
import type { MediaRef, Speed } from '@auralis/schema';
import { indexedRow } from '../libraryIndex/store.js';
import type { Db } from '../store/connection.js';
import { feedEpisode, isFeedPodcast } from '../store/feedEpisodes.js';

/**
 * How fast `userId` plays `ref`, and the title that is kept for: an episode's podcast, else the item
 * itself. Undefined for music, which has no speed of its own.
 */
export function speedOf(db: Db, userId: string, ref: MediaRef): Speed | undefined {
  if (ref.source !== 'abs') return undefined;
  const id = feedEpisode(db, ref)?.podcastId ?? indexedRow(db, 'abs', ref.id)?.parentId ?? ref.id;
  const row = db
    .prepare<[string, string], { rate: number }>(
      'SELECT rate FROM speeds WHERE user_id = ? AND title_id = ?',
    )
    .get(userId, id);
  return { of: { source: 'abs', id }, rate: row?.rate ?? 1 };
}

/**
 * Keeps the person's speed for a book or a podcast from `at` on, unless they chose another later, as on
 * another device while this one was offline. False, and nothing kept, for anything else.
 */
export function keepSpeed(db: Db, userId: string, { of, rate }: Speed, at: number): boolean {
  const kind = of.source === 'abs' ? indexedRow(db, 'abs', of.id)?.kind : undefined;
  if (kind !== 'book' && kind !== 'podcast' && !isFeedPodcast(db, of.id)) return false;
  db.prepare(
    `INSERT INTO speeds (user_id, title_id, rate, changed_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (user_id, title_id) DO UPDATE
       SET rate = excluded.rate, changed_at = excluded.changed_at
       WHERE excluded.changed_at >= changed_at`,
  ).run(userId, of.id, rate, at);
  return true;
}
