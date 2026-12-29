/**
 * Starts the lyrics backfill on the server's schedule with the Jellyfin API key, as the index job runs. It
 * shares its `Lyrics` with the route, so the two make one lookup per track. It is off when
 * `LYRICS_EVERY_MINUTES` is 0, with no Jellyfin, or with LRCLIB off, since then it would only read again
 * what Jellyfin already gave. Until a whole Jellyfin index pass has run, each run asks nothing; the first
 * such run says so once.
 */
import type { JellyfinClient } from '../adapters/jellyfin/client.js';
import type { LyricsConfig } from '../config.js';
import { type JobLog, scheduleJob } from '../jobs/schedule.js';
import type { Db } from '../store/connection.js';
import { type LyricsJobLog, runLyrics } from './job.js';
import type { Lyrics } from './service.js';

const wait = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms).unref();
  });

/** Starts the backfill; returns the function that stops it, ending a run before its next track. */
export function startLyricsJob(
  config: { lyrics: LyricsConfig; lrclibUrl: string | null },
  deps: { db: Db; jellyfin: JellyfinClient | null; lyrics: Lyrics; log: JobLog & LyricsJobLog },
): () => void {
  const { db, jellyfin, lyrics, log } = deps;
  const { everyMinutes } = config.lyrics;
  if (everyMinutes === 0 || jellyfin === null || config.lrclibUrl === null) return () => undefined;
  let stopped = false;
  let saidWaiting = false;
  const stop = scheduleJob(
    {
      name: 'lyrics',
      everyMs: everyMinutes * 60_000,
      run: async () => {
        const run = await runLyrics({
          db,
          lyrics,
          jellyfin,
          sleep: wait,
          log,
          stopped: () => stopped,
        });
        if (run.waiting && !saidWaiting) {
          saidWaiting = true;
          log.info({ job: 'lyrics' }, 'lyrics waiting on a whole Jellyfin index pass');
        }
      },
    },
    log,
  );
  return () => {
    stopped = true;
    stop();
  };
}
