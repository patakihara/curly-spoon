/**
 * What a person has finished at least once (migration 52). Audiobookshelf forgets that an episode was
 * finished as soon as it is played again, so Auralis notes each finished one it reads there or
 * holds itself, and a replay shows as both finished before and under way. Marking an episode
 * unplayed is the only thing that takes the note away.
 */
import type { MediaRef } from '@auralis/schema';
import { z } from 'zod';
import type { Db } from './connection.js';

const Rows = z.array(z.object({ item_id: z.string() }));

/** The ids of what a person has finished on one source, now or before. */
export function playedOf(db: Db, userId: string, source: MediaRef['source']): Set<string> {
  const rows = db
    .prepare('SELECT item_id FROM played_items WHERE user_id = ? AND source = ?')
    .all(userId, source);
  return new Set(Rows.parse(rows).map((row) => row.item_id));
}

/** Notes what a person has finished; what is noted already stays. */
export function keepPlayed(
  db: Db,
  userId: string,
  source: MediaRef['source'],
  ids: readonly string[],
): void {
  if (ids.length === 0) return;
  const known = playedOf(db, userId, source);
  const fresh = ids.filter((id) => !known.has(id));
  if (fresh.length === 0) return;
  const note = db.prepare(
    'INSERT INTO played_items (user_id, source, item_id) VALUES (?, ?, ?) ON CONFLICT DO NOTHING',
  );
  db.transaction(() => {
    for (const id of fresh) note.run(userId, source, id);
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
