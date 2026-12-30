/**
 * Whether anybody still uses a book, a podcast or an episode, asked before it, or the chapters it is queued by,
 * goes for good. Each way to use one is written here once, and whoever asks names those that count for it, so
 * a table that comes to hold what people keep (`refs.ts` lists them all) is added here for everyone.
 */
import type { Db } from './connection.js';

/** Each says whether any of the `item`s is used so. */
const USES = {
  /** In a queue. */
  queued: `SELECT 1 FROM queue_items WHERE source = 'abs' AND upstream_id IN item`,
  /** In a queue as one of its chapters. */
  queuedByChapter: `SELECT 1 FROM queue_items
    WHERE source = 'abs' AND upstream_id IN item AND chapter IS NOT NULL`,
  /** What a queue goes on with, such as a radio's seed. */
  going: `SELECT 1 FROM queue_going WHERE source = 'abs' AND upstream_id IN item`,
  /** Picked by autoplay, or what its picks follow. */
  picked: `SELECT 1 FROM autoplay_picks WHERE (source = 'abs' AND upstream_id IN item)
    OR (after_source = 'abs' AND after_upstream_id IN item)`,
  pickedByChapter: `SELECT 1 FROM autoplay_picks
    WHERE (source = 'abs' AND upstream_id IN item AND chapter IS NOT NULL)
      OR (after_source = 'abs' AND after_upstream_id IN item AND after_chapter IS NOT NULL)`,
  /** In what a radio of an episode is to play, or has played. */
  onRadio: `SELECT 1 FROM listening_sessions s, item WHERE instr(s.spoken_radio, item.id) > 0`,
  /** On a list. A person's own digest leaves out a podcast they unfollowed. */
  listed: `SELECT 1 FROM list_items i JOIN lists l ON l.id = i.list_id
    WHERE i.source = 'abs' AND i.upstream_id IN item AND NOT (l.kind = 'digest' AND EXISTS (
      SELECT 1 FROM podcast_unfollows u
        WHERE u.user_id = l.user_id AND u.source = 'abs' AND u.item_id = i.upstream_id))`,
  /** Auralis holds somebody's place in it. */
  placed: `SELECT 1 FROM held_progress WHERE source = 'abs' AND item_id IN item`,
} as const;

export type Use = keyof typeof USES;

/** Whether any of the Audiobookshelf items `ids` is used in one of the ways `uses` names. */
export function isInUse(db: Db, ids: readonly string[], uses: readonly Use[]): boolean {
  const any = uses.map((use) => `EXISTS (${USES[use]})`).join(' OR ');
  return (
    db
      .prepare(`WITH item AS (SELECT value AS id FROM json_each(?)) SELECT 1 WHERE ${any}`)
      .get(JSON.stringify(ids)) !== undefined
  );
}
