/**
 * The record of who added what (migration 17): what puts an item in a person's own library. A
 * person holds one claim per item, the first; a later reason for the same item adds nothing.
 *
 * For a podcast, a claim is a subscription: a person follows a podcast they hold a claim on, whatever
 * its reason. Unfollowing deletes the claim and records the podcast in `podcast_unfollows` (migration
 * 36), so a play Audiobookshelf reports for them never claims it again; following it again, by
 * asking or by playing an episode, deletes that row. A podcast its last follower left is noted in
 * `left_podcasts` (migration 76), for `library/leftPodcasts.ts` to delete from Audiobookshelf.
 */
import { MediaRef } from '@auralis/schema';
import { z } from 'zod';
import type { Db } from './connection.js';

/** Why an item counts as a person's own. */
export const ClaimReason = z.enum(['requested', 'added', 'subscribed', 'played']);
export type ClaimReason = z.infer<typeof ClaimReason>;

/** Claims an item for a person; one they already claimed stays as it was. */
export function addClaim(
  db: Db,
  userId: string,
  ref: MediaRef,
  reason: ClaimReason,
  now: number,
): void {
  db.prepare(
    `INSERT INTO library_claims (user_id, source, item_id, reason, created_at)
     VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
  ).run(userId, ref.source, ref.id, reason, now);
}

/**
 * Claims many items for a person at once, as played; those they already claimed stay as they were,
 * and a podcast they unfollowed stays out.
 */
export function addPlayedClaims(db: Db, userId: string, refs: readonly MediaRef[], now: number) {
  const claim = db.prepare(
    `INSERT INTO library_claims (user_id, source, item_id, reason, created_at)
     SELECT ?, ?, ?, 'played', ? WHERE NOT EXISTS
       (SELECT 1 FROM podcast_unfollows WHERE user_id = ? AND source = ? AND item_id = ?)
     ON CONFLICT DO NOTHING`,
  );
  db.transaction(() => {
    for (const ref of refs) claim.run(userId, ref.source, ref.id, now, userId, ref.source, ref.id);
  })();
}

/** Follows a podcast for a person: claims it as subscribed, unless claimed, and forgets an unfollow. */
export function followPodcast(db: Db, userId: string, podcast: MediaRef, now: number): void {
  db.transaction(() => {
    db.prepare(
      'DELETE FROM podcast_unfollows WHERE user_id = ? AND source = ? AND item_id = ?',
    ).run(userId, podcast.source, podcast.id);
    addClaim(db, userId, podcast, 'subscribed', now);
  })();
}

/**
 * Unfollows a podcast for a person: their claim goes, and no reported play brings it back. With no claim of
 * anyone's left, the podcast was left just now.
 */
export function unfollowPodcast(db: Db, userId: string, podcast: MediaRef, now: number): void {
  db.transaction(() => {
    const { changes: left } = db
      .prepare('DELETE FROM library_claims WHERE user_id = ? AND source = ? AND item_id = ?')
      .run(userId, podcast.source, podcast.id);
    if (left > 0) {
      db.prepare(
        `INSERT INTO left_podcasts (source, item_id, left_at)
         SELECT @source, @id, @now WHERE NOT EXISTS
           (SELECT 1 FROM library_claims WHERE source = @source AND item_id = @id)
         ON CONFLICT DO UPDATE SET left_at = excluded.left_at`,
      ).run({ source: podcast.source, id: podcast.id, now });
    }
    db.prepare(
      `INSERT INTO podcast_unfollows (user_id, source, item_id, at) VALUES (?, ?, ?, ?)
       ON CONFLICT DO UPDATE SET at = excluded.at`,
    ).run(userId, podcast.source, podcast.id, now);
  })();
}

/** Whether a person unfollowed a podcast and has not followed it again. */
export function unfollowed(db: Db, userId: string, podcast: MediaRef): boolean {
  return (
    db
      .prepare('SELECT 1 FROM podcast_unfollows WHERE user_id = ? AND source = ? AND item_id = ?')
      .get(userId, podcast.source, podcast.id) !== undefined
  );
}

/** Whether a person unfollowed a podcast after `at`, and has not followed it again. */
export function unfollowedSince(db: Db, userId: string, podcast: MediaRef, at: number): boolean {
  return (
    db
      .prepare(
        'SELECT 1 FROM podcast_unfollows WHERE user_id = ? AND source = ? AND item_id = ? AND at > ?',
      )
      .get(userId, podcast.source, podcast.id, at) !== undefined
  );
}

const ClaimRow = z
  .object({
    source: MediaRef.shape.source,
    item_id: z.string(),
    reason: ClaimReason,
    created_at: z.number(),
  })
  .transform((row) => ({
    ref: { source: row.source, id: row.item_id },
    reason: row.reason,
    at: row.created_at,
  }));

/** A person's claims, oldest first. */
export function claimsOf(
  db: Db,
  userId: string,
): { ref: MediaRef; reason: ClaimReason; at: number }[] {
  return z.array(ClaimRow).parse(
    db
      .prepare(
        `SELECT source, item_id, reason, created_at FROM library_claims WHERE user_id = ?
         ORDER BY created_at, source, item_id`,
      )
      .all(userId),
  );
}
