/**
 * The chapters job: asks Audible for the chapters of each book the index holds, once for its files. A
 * book it has none for is asked about again after a month, and one whose chapters would move while a
 * queue holds it at the next run. Nothing waits on it: a book shows its files' own chapters till then.
 */
import { setTimeout as delay } from 'node:timers/promises';
import type { AbsClient } from '../adapters/audiobookshelf/client.js';
import type { AudibleClient } from '../adapters/audible/client.js';
import type { ChaptersConfig } from '../config.js';
import { type JobLog, scheduleJob } from '../jobs/schedule.js';
import { topLevelOfKind } from '../libraryIndex/store.js';
import type { Db } from '../store/connection.js';
import { findChapters } from './find.js';
import { askedAbout, keepChapters } from './kept.js';

/** How long to leave Audible alone after each call. */
const GAP_MS = 1_000;
const ASK_AGAIN_MS = 30 * 24 * 60 * 60_000;
/** A run stops once this many books in a row fail: the service is away, not the books. */
const MOST_FAILED = 3;

export interface ChaptersJobDeps {
  db: Db;
  abs: Pick<AbsClient, 'getBookDetail'>;
  audible: Pick<AudibleClient, 'search' | 'chapters'>;
  now: () => number;
  sleep: (ms: number) => Promise<unknown>;
  log: JobLog;
  stopped?: () => boolean;
}

export async function runChapters(deps: ChaptersJobDeps): Promise<void> {
  const { db, abs, audible, now, sleep, log } = deps;
  let failed = 0;
  for (const row of topLevelOfKind(db, 'book')) {
    if (deps.stopped?.() === true || failed === MOST_FAILED) return;
    try {
      const book = await abs.getBookDetail(row.id);
      const asked = askedAbout(db, row.id, book);
      if (book.duration === 0 || asked?.found === true) continue;
      if (asked !== null && now() - asked.at < ASK_AGAIN_MS) continue;
      const pause = () => sleep(GAP_MS);
      const found = await findChapters(
        audible,
        { ...book, asin: row.ids['asin'] ?? null },
        async () => void (await pause()),
      );
      if (deps.stopped?.() === true) return;
      keepChapters(db, row.id, book, found?.chapters ?? null, now());
      failed = 0;
      await pause();
    } catch (err) {
      failed += 1;
      log.error({ job: 'chapters', book: row.id, err }, "a book's chapters could not be asked for");
    }
  }
}

/** Starts the job; returns what stops it. Off without a key for the library or with no Audible. */
export function startChaptersJob(
  config: { chapters: ChaptersConfig },
  deps: {
    db: Db;
    abs: Pick<AbsClient, 'getBookDetail'> | null;
    audible: Pick<AudibleClient, 'search' | 'chapters'> | null;
    log: JobLog;
  },
): () => void {
  const { db, abs, audible, log } = deps;
  const { everyMinutes } = config.chapters;
  if (everyMinutes === 0 || abs === null || audible === null) return () => undefined;
  let stopped = false;
  const stop = scheduleJob(
    {
      name: 'chapters',
      everyMs: everyMinutes * 60_000,
      run: () =>
        runChapters({
          db,
          abs,
          audible,
          log,
          now: Date.now,
          sleep: (ms) => delay(ms, undefined, { ref: false }),
          stopped: () => stopped,
        }),
    },
    log,
  );
  return () => {
    stopped = true;
    stop();
  };
}
