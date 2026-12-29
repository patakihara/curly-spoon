/**
 * What a person has finished at least once (migration 52). Audiobookshelf forgets that an episode was
 * finished as soon as it is played again, so Auralis notes each finished one it reads there or
 * holds itself, and a replay shows as both finished before and under way. Marking an episode
 * unplayed is the only thing that takes the note away. When it was last finished is noted too
 * (migration 57), so a run (`runs.ts`) knows what was heard since it began, and when it first was
 * (migration 74), so it knows whether it began on a finished one.
 */
import type { MediaRef } from '@auralis/schema';
import { z } from 'zod';
import type { Db } from './connection.js';

const Rows = z.array(z.object({ item_id: z.string() }));
const Times = z.array(z.object({ id: z.string(), first: z.number(), at: z.number() }));

/** The ids of what a person has finished or marked played on one source, now or before, a digest's marks among them. */
export function playedOf(db: Db, userId: string, source: MediaRef['source']): Set<string> {
  const rows = db
    .prepare(
      `SELECT item_id FROM played_items WHERE user_id = @user AND source = @source
       UNION SELECT upstream_id FROM played_marks WHERE user_id = @user AND source = @source`,
    )
    .all({ user: userId, source });
  return new Set(Rows.parse(rows).map((row) => row.item_id));
}

/** A book or an episode finished, and when: 0 where nothing says. */
export interface Finished {
  id: string;
  at: number;
}

/** When each thing was first finished, and when last; 0 where nothing says. */
export interface FinishedTimes {
  first: Map<string, number>;
  last: Map<string, number>;
}

/**
 * When a person first and last finished each Audiobookshelf item they ever did or marked played, a
 * digest's marks among them.
 */
export function finishedTimes(db: Db, userId: string): FinishedTimes {
  const rows = db
    .prepare(
      `SELECT item_id AS id, first_at AS first, finished_at AS at
         FROM played_items WHERE user_id = @user AND source = 'abs'
       UNION ALL
       SELECT upstream_id, marked_at, marked_at FROM played_marks WHERE user_id = @user AND source = 'abs'
       ORDER BY at`,
    )
    .all({ user: userId });
  const times: FinishedTimes = { first: new Map(), last: new Map() };
  for (const { id, first, at } of Times.parse(rows)) {
    times.first.set(id, Math.min(first, times.first.get(id) ?? first));
    times.last.set(id, at);
  }
  return times;
}

/** Notes what a person has finished; what is noted already stays, with the later time. */
export function keepPlayed(
  db: Db,
  userId: string,
  source: MediaRef['source'],
  finished: readonly Finished[],
): void {
  if (finished.length === 0) return;
  const rows = db
    .prepare(
      'SELECT item_id AS id, finished_at AS at FROM played_items WHERE user_id = ? AND source = ?',
    )
    .all(userId, source) as Finished[];
  const known = new Map(rows.map(({ id, at }) => [id, at]));
  const fresh = finished.filter(({ id, at }) => at > (known.get(id) ?? -1));
  if (fresh.length === 0) return;
  const note = db.prepare(
    `INSERT INTO played_items (user_id, source, item_id, first_at, finished_at)
     VALUES (@user, @source, @id, @at, @at)
     ON CONFLICT DO UPDATE SET finished_at = MAX(finished_at, excluded.finished_at)`,
  );
  db.transaction(() => {
    for (const { id, at } of fresh) note.run({ user: userId, source, id, at });
  })();
}

/** Forgets that a person ever finished `ref`, a digest's mark on it included. */
export function dropPlayed(db: Db, userId: string, ref: MediaRef): void {
  db.transaction(() => {
    for (const [table, column] of [
      ['played_items', 'item_id'],
      ['played_marks', 'upstream_id'],
    ]) {
      db.prepare(`DELETE FROM ${table} WHERE user_id = ? AND source = ? AND ${column} = ?`).run(
        userId,
        ref.source,
        ref.id,
      );
    }
  })();
}
