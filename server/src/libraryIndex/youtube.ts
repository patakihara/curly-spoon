/**
 * Which podcasts and episodes come from YouTube: a podcast whose feed is a channel's (`channelFeed.ts`), and
 * every episode of one. The library index holds each podcast's feed address, so nothing else is kept.
 */
import type { MediaRef } from '@auralis/schema';
import { topLevelOf } from './store.js';
import type { Db } from '../store/connection.js';
import { channelOfFeed } from './channelFeed.js';

/** The channel an indexed podcast, or the podcast of an indexed episode, is; null for anything else. */
export function channelOfItem(db: Db, ref: MediaRef): string | null {
  if (ref.source !== 'abs') return null;
  const podcast = topLevelOf(db, ref);
  const feed = db
    .prepare(
      `SELECT value FROM index_ids WHERE source = ? AND upstream_id = ? AND scheme = 'feed_url'`,
    )
    .pluck()
    .get(podcast.source, podcast.id) as string | undefined;
  return feed === undefined ? null : channelOfFeed(feed);
}

/**
 * A channel at least one person follows, its podcast, and how many episodes of it the index has read from
 * Audiobookshelf.
 */
export interface FollowedChannel {
  channelId: string;
  podcastId: string;
  indexed: number;
}

export function followedChannels(db: Db): FollowedChannel[] {
  const rows = db
    .prepare(
      `SELECT x.value AS feed, x.upstream_id AS podcastId,
         (SELECT COUNT(*) FROM index_items e
          WHERE e.source = x.source AND e.parent_id = x.upstream_id
            AND e.upstream_id NOT LIKE 'youtube-%') AS indexed
       FROM index_ids x
       WHERE x.source = 'abs' AND x.scheme = 'feed_url' AND x.value LIKE '%/feeds/youtube/UC%'
         AND EXISTS (SELECT 1 FROM library_claims c
                     WHERE c.source = x.source AND c.item_id = x.upstream_id)
       ORDER BY x.upstream_id`,
    )
    .all() as { feed: string; podcastId: string; indexed: number }[];
  return rows.flatMap(({ feed, ...row }) => {
    const channelId = channelOfFeed(feed);
    return channelId === null ? [] : [{ channelId, ...row }];
  });
}
