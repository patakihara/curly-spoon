/**
 * Which shows and episodes come from YouTube: a show whose feed is a channel's (`address.ts`), and
 * every episode of one. The library index holds each show's feed address, so nothing else is kept.
 */
import type { MediaRef } from '@auralis/schema';
import { topLevelOf } from '../libraryIndex/store.js';
import type { Db } from '../store/connection.js';
import { channelOfFeed } from './address.js';

/** The channel an indexed show, or the show of an indexed episode, is; null for anything else. */
export function channelOfItem(db: Db, ref: MediaRef): string | null {
  if (ref.source !== 'abs') return null;
  const show = topLevelOf(db, ref);
  const feed = db
    .prepare(
      `SELECT value FROM index_ids WHERE source = ? AND upstream_id = ? AND scheme = 'feed_url'`,
    )
    .pluck()
    .get(show.source, show.id) as string | undefined;
  return feed === undefined ? null : channelOfFeed(feed);
}

/** `{ youtube: true }` for a show or an episode from YouTube, to spread into its row; else nothing. */
export const youtubeFlag = (db: Db, ref: MediaRef): { youtube?: true } =>
  channelOfItem(db, ref) === null ? {} : { youtube: true };

/**
 * A channel at least one person follows, its show, and how many episodes of it the index has read from
 * Audiobookshelf.
 */
export interface FollowedChannel {
  channelId: string;
  showId: string;
  indexed: number;
}

export function followedChannels(db: Db): FollowedChannel[] {
  const rows = db
    .prepare(
      `SELECT x.value AS feed, x.upstream_id AS showId,
         (SELECT COUNT(*) FROM index_items e
          WHERE e.source = x.source AND e.parent_id = x.upstream_id
            AND e.upstream_id NOT LIKE 'youtube-%') AS indexed
       FROM index_ids x
       WHERE x.source = 'abs' AND x.scheme = 'feed_url' AND x.value LIKE '%/feeds/youtube/UC%'
         AND EXISTS (SELECT 1 FROM library_claims c
                     WHERE c.source = x.source AND c.item_id = x.upstream_id)
       ORDER BY x.upstream_id`,
    )
    .all() as { feed: string; showId: string; indexed: number }[];
  return rows.flatMap(({ feed, ...row }) => {
    const channelId = channelOfFeed(feed);
    return channelId === null ? [] : [{ channelId, ...row }];
  });
}
