/**
 * When the places Audiobookshelf was told of were made. It dates a place by when it hears of it, so one told
 * late, as after a while offline, would pass for newer than where the person has been since. What this server
 * sent is known again by the date Audiobookshelf gave it, and stands at the time it was made. One row per
 * person and item: the last told.
 */
import { z } from 'zod';
import type { Db } from './connection.js';
import { statement } from './statements.js';

export interface ToldPlace {
  /** The date Audiobookshelf gave it. */
  lastUpdate: number;
  /** When the person was there. */
  at: number;
}

const Row = z
  .object({ last_update: z.number(), made_at: z.number() })
  .transform((row): ToldPlace => ({ lastUpdate: row.last_update, at: row.made_at }));

/** What Audiobookshelf was last told of the item `id`; undefined for nothing. */
export function toldPlace(db: Db, userId: string, id: string): ToldPlace | undefined {
  const row = statement(db, 'SELECT * FROM told_places WHERE user_id = ? AND item_id = ?').get(
    userId,
    id,
  );
  return row === undefined ? undefined : Row.parse(row);
}

export function noteTold(db: Db, userId: string, id: string, { lastUpdate, at }: ToldPlace): void {
  statement(
    db,
    `INSERT OR REPLACE INTO told_places (user_id, item_id, last_update, made_at)
     VALUES (?, ?, ?, ?)`,
  ).run(userId, id, lastUpdate, at);
}

/**
 * When the person was where Audiobookshelf's progress on the item `id`, of `lastUpdate`, has them: that date,
 * or when it was made, for one this server sent.
 */
export function madeAt(db: Db, userId: string, id: string, lastUpdate: number): number {
  const told = toldPlace(db, userId, id);
  return told?.lastUpdate === lastUpdate ? told.at : lastUpdate;
}
