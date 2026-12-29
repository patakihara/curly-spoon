/**
 * Starts the index job on the server's schedule, as Auralis itself: with the
 * listen-only Audiobookshelf key and the Jellyfin API key; shows' public feeds are read with no
 * key. Off when `INDEX_EVERY_MINUTES` is 0 or neither upstream has a key for it.
 */
import type { AbsClient } from '../adapters/audiobookshelf/client.js';
import type { Feed } from '../adapters/feed/client.js';
import type { JellyfinClient } from '../adapters/jellyfin/client.js';
import type { IndexConfig } from '../config.js';
import { type JobLog, scheduleJob } from '../jobs/schedule.js';
import type { Db } from '../store/connection.js';
import { runIndex } from './job.js';

export function startIndexJob(
  config: { index: IndexConfig },
  deps: {
    db: Db;
    abs: AbsClient | null;
    jellyfin: JellyfinClient | null;
    /** Reads a show's public feed. */
    feeds: (url: string) => Promise<Feed>;
    log: JobLog;
  },
): () => void {
  const { db, abs, jellyfin, feeds, log } = deps;
  const { everyMinutes } = config.index;
  if (everyMinutes === 0 || (abs === null && jellyfin === null)) return () => undefined;
  return scheduleJob(
    {
      name: 'index',
      everyMs: everyMinutes * 60_000,
      run: async () => {
        const result = await runIndex({
          db,
          feeds,
          ...(abs === null ? {} : { abs }),
          ...(jellyfin === null ? {} : { jellyfin }),
        });
        for (const [source, { differs }] of Object.entries(result)) {
          if (differs !== null) {
            log.error({ source, held: differs }, 'the library index differs from its source');
          }
        }
        const failed = Object.entries(result).filter(([, r]) => r.error !== null);
        if (failed.length > 0) {
          throw new Error(failed.map(([source, r]) => `${source}: ${r.error}`).join('; '));
        }
      },
    },
    log,
  );
}
