/**
 * The household podcast a podcast request names, if the index holds it: by its iTunes id, or by its
 * feed address with the scheme, the host's case and a trailing slash ignored, or by the YouTube channel
 * its feed is of.
 */
import type { MediaRef, RequestIds } from '@auralis/schema';
import type { Db } from '../store/connection.js';
import { channelOfFeed } from '../libraryIndex/channelFeed.js';

/** A feed address as compared: host and path without a trailing slash, and the query. */
export function feedKey(address: string): string | null {
  try {
    const url = new URL(address);
    return `${url.host}${url.pathname.replace(/\/+$/, '')}${url.search}`;
  } catch {
    return null;
  }
}

/** The household's podcasts, each found by what a request names it by. Read once for all that are to be found. */
export function heldPodcasts(db: Db): (ids: RequestIds) => MediaRef | null {
  const rows = db
    .prepare(
      `SELECT i.source, i.upstream_id, x.scheme, x.value FROM index_ids x
       JOIN index_items i ON i.source = x.source AND i.upstream_id = x.upstream_id
       WHERE i.kind = 'podcast' AND x.scheme IN ('itunes_id', 'feed_url')
       ORDER BY i.source, i.upstream_id`,
    )
    .all() as { source: MediaRef['source']; upstream_id: string; scheme: string; value: string }[];
  const held = new Map<string, MediaRef>();
  const add = (by: string, name: string | null, ref: MediaRef) => {
    const key = `${by} ${name}`;
    if (name !== null && !held.has(key)) held.set(key, ref);
  };
  for (const { source, upstream_id: id, scheme, value } of rows) {
    const ref = { source, id };
    if (scheme === 'itunes_id') add('itunes', value, ref);
    else {
      add('feed', feedKey(value), ref);
      add('channel', channelOfFeed(value), ref);
    }
  }
  return ({ itunesId, feedUrl, youtubeChannelId }) =>
    held.get(`itunes ${itunesId}`) ??
    held.get(`feed ${feedUrl === undefined ? undefined : feedKey(feedUrl)}`) ??
    held.get(`channel ${youtubeChannelId}`) ??
    null;
}

export const heldPodcast = (db: Db, ids: RequestIds): MediaRef | null => heldPodcasts(db)(ids);
