/**
 * Listening to books and episodes that no play held open reports, as after a while offline: when it
 * was and where, one row per stretch, until the person's own Audiobookshelf has it. Audiobookshelf
 * takes each as a session of its own with these times (`listening/positions.ts`), so it counts on the day
 * it was, also when a newer place from elsewhere stands.
 *
 * What a device tells soon after joins its stretch. The row's id is the session's, so one told again,
 * longer or not, stays one session; a row told is kept for `JOINS_MS` to be joined.
 */
import { randomUUID } from 'node:crypto';
import type { MediaRef } from '@auralis/schema';
import { z } from 'zod';
import type { Db } from './connection.js';

/** Listening that begins within this long of a stretch's end is still that stretch. */
const JOINS_MS = 10 * 60_000;

const LateRow = z
  .object({
    id: z.string(),
    device_id: z.string(),
    started_at: z.number(),
    ended_at: z.number(),
    began_from: z.number(),
    position: z.number(),
    listened: z.number(),
  })
  .transform((row) => ({
    id: row.id,
    deviceId: row.device_id,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    /** Seconds from the start of the whole item: where it began, and where it left the person. */
    beganFrom: row.began_from,
    position: row.position,
    /** Seconds listened. */
    listened: row.listened,
  }));
export type LateListen = z.infer<typeof LateRow>;

const COLUMNS = 'id, device_id, started_at, ended_at, began_from, position, listened';

/**
 * Keeps `listened` seconds up to `at` that left the person at `position`, with the device's stretch
 * they join, or as a new one. With nothing listened, only a stretch it joins moves its end.
 */
export function keepLate(
  db: Db,
  whose: { userId: string; deviceId: string },
  ref: MediaRef,
  { at, position, listened }: { at: number; position: number; listened: number },
  now: number,
): void {
  const began = Math.round(at - listened * 1000);
  const last = z.array(LateRow).parse(
    db
      .prepare(
        `SELECT ${COLUMNS} FROM late_listens
         WHERE user_id = ? AND device_id = ? AND item_id = ? AND ended_at <= ?
         ORDER BY ended_at DESC LIMIT 1`,
      )
      .all(whose.userId, whose.deviceId, ref.id, at),
  )[0];
  if (last !== undefined && began - last.endedAt <= JOINS_MS) {
    db.prepare(
      `UPDATE late_listens SET ended_at = ?, position = ?, listened = listened + ?, told = 0,
         tried_at = ? WHERE id = ?`,
    ).run(at, position, listened, now, last.id);
  } else if (listened > 0) {
    db.prepare(
      `INSERT INTO late_listens (id, user_id, device_id, item_id, started_at, ended_at, began_from,
         position, listened, tried_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      randomUUID(),
      whose.userId,
      whose.deviceId,
      ref.id,
      began,
      at,
      Math.max(0, position - listened),
      position,
      listened,
      now,
    );
  }
}

/** What Audiobookshelf has not been told of `ref`, oldest first; forgets what nothing joins any more. */
export function untoldLate(db: Db, userId: string, ref: MediaRef, now: number): LateListen[] {
  db.prepare('DELETE FROM late_listens WHERE told = 1 AND tried_at < ?').run(now - JOINS_MS);
  return z.array(LateRow).parse(
    db
      .prepare(
        `SELECT ${COLUMNS} FROM late_listens WHERE user_id = ? AND item_id = ? AND told = 0
           ORDER BY ended_at`,
      )
      .all(userId, ref.id),
  );
}

/** Notes that Audiobookshelf has `one`, unless more joined it meanwhile. */
export function toldLate(db: Db, one: LateListen, now: number): void {
  db.prepare(
    `UPDATE late_listens SET told = 1, tried_at = ? WHERE id = ? AND ended_at = ? AND listened = ?`,
  ).run(now, one.id, one.endedAt, one.listened);
}

/** Notes that what is untold of `ref` is being tried, `now`. */
export function triedLate(db: Db, userId: string, ref: MediaRef, now: number): void {
  db.prepare(
    'UPDATE late_listens SET tried_at = ? WHERE user_id = ? AND item_id = ? AND told = 0',
  ).run(now, userId, ref.id);
}

/** Forgets one that no account can take. */
export function forgetLate(db: Db, id: string): void {
  db.prepare('DELETE FROM late_listens WHERE id = ?').run(id);
}

/** Forgets what is untold of `ref`, on a play of the household's, which tells no account. */
export function lateHere(db: Db, userId: string, ref: MediaRef): void {
  db.prepare('DELETE FROM late_listens WHERE user_id = ? AND item_id = ? AND told = 0').run(
    userId,
    ref.id,
  );
}

/** The items with something untold, not tried since `before`. */
export function lateSince(db: Db, userId: string, before: number): MediaRef[] {
  return z
    .array(z.object({ id: z.string() }))
    .parse(
      db
        .prepare(
          `SELECT DISTINCT item_id AS id FROM late_listens
           WHERE user_id = ? AND told = 0 AND tried_at <= ?`,
        )
        .all(userId, before),
    )
    .map(({ id }) => ({ source: 'abs', id }));
}
