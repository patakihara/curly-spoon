/**
 * The covers job: looks for a cover for each of the library's albums Jellyfin has none for, one at a time,
 * and keeps it (kept.ts). An album nothing is found for is looked for again after a month, or once its tags
 * change. Nothing waits on it.
 */
import { type JobLog, scheduleJob } from '../jobs/schedule.js';
import type { Db } from '../store/connection.js';
import { type CoverSources, findCover } from './find.js';
import { keepCover, toCover } from './kept.js';

/** Often, as MusicBrainz is often too busy to answer; a run with nothing left to ask costs one query. */
const EVERY_MS = 15 * 60_000;
/** How long an album waits after asking for it failed: till the next run, mostly as MusicBrainz was busy. */
const FAILED_MS = 10 * 60_000;
const ASK_AGAIN_MS = 30 * 24 * 60 * 60_000;
/** A run stops once this many albums in a row fail: the service is away, not the albums. */
const MOST_FAILED = 3;

export interface CoversJobDeps extends CoverSources {
  db: Db;
  now: () => number;
  log: JobLog;
  stopped: () => boolean;
}

export async function runCovers({ db, now, log, stopped, ...sources }: CoversJobDeps) {
  let failed = 0;
  const due = toCover(db, { since: now() - ASK_AGAIN_MS, failedSince: now() - FAILED_MS });
  for (const album of due) {
    if (stopped() || failed === MOST_FAILED) return;
    try {
      const cover = await findCover(sources, album);
      if (stopped()) return;
      keepCover(db, album, cover, now());
      failed = 0;
    } catch (err) {
      if (stopped()) return;
      failed += 1;
      keepCover(db, album, 'failed', now());
      log.error({ job: 'covers', album: album.id, err }, "an album's cover could not be asked for");
    }
  }
}

/** Starts the job; returns what stops it. Off without MusicBrainz or the Cover Art Archive. */
export function startCoversJob(deps: {
  db: Db;
  musicBrainz: CoverSources['musicBrainz'] | null;
  coverArt: CoverSources['coverArt'] | null;
  log: JobLog;
}): () => void {
  const { db, musicBrainz, coverArt, log } = deps;
  if (musicBrainz === null || coverArt === null) return () => undefined;
  let stopped = false;
  const run = () =>
    runCovers({ db, musicBrainz, coverArt, log, now: Date.now, stopped: () => stopped });
  const stop = scheduleJob({ name: 'covers', everyMs: EVERY_MS, run }, log);
  return () => {
    stopped = true;
    stop();
  };
}
