/**
 * The hourly stubbing pass, ported from the old podcast-stubs reconciler (stub_reconcile.py): for
 * each podcast in Audiobookshelf, a followed YouTube channel's included, read the feed and, oldest
 * episode first,
 *
 * - write a stub for an enclosure with no file (format.ts `writeStub`);
 * - adopt a whole file that carries no stub attributes (`adoptFile`), once nothing has written to it
 *   for 10 minutes and its address, length or date says it is this episode (match.ts): an adopted
 *   file's audio is freed after 7 days and read again from the feed, so a wrong guess would lose it.
 *   On a Patreon feed, or a podcast back from one, it is kept whole for good;
 * - skip a `[TEASER]` or `(TEASER)` item, and remove one still a stub;
 * - on a Patreon feed, or a podcast back from one, skip the items that repeat an episode ABS already
 *   holds (`premiumDuplicates`); one held only as a stub of a Patreon address, on a podcast back from
 *   Patreon, has no audio any more and holds nothing back;
 *
 * then ask ABS to scan each podcast whose folder changed, never the library. An episode's file is
 * found under ABS's own name or the old stubgen's (filename.ts), so nothing is ever stubbed beside
 * a file already there. The pause marker is set before the first write and cleared a minute after
 * the last scan was asked for, since ABS answers at once and probes on its own after: a probe with
 * no marker would download the episode. One podcast's failure leaves the rest running.
 * Nothing logged holds more of an address than its host (logs.ts).
 */
import { existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import type { HeldEpisode, StubbedPodcast } from '../adapters/audiobookshelf/provision.js';
import type { Feed, FeedEpisode } from '../adapters/feed/client.js';
import { episodeFilenames } from './filename.js';
import {
  adoptFile,
  FileTaken,
  isKnown,
  isPatreonAddress,
  isStub,
  type RangeGet,
  readStubState,
  writeStub,
  XATTR,
} from './format.js';
import { getxattr } from './libc.js';
import { describe, hostForLog } from './logs.js';
import { addressBook, byKey, holdsEpisode } from './match.js';
import { processIn } from './oneAtATime.js';
import { isPreviewOf, normTitle, premiumDuplicates, stem } from './premium.js';

/** Titles never stubbed (the household's call: Patreon podcasts post a short teaser of each episode). */
export const TEASER = /[[(]\s*teaser\s*[\])]/i;

/** ABS's watcher waits for 10 s of quiet; a pause every 20 stubs lets each batch through. */
export const WATCHER_FLUSH_EVERY = 20;
export const WATCHER_FLUSH_MS = 15_000;
/** ABS goes on probing new files for up to about 20 s after a scan's answer. */
export const PROBES_SETTLE_MS = 60_000;
/** A file written to this recently may still be coming in. */
export const FILE_SETTLED_MS = 10 * 60 * 1000;

/** What the job asks of Audiobookshelf, through the provisioning key. */
export interface JobAbs {
  stubbedPodcasts(): Promise<StubbedPodcast[]>;
  podcastEpisodes(itemId: string): Promise<HeldEpisode[]>;
  scanItem(itemId: string): Promise<void>;
}

export interface JobOptions {
  readonly abs: JobAbs;
  /** Reads a podcast's feed through the guard (`readNamedFeed` over `feedFetch`). */
  readonly readFeed: (url: string) => Promise<Feed>;
  readonly rangeGet: RangeGet;
  /** The folder ABS names its media by (`/data`), and where this process sees it (`/media`). */
  readonly absRoot: string;
  readonly mediaRoot: string;
  /**
   * Podcasts back on their public feed after a Patreon one, by item id, with the UTC day the public feed
   * came back: it carries copies and previews of the premium episodes ABS holds.
   */
  readonly backFromPatreon?: ReadonlyMap<string, number>;
  /** The pause marker's path (`/control/pause-hydration`). */
  readonly pauseMarker: string;
  readonly log: (line: string) => void;
  readonly sleep?: (ms: number) => Promise<void>;
  /** Epoch milliseconds. */
  readonly now?: () => number;
  /** Runs after the podcasts, before hydration goes on; `pause` holds it back, or keeps holding it. */
  readonly whilePaused?: (result: JobResult, pause: () => void) => Promise<void>;
  /** Counts what would be done, and writes, removes and scans nothing. */
  readonly dryRun?: boolean;
}

/** Where this process sees a path of Audiobookshelf's; null for one outside its media folder. */
export const localPath =
  ({ absRoot, mediaRoot }: Pick<JobOptions, 'absRoot' | 'mediaRoot'>) =>
  (absPath: string): string | null => {
    const root = absRoot.replace(/\/+$/, '');
    if (absPath !== root && !absPath.startsWith(`${root}/`)) return null;
    return join(mediaRoot, absPath.slice(root.length));
  };

export interface JobResult {
  written: number;
  adopted: number;
  removed: number;
  skippedTeaser: number;
  skippedDuplicate: number;
  skippedNoName: number;
  failed: number;
  /** The podcasts scanned, by item id. */
  scanned: string[];
  /** Every podcast whose feed could be read, with the folder this process sees. */
  read: ReadPodcast[];
}

export interface ReadPodcast {
  podcast: StubbedPodcast;
  folder: string;
  episodes: readonly FeedEpisode[];
}

/** Feed items by date, oldest first; undated ones last, in reversed feed order. */
export function oldestFirst(episodes: readonly FeedEpisode[]): FeedEpisode[] {
  const reversed = [...episodes].reverse();
  return reversed
    .map((episode, at) => ({ episode, at }))
    .sort((a, b) => {
      const x = a.episode.publishedAt;
      const y = b.episode.publishedAt;
      if (x === null || y === null) return x === y ? a.at - b.at : x === null ? 1 : -1;
      return x - y || a.at - b.at;
    })
    .map(({ episode }) => episode);
}

/** Runs one pass over every podcast (or the one named), and says what it did. */
export async function runStubJob(
  options: JobOptions,
  { onlyItem }: { onlyItem?: string } = {},
): Promise<JobResult> {
  const sleep = options.sleep ?? ((ms) => new Promise<void>((done) => setTimeout(done, ms)));
  const result: JobResult = {
    written: 0,
    adopted: 0,
    removed: 0,
    skippedTeaser: 0,
    skippedDuplicate: 0,
    skippedNoName: 0,
    failed: 0,
    scanned: [],
    read: [],
  };
  let paused = false;
  const pause = () => {
    if (options.dryRun === true) return;
    mkdirSync(dirname(options.pauseMarker), { recursive: true });
    // The process it belongs to comes first: the sidecar clears a killed pass's (main.ts).
    writeFileSync(options.pauseMarker, `${process.pid} paused hydration for the stubs job\n`);
    if (!paused) options.log('stubs job: hydration paused');
    paused = true;
  };
  const local = localPath(options);

  try {
    const podcasts = (await options.abs.stubbedPodcasts()).filter(
      (podcast) => onlyItem === undefined || podcast.id === onlyItem,
    );
    for (const podcast of podcasts) {
      const name = podcast.title ?? podcast.id;
      if (podcast.feedUrl === null) {
        options.log(`stubs job: ${name}: no feed, skipped`);
        continue;
      }
      const folder = local(podcast.path);
      if (folder === null || !existsSync(folder)) {
        options.log(`stubs job: ${name}: its folder is not under the media root, skipped`);
        continue;
      }
      try {
        const changed = await stubPodcast(podcast, folder, options, result, pause, sleep);
        if (changed && options.dryRun !== true) {
          // Item scans skip files ABS's watcher still holds; it waits 10 s of quiet first.
          await sleep(WATCHER_FLUSH_MS);
          pause();
          await options.abs.scanItem(podcast.id);
          result.scanned.push(podcast.id);
        }
      } catch (error) {
        result.failed += 1;
        options.log(`stubs job: ${name}: failed, the rest carry on: ${describe(error)}`);
      }
    }
    try {
      await options.whilePaused?.(result, pause);
    } catch (error) {
      options.log(`stubs job: looking for files that changed size failed: ${describe(error)}`);
    }
  } finally {
    if (paused) {
      await sleep(PROBES_SETTLE_MS);
      // Another pass may have set its own over it.
      if (processIn(options.pauseMarker) === process.pid) {
        rmSync(options.pauseMarker, { force: true });
        options.log('stubs job: hydration resumed');
      }
    }
  }
  options.log(
    `stubs job: ${result.written} stubbed, ${result.adopted} adopted, ${result.removed} teasers removed, ` +
      `${result.skippedDuplicate} duplicates skipped, ${result.failed} podcasts failed`,
  );
  return result;
}

/** Whether a file is only a stub of a Patreon address, which no longer answers. */
function isDeadStub(path: string): boolean {
  if (!existsSync(path)) return false;
  const state = readStubState(path);
  return (
    state.kind === 'stub' && isPatreonAddress(state.url) && getxattr(path, XATTR.keep) === null
  );
}

const isPreviewByTitle = (item: FeedEpisode, whole: HeldEpisode): boolean => {
  const title = normTitle(item.title);
  const isNamed = title === normTitle(whole.title) || title === normTitle(stem(whole.filename));
  return title !== '' && isNamed && isPreviewOf(item, whole);
};

async function stubPodcast(
  podcast: StubbedPodcast,
  folder: string,
  options: JobOptions,
  result: JobResult,
  pause: () => void,
  sleep: (ms: number) => Promise<void>,
): Promise<boolean> {
  const feed = await options.readFeed(podcast.feedUrl!);
  result.read.push({ podcast, folder, episodes: feed.episodes });
  const name = podcast.title ?? podcast.id;

  // A run killed mid-write leaves a hidden partial behind.
  for (const entry of options.dryRun === true ? [] : readdirSync(folder)) {
    if (entry.startsWith('.') && entry.endsWith('.stub-partial')) {
      rmSync(join(folder, entry), { force: true });
    }
  }

  const onDisk = (episode: FeedEpisode): string | null => {
    for (const file of episodeFilenames(episode.title, episode.enclosureUrl!)) {
      if (existsSync(join(folder, file))) return join(folder, file);
    }
    return null;
  };

  let asked: Promise<HeldEpisode[]> | undefined;
  const held = () => (asked ??= options.abs.podcastEpisodes(podcast.id));

  let duplicates = new Set<FeedEpisode>();
  const backSince = options.backFromPatreon?.get(podcast.id);
  const isDead = (path: string) => backSince !== undefined && isDeadStub(path);
  const isPremium = backSince !== undefined || isPatreonAddress(podcast.feedUrl!);
  if (isPremium) {
    const candidates = feed.episodes.filter((e) => {
      if (e.enclosureUrl === null || TEASER.test(e.title)) return false;
      const existing = onDisk(e);
      return existing === null || isDead(existing);
    });
    if (candidates.length > 0) {
      const isGone = ({ filename }: HeldEpisode) =>
        filename !== null && isDead(join(folder, filename));
      const gone = (await held()).filter(isGone);
      const alive = (await held()).filter((e) => !isGone(e));
      duplicates = premiumDuplicates(candidates, alive, backSince);
      // The public feed has the whole of some, and only a preview of others, under the same title.
      for (const e of candidates) if (gone.some((g) => isPreviewByTitle(e, g))) duplicates.add(e);
    }
  }

  const items = feed.episodes.filter((e) => e.enclosureUrl !== null);
  const named = byKey(items, (e) => episodeFilenames(e.title, e.enclosureUrl!));
  const at = addressBook(items);
  const mayAdopt = async (path: string, episode: FeedEpisode): Promise<boolean> => {
    const { mtimeMs, size } = statSync(path);
    if ((options.now ?? Date.now)() - mtimeMs < FILE_SETTLED_MS) return false;
    const filename = basename(path);
    // Null: two items share the name, and which of them this is nobody can say.
    if (named.get(filename) !== episode) return false;
    const known = (await held()).find((e) => e.filename === filename);
    return holdsEpisode(
      {
        address: null,
        linked: known?.enclosureUrl ?? null,
        size,
        duration: known?.duration ?? null,
        pubDate: known?.pubDate ?? null,
      },
      episode,
      at,
    );
  };

  let written = 0;
  let changed = false;
  for (const episode of oldestFirst(feed.episodes)) {
    if (episode.enclosureUrl === null) continue;
    if (duplicates.has(episode)) {
      result.skippedDuplicate += 1;
      options.log(`stubs job: ${name}: skipped a repeat: ${JSON.stringify(episode.title)}`);
      continue;
    }
    const existing = onDisk(episode);
    if (TEASER.test(episode.title)) {
      result.skippedTeaser += 1;
      if (existing !== null && isStub(existing)) {
        pause();
        if (options.dryRun !== true) rmSync(existing);
        result.removed += 1;
        changed = true;
        options.log(`stubs job: ${name}: removed a teaser stub`);
      }
      continue;
    }
    if (existing !== null && !isDead(existing)) {
      if (!isKnown(existing) && (await mayAdopt(existing, episode))) {
        pause();
        if (
          options.dryRun === true ||
          adoptFile(existing, episode.enclosureUrl, {
            keep: isPremium,
            now: (options.now ?? Date.now)(),
          })
        ) {
          result.adopted += 1;
          changed = true;
          if (options.dryRun === true) {
            options.log(
              `stubs job: ${name}: would adopt ${JSON.stringify(basename(existing))}` +
                (isPremium ? ', kept whole for good' : ''),
            );
          }
        }
      }
      continue;
    }
    // A dead stub of the same name gives way in place, so Audiobookshelf keeps its episode.
    const file =
      existing === null
        ? episodeFilenames(episode.title, episode.enclosureUrl)[0]
        : basename(existing);
    if (file === undefined) {
      result.skippedNoName += 1;
      options.log(`stubs job: ${name}: an item whose title leaves no file name, skipped`);
      continue;
    }
    if (options.dryRun === true) {
      result.written += 1;
      options.log(`stubs job: ${name}: would stub ${JSON.stringify(episode.title)}`);
      continue;
    }
    pause();
    try {
      await writeStub({
        path: join(folder, file),
        url: episode.enclosureUrl,
        declaredLength: episode.enclosureLength,
        rangeGet: options.rangeGet,
        mayReplace: isDead,
      });
      result.written += 1;
      written += 1;
      changed = true;
      if (written % WATCHER_FLUSH_EVERY === 0) await sleep(WATCHER_FLUSH_MS);
    } catch (error) {
      options.log(
        error instanceof FileTaken
          ? `stubs job: ${name}: ${JSON.stringify(episode.title)} came as a file meanwhile, left alone`
          : `stubs job: ${name}: stubbing ${JSON.stringify(episode.title)} from ` +
              `${hostForLog(episode.enclosureUrl)} failed: ${describe(error)}`,
      );
    }
  }
  return changed;
}
