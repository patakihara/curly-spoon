/**
 * Whether a person keeps an album or a list shuffled (migration 56): it goes in shuffled whenever any of
 * their devices plays or adds it. What a device has queued already is its own.
 */
import type { Db } from './connection.js';
import type { GroupFrom } from './listeningSessions.js';

/** Which rows are of `from`: the list by its id, anything else by its ref. */
const naming = (from: GroupFrom): [where: string, values: string[]] =>
  from.kind === 'list'
    ? ['list_id = ?', [from.list]]
    : ['kind = ? AND source = ? AND upstream_id = ?', [from.kind, from.ref.source, from.ref.id]];

/** Whether the person keeps it shuffled; never said, it is not. */
export function savedShuffle(db: Db, userId: string, from: GroupFrom): boolean {
  const [where, values] = naming(from);
  return (
    db
      .prepare(`SELECT 1 FROM saved_shuffles WHERE user_id = ? AND shuffled = 1 AND ${where}`)
      .get(userId, ...values) !== undefined
  );
}

/**
 * Keeps it shuffled or not from `at` on, unless they said otherwise later, as on another device while
 * this one was offline. A list since deleted keeps nothing.
 */
export function saveShuffle(
  db: Db,
  userId: string,
  from: GroupFrom,
  shuffled: boolean,
  at: number,
): void {
  const [kind, source, id, list] =
    from.kind === 'list'
      ? [from.kind, null, null, from.list]
      : [from.kind, from.ref.source, from.ref.id, null];
  const conflict =
    list === null
      ? '(user_id, kind, source, upstream_id) WHERE list_id IS NULL'
      : '(user_id, list_id) WHERE list_id IS NOT NULL';
  db.prepare(
    `INSERT INTO saved_shuffles (user_id, kind, source, upstream_id, list_id, shuffled, changed_at)
     SELECT ?, ?, ?, ?, ?, ?, ? WHERE ? IS NULL OR EXISTS (SELECT 1 FROM lists WHERE id = ?)
     ON CONFLICT ${conflict} DO UPDATE
       SET shuffled = excluded.shuffled, changed_at = excluded.changed_at
       WHERE excluded.changed_at >= changed_at`,
  ).run(userId, kind, source, id, list, Number(shuffled), at, list, list);
}
