/**
 * One pass of the stubs, in the old reconciler's order:
 *
 * 1. with hydration paused, stub what is new (job.ts), then have files that changed size probed
 *    again (drift.ts);
 * 2. hydration going again, fill in what Audiobookshelf does not know (backfill.ts);
 * 3. return files whole for 7 days to stubs (sweep.ts), then fill those people are about to reach
 *    (prefetch.ts), none of which is freed first. Both need everyone's progress: when it cannot be
 *    read, neither happens; nor does either while hydration is off (`passive`).
 *
 * A pass for one podcast, just subscribed to, does the stubbing and the filling in alone. A dry run says
 * what a pass would do and changes nothing, on disk or in Audiobookshelf.
 */
import { existsSync, statfsSync, statSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { z } from 'zod';
import type { ListenerProgress } from '../adapters/audiobookshelf/provision.js';
import { type FillAbs, fillEpisodes } from './backfill.js';
import { readNotes, writeNotes } from './controlFile.js';
import { drifted, type HeldPodcast, rescanDrifted } from './drift.js';
import { dehydrateIfDue, type DehydrateOutcome, isStub } from './format.js';
import { type JobAbs, type JobOptions, type JobResult, localPath, runStubJob } from './job.js';
import { describe } from './logs.js';
import { upcoming } from './prefetch.js';
import { type DueFile, dueFiles, samePath } from './sweep.js';

export interface PassAbs extends JobAbs, FillAbs {
  listenerProgress(): Promise<ListenerProgress[]>;
}

export interface PassOptions extends Omit<JobOptions, 'abs' | 'whilePaused'> {
  readonly abs: PassAbs;
  readonly stuckFile: string;
  /** Which files could not be read ahead, how often and when last: `/control/prefetch-failed.json`. */
  readonly failedFile: string;
  /** Nothing is hydrated (`STUBS_MODE=passive`), so nothing is freed or read ahead. */
  readonly passive?: boolean;
  /** Free bytes on the media disk. */
  readonly freeSpace?: () => number;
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

/** Reading ahead leaves this much of the media disk free. */
export const KEEP_FREE_BYTES = 10 * 1024 ** 3;
const HOUR_MS = 3600 * 1000;
const MOST_WAIT_MS = 7 * 24 * HOUR_MS;

/** How long one is left after so many failures in a row: 2 hours, doubling, to a week. */
export const retryAfterMs = (failures: number): number =>
  Math.min(MOST_WAIT_MS, HOUR_MS * 2 ** Math.min(failures, 10));

const Failed = z.object({ times: z.number().int().positive(), at: z.number() });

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
        stubbedPodcasts: () => options.abs.stubbedPodcasts(),
        podcastEpisodes: (id) => options.abs.podcastEpisodes(id),
        listenerProgress: () => options.abs.listenerProgress(),
        scanItem: async () => {},
        fillEpisode: async () => {},
      }
    : options.abs;

  /** Every podcast, with its episodes as Audiobookshelf holds them now; one it cannot read is left out. */
  const heldPodcasts = async (): Promise<(HeldPodcast & { folder: string })[]> => {
    const podcasts: (HeldPodcast & { folder: string })[] = [];
    for (const { id, title, path } of await abs.stubbedPodcasts()) {
      const folder = local(path);
      if (folder === null || !existsSync(folder)) continue;
      const name = title ?? id;
      try {
        podcasts.push({ id, name, folder, episodes: await abs.podcastEpisodes(id) });
      } catch (error) {
        log(`stubs job: ${name}: its episodes could not be read: ${describe(error)}`);
      }
    }
    return podcasts;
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
        const podcasts = await heldPodcasts();
        if (dryRun) {
          for (const { episodes } of podcasts) result.drifted += drifted(episodes, local).size;
          return;
        }
        result.drifted = await rescanDrifted(podcasts, scanned, {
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

  const freeSpace =
    options.freeSpace ??
    (() => {
      const { bavail, bsize } = statfsSync(options.mediaRoot);
      return bavail * bsize;
    });
  const sweep = async (due: readonly DueFile[]) => {
    for (const file of due) {
      if (!dryRun && options.dehydrate === null) return;
      try {
        const outcome = dryRun
          ? await dehydrateIfDue(file.path, { now: now(), progress: file.progress, dryRun })
          : await options.dehydrate!(file);
        if (outcome === 'dehydrated') {
          result.dehydrated += 1;
          if (dryRun) log(`stubs job: ${file.path}: would return to a stub`);
        } else log(`stubs job: ${file.path}: stays whole: ${outcome}`);
      } catch (error) {
        log(`stubs job: ${file.path}: could not return to a stub: ${describe(error)}`);
      }
    }
  };
  const readAhead = async (paths: readonly string[]) => {
    const before = readNotes(options.failedFile);
    const failed: Record<string, unknown> = {};
    let isFull = false;
    for (const path of paths) {
      if (!existsSync(path) || !isStub(path)) continue;
      const last = Failed.safeParse(before[path]).data;
      if (last !== undefined && (isFull || now() - last.at < retryAfterMs(last.times))) {
        failed[path] = last;
        continue;
      }
      if (isFull) continue;
      if (freeSpace() - statSync(path).size < KEEP_FREE_BYTES) {
        log('stubs job: the media disk is nearly full, so nothing more is read ahead');
        isFull = true;
        if (last !== undefined) failed[path] = last;
        continue;
      }
      if (dryRun) {
        result.prefetched += 1;
        continue;
      }
      let why = 'it is still a stub';
      try {
        await (options.readFirst ?? readFirstByte)(path);
      } catch (error) {
        why = describe(error);
      }
      if (!isStub(path)) result.prefetched += 1;
      else {
        const times = (last?.times ?? 0) + 1;
        failed[path] = { times, at: now() };
        log(
          `stubs job: ${path}: could not be read ahead, tried again in ` +
            `${retryAfterMs(times) / HOUR_MS} h: ${why}`,
        );
      }
    }
    // Only those still next for somebody are remembered.
    const isChanged = JSON.stringify(failed) !== JSON.stringify(before);
    if (!dryRun && isChanged) writeNotes(options.failedFile, failed);
  };

  if (onlyItem === undefined && options.passive !== true) {
    await step('the sweep and reading ahead', async () => {
      const progress = await abs.listenerProgress();
      const podcasts = await heldPodcasts();
      const next = upcoming(podcasts, progress, now()).flatMap((path) => local(path) ?? []);
      await sweep(dueFiles(podcasts, progress, local, now(), new Set(next.map(samePath))));
      await readAhead(next);
    });
  }
  log(
    `stubs job: ${dryRun ? 'dry run, nothing changed: ' : ''}${result.drifted} changed size, ` +
      `${result.filled} filled in, ${result.dehydrated} back to stubs, ${result.prefetched} read ahead`,
  );
  return { job, ...result };
}
