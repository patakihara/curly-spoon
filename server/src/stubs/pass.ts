/**
 * One pass of the stubs, in the old reconciler's order:
 *
 * 1. with hydration paused, stub what is new (job.ts), then have files that changed size probed
 *    again (drift.ts);
 * 2. hydration going again, fill in what Audiobookshelf does not know (backfill.ts);
 * 3. return files whole for 7 days to stubs (sweep.ts), then fill those people are about to reach
 *    (prefetch.ts), after it so that none of them is freed again. Both need everyone's progress: when
 *    it cannot be read, neither happens.
 *
 * A pass for one show, just subscribed to, does the stubbing and the filling in alone. A dry run says
 * what a pass would do and changes nothing, on disk or in Audiobookshelf.
 */
import { existsSync } from 'node:fs';
import { open } from 'node:fs/promises';
import type { ListenerProgress } from '../adapters/audiobookshelf/provision.js';
import { type FillAbs, fillEpisodes } from './backfill.js';
import { drifted, type HeldShow, rescanDrifted } from './drift.js';
import { type DehydrateOutcome, isStub } from './format.js';
import { type JobAbs, type JobOptions, type JobResult, localPath, runStubJob } from './job.js';
import { describe } from './logs.js';
import { upcoming } from './prefetch.js';
import { type DueFile, dueFiles } from './sweep.js';

export interface PassAbs extends JobAbs, FillAbs {
  listenerProgress(): Promise<ListenerProgress[]>;
}

export interface PassOptions extends Omit<JobOptions, 'abs' | 'whilePaused'> {
  readonly abs: PassAbs;
  readonly stuckFile: string;
  /** Returns one due file to a stub, in the process that hydrates; null when there is none. */
  readonly dehydrate: ((file: DueFile) => Promise<DehydrateOutcome>) | null;
  /** Reads a stub's first byte, which waits until it is filled. */
  readonly readFirst?: (path: string) => Promise<void>;
}

export interface PassResult {
  job: JobResult;
  drifted: number;
  filled: number;
  dehydrated: number;
  prefetched: number;
}

async function readFirstByte(path: string): Promise<void> {
  const file = await open(path, 'r');
  try {
    await file.read(Buffer.alloc(1), 0, 1, 0);
  } finally {
    await file.close();
  }
}

export async function runPass(
  options: PassOptions,
  { onlyItem }: { onlyItem?: string | undefined } = {},
): Promise<PassResult> {
  const { log, dryRun = false } = options;
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? ((ms) => new Promise<void>((done) => setTimeout(done, ms)));
  const local = localPath(options);
  const result = { drifted: 0, filled: 0, dehydrated: 0, prefetched: 0 };
  const abs: PassAbs = dryRun
    ? {
        podcastShows: () => options.abs.podcastShows(),
        showEpisodes: (id) => options.abs.showEpisodes(id),
        listenerProgress: () => options.abs.listenerProgress(),
        scanItem: async () => {},
        fillEpisode: async () => {},
      }
    : options.abs;

  /** Every show, with its episodes as Audiobookshelf holds them now; one it cannot read is left out. */
  const heldShows = async (): Promise<(HeldShow & { folder: string })[]> => {
    const shows: (HeldShow & { folder: string })[] = [];
    for (const { id, title, path } of await abs.podcastShows()) {
      const folder = local(path);
      if (folder === null || !existsSync(folder)) continue;
      const name = title ?? id;
      try {
        shows.push({ id, name, folder, episodes: await abs.showEpisodes(id) });
      } catch (error) {
        log(`stubs job: ${name}: its episodes could not be read: ${describe(error)}`);
      }
    }
    return shows;
  };
  /** One step's failure leaves the ones after it running. */
  const step = async (what: string, work: () => Promise<void>) => {
    try {
      await work();
    } catch (error) {
      log(`stubs job: ${what} failed: ${describe(error)}`);
    }
  };

  const job = await runStubJob(
    {
      ...options,
      abs,
      whilePaused: async ({ scanned }, pause) => {
        if (onlyItem !== undefined) return;
        const shows = await heldShows();
        if (dryRun) {
          for (const { episodes } of shows) result.drifted += drifted(episodes, local).size;
          return;
        }
        result.drifted = await rescanDrifted(shows, scanned, {
          abs,
          local,
          pause,
          stuckFile: options.stuckFile,
          sleep,
          now,
          log,
        });
      },
    },
    onlyItem === undefined ? {} : { onlyItem },
  );

  await step('filling in', async () => {
    result.filled = await fillEpisodes(job.read, { abs, log });
  });

  if (onlyItem === undefined) {
    await step('the sweep and the prefetch', async () => {
      const progress = await abs.listenerProgress();
      const shows = await heldShows();
      const { dehydrate } = options;
      for (const file of dueFiles(shows, progress, local, now())) {
        if (dryRun) {
          result.dehydrated += 1;
          continue;
        }
        if (dehydrate === null) break;
        try {
          const outcome = await dehydrate(file);
          if (outcome === 'dehydrated') result.dehydrated += 1;
          else log(`stubs job: ${file.path}: stays whole: ${outcome}`);
        } catch (error) {
          log(`stubs job: ${file.path}: could not return to a stub: ${describe(error)}`);
        }
      }
      for (const absPath of upcoming(shows, progress, now())) {
        const path = local(absPath);
        if (path === null || !existsSync(path) || !isStub(path)) continue;
        try {
          if (!dryRun) await (options.readFirst ?? readFirstByte)(path);
          if (!dryRun && isStub(path)) {
            log(`stubs job: ${path}: is next for somebody, and could not be filled`);
          } else result.prefetched += 1;
        } catch (error) {
          log(`stubs job: ${path}: could not be read ahead: ${describe(error)}`);
        }
      }
    });
  }
  log(
    `stubs job: ${dryRun ? 'dry run, nothing changed: ' : ''}${result.drifted} changed size, ` +
      `${result.filled} filled in, ${result.dehydrated} back to stubs, ${result.prefetched} read ahead`,
  );
  return { job, ...result };
}
