/**
 * Files whose size on disk is none of those Audiobookshelf knows for them, ported from the old
 * reconciler (`get_size_drifted_files`). A host that puts adverts in afresh serves another length
 * each time, so a hydrated file is often longer or shorter than the stub Audiobookshelf probed. It
 * does not notice a change inside a file, so the episode would keep the stub's length and never
 * finish. A scan of the show puts it right. Only sizes are read, so nothing hydrates.
 */
import { readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import type { HeldEpisode } from '../adapters/audiobookshelf/provision.js';
import { describe } from './logs.js';

/** How long a pass waits for Audiobookshelf to probe the files again, and how often it looks. */
export const RESCAN_TIMEOUT_MS = 15 * 60 * 1000;
export const RESCAN_POLL_MS = 15_000;

/** A show's episodes, as Audiobookshelf holds them. */
export interface HeldShow {
  readonly id: string;
  readonly name: string;
  readonly episodes: readonly HeldEpisode[];
}

/**
 * The drifted files among the episodes, by the path this process sees, with their size on disk.
 * Audiobookshelf can hold one file as several episodes, and a scan mends only one of them, so a
 * size any of them has counts.
 */
export function drifted(
  episodes: readonly HeldEpisode[],
  local: (absPath: string) => string | null,
): Map<string, number> {
  const known = new Map<string, Set<number>>();
  for (const { path, size } of episodes) {
    const here = path === null || size === null ? null : local(path);
    if (here === null) continue;
    known.set(here, (known.get(here) ?? new Set()).add(size!));
  }
  const found = new Map<string, number>();
  for (const [path, sizes] of known) {
    const now = statSync(path, { throwIfNoEntry: false })?.size;
    if (now !== undefined && !sizes.has(now)) found.set(path, now);
  }
  return found;
}

/** The files a scan did not mend, by the size they had: left alone until it changes. */
function readStuck(file: string): Record<string, unknown> {
  try {
    const read: unknown = JSON.parse(readFileSync(file, 'utf8'));
    return typeof read === 'object' && read !== null ? { ...read } : {};
  } catch {
    return {};
  }
}

export interface RescanOptions {
  readonly abs: {
    showEpisodes(itemId: string): Promise<HeldEpisode[]>;
    scanItem(itemId: string): Promise<void>;
  };
  readonly local: (absPath: string) => string | null;
  /** Holds hydration back, or keeps holding it: a late probe of a stub would download it. */
  readonly pause: () => void;
  /** Where the files a scan did not mend are kept, `/control/drift-stuck.json`. */
  readonly stuckFile: string;
  readonly sleep: (ms: number) => Promise<void>;
  readonly now: () => number;
  readonly log: (line: string) => void;
}

/**
 * Scans each show holding a drifted file, unless this pass has `scanned` it already, then waits until
 * Audiobookshelf knows every one's size. Those still unknown after 15 minutes are noted, so that one
 * file it will not probe cannot hold hydration back every hour. Answers how many files had drifted.
 */
export async function rescanDrifted(
  shows: readonly HeldShow[],
  scanned: readonly string[],
  options: RescanOptions,
): Promise<number> {
  const { abs, local, pause, log } = options;
  const stuck = readStuck(options.stuckFile);
  const waiting = new Map<string, Map<string, number>>();
  let count = 0;
  for (const { id, name, episodes } of shows) {
    const files = drifted(episodes, local);
    for (const [path, size] of files) if (stuck[path] === size) files.delete(path);
    if (files.size === 0) continue;
    if (!scanned.includes(id)) {
      log(`stubs job: ${name}: ${files.size} files changed size since they were probed, scanning`);
      try {
        pause();
        await abs.scanItem(id);
      } catch (error) {
        log(`stubs job: ${name}: the scan could not be asked for: ${describe(error)}`);
        continue;
      }
    }
    waiting.set(id, files);
    count += files.size;
  }

  const deadline = options.now() + RESCAN_TIMEOUT_MS;
  for (;;) {
    for (const [id, files] of waiting) {
      try {
        const left = drifted(await abs.showEpisodes(id), local);
        for (const path of files.keys()) {
          const size = left.get(path);
          if (size === undefined) files.delete(path);
          else files.set(path, size);
        }
      } catch (error) {
        log(`stubs job: a show being scanned could not be read: ${describe(error)}`);
      }
      if (files.size === 0) waiting.delete(id);
    }
    if (waiting.size === 0) return count;
    if (options.now() > deadline) break;
    pause();
    await options.sleep(RESCAN_POLL_MS);
  }

  const left = [...waiting.values()].flatMap((files) => [...files]);
  log(`stubs job: ${left.length} files still not probed, left alone until their size changes`);
  writeFileSync(
    `${options.stuckFile}.tmp`,
    `${JSON.stringify({ ...stuck, ...Object.fromEntries(left) }, null, 1)}\n`,
  );
  renameSync(`${options.stuckFile}.tmp`, options.stuckFile);
  return count;
}
