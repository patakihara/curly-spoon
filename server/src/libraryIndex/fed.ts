/**
 * New episodes of the household's podcasts, read from each show's own feed, so they show and play before
 * Audiobookshelf has a file of them (`awaited.ts`). Only a feed's start is read, which holds the newest, as
 * a whole one may take this process a moment; the index reads it whole when it reads the show. A YouTube
 * channel's videos are read elsewhere (`youtube/channels.ts`).
 */
import { audioType } from '../adapters/feed/audio.js';
import type { Feed } from '../adapters/feed/client.js';
import { readEpisodes } from '../adapters/feed/episodes.js';
import type { FeedFetch } from '../adapters/http/publicFetch.js';
import type { ServerJob } from '../jobs/schedule.js';
import { forgetAwaitedEpisodes } from '../store/awaitedEpisodes.js';
import type { Db } from '../store/connection.js';
import { type FedEpisode, showAwaited } from './awaited.js';
import { channelOfFeed } from './channelFeed.js';
import { emptyCounts } from './store.js';

const READ_EVERY_MS = 20 * 60_000;
const FEED_MS = 15_000;

/** A feed's episodes that play here, each once. */
export function fedEpisodes({ episodes }: Feed): FedEpisode[] {
  return episodes.flatMap((episode) => {
    const { title, description, publishedAt, enclosureUrl: audioUrl } = episode;
    const mime = audioUrl === null ? null : audioType(null, episode.enclosureType, audioUrl);
    if (audioUrl === null || mime === null || title === '') return [];
    const guid = episode.guid ?? audioUrl;
    return [
      { guid, title, description, publishedAt, duration: episode.duration || null, audioUrl, mime },
    ];
  });
}

const followedFeeds = (db: Db) =>
  db
    .prepare(
      `SELECT x.upstream_id AS showId, x.value AS url FROM index_ids x
       WHERE x.source = 'abs' AND x.scheme = 'feed_url'
         AND EXISTS (SELECT 1 FROM library_claims c
                     WHERE c.source = x.source AND c.item_id = x.upstream_id)`,
    )
    .all() as { showId: string; url: string }[];

export function newEpisodesJob(deps: {
  db: Db;
  feed: FeedFetch;
  now: () => number;
  log: { warn(detail: object, message: string): void };
}): ServerJob {
  const { db, feed, now, log } = deps;
  return {
    name: 'new-episodes',
    everyMs: READ_EVERY_MS,
    run: async (ending) => {
      forgetAwaitedEpisodes(db);
      for (const { showId, url } of followedFeeds(db)) {
        if (ending.aborted) return;
        if (channelOfFeed(url) !== null) continue;
        try {
          const { episodes } = await readEpisodes(feed, url, FEED_MS);
          const fed = episodes.flatMap((episode): FedEpisode[] => {
            const mime = audioType(null, episode.mime, episode.audioUrl);
            return mime === null ? [] : [{ ...episode, mime }];
          });
          showAwaited(db, showId, now(), emptyCounts(), fed);
        } catch (err) {
          // Never its address, which may be a person's own.
          const why = err instanceof Error ? err.message : 'unknown';
          log.warn({ showId, err: why }, 'a podcast’s feed could not be read for new episodes');
        }
      }
    },
  };
}
