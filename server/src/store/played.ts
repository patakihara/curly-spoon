/**
 * What a person has played: what they finished, and the episodes Auralis marked played for them as a digest
 * went on past, which their own Audiobookshelf is told of and may not take. Whether one counts as played now
 * is `isPlayed`'s to say, with where they stand in it (`listening/place.ts`).
 *
 * What they have finished at least once is noted too (migration 52). Audiobookshelf forgets that an episode was
 * finished as soon as it is played again, so Auralis notes each finished one it reads there or
 * holds itself, and a replay shows as both finished before and under way. Marking an episode
 * unplayed is the only thing that takes the note away. When it was last finished is noted too
 * (migration 57), so a run (`runs/rules.ts`) knows what was heard since it began, and when it first was
 * (migration 74), so it knows whether it began on a finished one.
 */
import { type MediaRef, mediaRefKey, MediaSource } from '@auralis/schema';
import { z } from 'zod';
import type { Db } from './connection.js';
import { statement } from './statements.js';

const Rows = z.array(z.object({ item_id: z.string() }));
const Times = z.array(z.object({ id: z.string(), first: z.number(), at: z.number() }));

/**
 * Whether an episode counts as played: finished on Audiobookshelf, or marked played by Auralis
 * (`mark`) no earlier than Audiobookshelf last changed it, or with no change there at all. A mark
 * at the very moment of the change wins: only a later change there unmarks it. A mark
 * Audiobookshelf never took holds whatever it says later: a later change there, such as a play
 * session's close, cannot have meant to unmark what it never heard of.
 */
export function isPlayed(
  standing: { finished: boolean; updatedAt: number | null },
  mark: PlayedMark | undefined,
): boolean {
  if (standing.finished) return true;
  if (mark === undefined) return false;
  return !mark.confirmed || standing.updatedAt === null || mark.at >= standing.updatedAt;
}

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

/**
 * An episode Auralis marked played: when, whether the upstream has taken the mark, when it was
 * last sent there (null: never), and how many sends the upstream refused.
 */
export interface PlayedMark {
  at: number;
  confirmed: boolean;
  sentAt: number | null;
  failures: number;
}

/**
 * Marks an episode played for this person at `at`, keeping the newer of two marks. A newer mark
 * waits to be sent and confirmed afresh.
 */
export function markPlayed(db: Db, userId: string, ref: MediaRef, at: number): void {
  db.prepare(
    `INSERT INTO played_marks (user_id, source, upstream_id, marked_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (user_id, source, upstream_id)
       DO UPDATE SET marked_at = excluded.marked_at, confirmed = 0, sent_at = NULL, failures = 0
       WHERE excluded.marked_at > marked_at`,
  ).run(userId, ref.source, ref.id, at);
}

/** Notes that the mark is being sent to the upstream at `at`; unchanged when it is taken already. */
export function sendingMark(db: Db, userId: string, ref: MediaRef, at: number): void {
  db.prepare(
    `UPDATE played_marks SET sent_at = @at
     WHERE user_id = @user AND source = @source AND upstream_id = @id AND confirmed = 0`,
  ).run({ user: userId, source: ref.source, id: ref.id, at });
}

/**
 * Notes that the upstream took the mark made at `at` when it was sent at `sentAt`, and dates it then: a
 * change there before the send cannot unmark it. A newer mark since is left waiting. One not taken keeps
 * its date, so a place made since stands over it.
 */
export function confirmMark(
  db: Db,
  userId: string,
  ref: MediaRef,
  at: number,
  sentAt: number,
): void {
  db.prepare(
    `UPDATE played_marks SET confirmed = 1, marked_at = max(marked_at, ?)
     WHERE user_id = ? AND source = ? AND upstream_id = ? AND marked_at = ?`,
  ).run(sentAt, userId, ref.source, ref.id, at);
}

/**
 * The person told that they are part way through an episode again as of `at`: a mark made before that is not to
 * be sent any more, nor to hold whatever their place says.
 */
export function outliveMark(db: Db, userId: string, ref: MediaRef, at: number): void {
  db.prepare(
    `UPDATE played_marks SET confirmed = 1
     WHERE user_id = ? AND source = ? AND upstream_id = ? AND marked_at < ? AND confirmed = 0`,
  ).run(userId, ref.source, ref.id, at);
}

/** Notes that the upstream refused the mark made at `at`. */
export function markRefused(db: Db, userId: string, ref: MediaRef, at: number): void {
  db.prepare(
    `UPDATE played_marks SET failures = failures + 1
     WHERE user_id = ? AND source = ? AND upstream_id = ? AND marked_at = ? AND confirmed = 0`,
  ).run(userId, ref.source, ref.id, at);
}

const MarkRow = z
  .object({
    marked_at: z.number().int(),
    confirmed: z.union([z.literal(0), z.literal(1)]),
    sent_at: z.number().int().nullable(),
    failures: z.number().int().nonnegative(),
  })
  .transform((row): PlayedMark => ({
    at: row.marked_at,
    confirmed: row.confirmed === 1,
    sentAt: row.sent_at,
    failures: row.failures,
  }));

/** The newest mark on one episode of this person's; undefined for none. */
export function playedMark(db: Db, userId: string, ref: MediaRef): PlayedMark | undefined {
  const row = statement(
    db,
    'SELECT * FROM played_marks WHERE user_id = ? AND source = ? AND upstream_id = ?',
  ).get(userId, ref.source, ref.id);
  return row === undefined ? undefined : MarkRow.parse(row);
}

/** Each episode this person had marked played, by `source:id`: its newest mark. */
export function playedMarks(db: Db, userId: string): Map<string, PlayedMark> {
  const rows = z
    .array(z.object({ source: MediaSource, upstream_id: z.string() }).and(MarkRow))
    .parse(db.prepare('SELECT * FROM played_marks WHERE user_id = ?').all(userId));
  return new Map(
    rows.map(({ source, upstream_id: id, ...mark }) => [mediaRefKey({ source, id }), mark]),
  );
}
