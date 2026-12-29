/**
 * Where a person is on a household play: one Auralis made through its own accounts because their
 * own does not reach the item (`upstream/reach.ts`). Nobody's Audiobookshelf or Jellyfin account
 * hears of it, so Auralis keeps it here (migration 18), one row per person and book or episode,
 * by the id its ref carries.
 *
 * A place told by commands is kept here too, until the person's own account has it. Until then it is
 * owed: the row holds the listening that account has not counted (`untold`), and when it was last tried.
 */
import { type MediaRef, MediaSource } from '@auralis/schema';
import { z } from 'zod';
import type { Db } from './connection.js';
import { keepLate } from './lateListens.js';
import { keepPlayed } from './played.js';
import { statement } from './statements.js';

/** Within this many seconds of its end, a book or episode counts as finished. */
export const FINISHED_WITHIN_S = 30;

export interface HeldProgress {
  /** Seconds from the start of the whole item. */
  position: number;
  duration: number;
  finished: boolean;
  /** Milliseconds since the epoch. */
  updatedAt: number;
  /** Seconds of listening owed to the person's own account. */
  untold: number;
}

const HeldRow = z
  .object({
    item_id: z.string(),
    position: z.number(),
    duration: z.number(),
    finished: z.number(),
    updated_at: z.number(),
    untold: z.number(),
  })
  .transform((row): [string, HeldProgress] => [
    row.item_id,
    {
      position: row.position,
      duration: row.duration,
      finished: row.finished === 1,
      updatedAt: row.updated_at,
      untold: row.untold,
    },
  ]);

/**
 * Keeps where a person was in `ref` at `at`, replacing what was held unless that is newer: the most
 * recent listening wins, whichever device's play closes last. A length of 0 is one not known.
 */
export function keepHeld(
  db: Db,
  userId: string,
  ref: MediaRef,
  place: { position: number; duration: number },
  at: number,
): void {
  const finished =
    place.duration > 0 && place.position >= place.duration - FINISHED_WITHIN_S ? 1 : 0;
  db.prepare(
    `INSERT INTO held_progress (user_id, source, item_id, position, duration, finished, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (user_id, source, item_id) DO UPDATE SET position = excluded.position,
       duration = excluded.duration, finished = excluded.finished, updated_at = excluded.updated_at
     WHERE excluded.updated_at >= held_progress.updated_at`,
  ).run(userId, ref.source, ref.id, place.position, place.duration, finished, at);
  if (finished === 1) keepPlayed(db, userId, ref.source, [{ id: ref.id, at }]);
}

/** What is held for a person on one source, by item id. */
export function heldProgressOf(
  db: Db,
  userId: string,
  source: MediaRef['source'],
): Map<string, HeldProgress> {
  const rows = db
    .prepare(
      `SELECT item_id, position, duration, finished, updated_at, untold FROM held_progress
       WHERE user_id = ? AND source = ?`,
    )
    .all(userId, source);
  return new Map(z.array(HeldRow).parse(rows));
}

/** What is held for a person on `ref`, if anything. */
export function heldOf(db: Db, userId: string, ref: MediaRef): HeldProgress | undefined {
  const row = statement(
    db,
    `SELECT item_id, position, duration, finished, updated_at, untold FROM held_progress
     WHERE user_id = ? AND source = ? AND item_id = ?`,
  ).get(userId, ref.source, ref.id);
  return row === undefined ? undefined : HeldRow.parse(row)[1];
}

/**
 * Keeps the listening still owed for what is held on `ref` as heard up to then (`lateListens.ts`), so
 * no report of a play is to take it along.
 */
export function dateOwed(db: Db, userId: string, ref: MediaRef, now: number): void {
  const held = heldOf(db, userId, ref);
  if (held === undefined || held.untold < 0.001 || ref.source !== 'abs') return;
  db.transaction(() => {
    const { updatedAt: at, position, untold: listened } = held;
    // Which device it was is not known. Audiobookshelf knows a device by its id alone, so each person's differs.
    const whose = { userId, deviceId: `auralis-${userId}` };
    keepLate(db, whose, ref, { at, position, listened }, now);
    oweHeld(db, userId, ref, -listened, now);
  })();
}

/**
 * Lets go of what is held on `ref`, once the person's own account has it or a newer place. The
 * listening owed for it is kept.
 */
export function dropHeld(db: Db, userId: string, ref: MediaRef, now: number): void {
  dateOwed(db, userId, ref, now);
  db.prepare(`DELETE FROM held_progress WHERE user_id = ? AND source = ? AND item_id = ?`).run(
    userId,
    ref.source,
    ref.id,
  );
}

/** Owes the person's own account what is held on `ref`, with `seconds` more listening, tried `now`. */
export function oweHeld(db: Db, userId: string, ref: MediaRef, seconds: number, now: number): void {
  db.prepare(
    `UPDATE held_progress SET untold = max(0, untold + ?), tried_at = ?
     WHERE user_id = ? AND source = ? AND item_id = ?`,
  ).run(seconds, now, userId, ref.source, ref.id);
}

/**
 * Takes up to `seconds` of what is still owed for what is held on `ref`, and answers how many: another
 * report, or a request told meanwhile, may have had some of them already.
 */
export function takeOwed(
  db: Db,
  userId: string,
  ref: MediaRef,
  seconds: number,
  now: number,
): number {
  const taken = Math.min(seconds, heldOf(db, userId, ref)?.untold ?? 0);
  if (taken > 0) oweHeld(db, userId, ref, -taken, now);
  return taken;
}

/** The person's own account has the place held on `ref` as of `at`: lets go of it, if nothing is owed. */
export function heldTaken(db: Db, userId: string, ref: MediaRef, at: number): void {
  db.prepare(
    `DELETE FROM held_progress
     WHERE user_id = ? AND source = ? AND item_id = ? AND updated_at <= ? AND untold < 0.001`,
  ).run(userId, ref.source, ref.id, at);
}

/** Owes nothing more for what is held on `ref`, which stays held here. */
export function heldHere(db: Db, userId: string, ref: MediaRef): void {
  db.prepare(
    `UPDATE held_progress SET untold = 0, tried_at = NULL
     WHERE user_id = ? AND source = ? AND item_id = ?`,
  ).run(userId, ref.source, ref.id);
}

/** What the person's own account is owed and was not tried since `before`. */
export function owedSince(db: Db, userId: string, before: number): MediaRef[] {
  return z.array(z.object({ source: MediaSource, id: z.string() })).parse(
    db
      .prepare(
        `SELECT source, item_id AS id FROM held_progress
           WHERE user_id = ? AND tried_at IS NOT NULL AND tried_at <= ? ORDER BY tried_at`,
      )
      .all(userId, before),
  );
}
