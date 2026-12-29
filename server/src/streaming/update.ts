/**
 * The extractor's daily update. A release recreates the container, so a strict day's timer might
 * never fire: the job ticks hourly, by the table acts once 20 hours have passed, and leaves its first
 * tick after a start alone, so a start makes no upstream call. Each run checks the version in use,
 * then looks for a newer release. A download is verified against the checksum file published with it
 * before anything of it runs, is capped, unpacks and answers `--version` under the same limits as any
 * child, and only a canary pass puts it in use. A failing one is deleted and the last passing version
 * stays. When the version in use fails and there is no new release, nightly is tried: fixes reach it
 * first. When nothing newer passes either, the last version on disk that passes goes back in use. A
 * network failure, a full disk, or a bot wall on a candidate, says nothing of the binary and changes
 * nothing; a bot wall on the version in use stops the run, since no update can help.
 */
import { mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { chmod, rename } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import {
  BadDownload,
  GithubReleases,
  isDownloadHost,
  MOST_ARCHIVE_BYTES,
  NoResult,
} from '../adapters/github/client.js';
import { type Release, sumOf } from '../adapters/github/schemas.js';
import { type FetchLike } from '../adapters/http/fetch.js';
import type { Canary, CanaryResult } from './canary.js';
import { type RunResult, runChild, type SpawnLike } from '../adapters/ytdlp/extractor.js';
import { BINARY, type ExtractorVersions, type VersionSource } from './versions.js';

export const UPDATE_EVERY_MS = 60 * 60_000;
export const UPDATE_DUE_AFTER_MS = 20 * 60 * 60_000;

const CHILD_PATH = '/usr/local/bin:/usr/bin:/bin';
const SUMS = 'SHA2-256SUMS';
const NO_ROOM = /no space left|disk full|quota exceeded/i;

const STABLE = 'https://api.github.com/repos/yt-dlp/yt-dlp/releases/latest';
const NIGHTLY = 'https://api.github.com/repos/yt-dlp/yt-dlp-nightly-builds/releases/latest';

/** The published archive for this machine, and the binary's name inside it. */
export function archiveFor(arch: string): { archive: string; binary: string } | null {
  if (arch === 'x64') return { archive: 'yt-dlp_musllinux.zip', binary: 'yt-dlp_musllinux' };
  if (arch === 'arm64') {
    return { archive: 'yt-dlp_musllinux_aarch64.zip', binary: 'yt-dlp_musllinux_aarch64' };
  }
  return null;
}

export type UpdateOutcome =
  'notDue' | 'unavailable' | 'blocked' | 'current' | 'promoted' | 'failed' | 'noCandidate';

export interface ExtractorUpdateOptions {
  versions: ExtractorVersions;
  /** Reaches only the public internet, and follows no redirect itself. */
  fetch: FetchLike;
  canary: Canary;
  now: () => number;
  /** The extractor's only home, where each child runs. */
  home: string;
  arch?: string;
  spawn?: SpawnLike;
  kill?: (pid: number) => void;
  timeoutMs?: number;
  /** Told of each canary result on the version in use. */
  onCanary?: (result: CanaryResult) => void;
  log: { warn: (details: Record<string, unknown>, message: string) => void };
}

export class ExtractorUpdate {
  private ticked = false;

  private readonly github: GithubReleases;

  constructor(private readonly opts: ExtractorUpdateOptions) {
    this.github = new GithubReleases(opts.fetch);
  }

  /** One hourly tick: the first after a start does nothing, and the rest run only when due. */
  async tick(): Promise<UpdateOutcome> {
    if (!this.ticked) {
      this.ticked = true;
      return 'notDue';
    }
    const last = this.opts.versions.lastCanaryAt();
    if (last !== null && this.opts.now() - last < UPDATE_DUE_AFTER_MS) return 'notDue';
    return this.run();
  }

  /** One run, due or not: the canary on what is in use, then any newer version. */
  async run(): Promise<UpdateOutcome> {
    const { versions, canary, now, log } = this.opts;
    const current = versions.now();
    const result = await canary(current.path);
    this.opts.onCanary?.(result);
    if (!result.passed && result.reason === 'unavailable') {
      log.warn({ reason: result.reason }, 'the extractor canary could not reach the network');
      return 'unavailable';
    }
    versions.recordCurrent(result, now());
    if (!result.passed)
      log.warn({ reason: result.reason }, 'the extractor in use failed its canary');
    if (!result.passed && result.reason === 'blocked') return 'blocked';
    let outcome: UpdateOutcome;
    try {
      outcome = await this.tryRelease(STABLE, 'release', result.passed);
      if (result.passed || outcome === 'promoted') return outcome;
      const nightly = await this.tryRelease(NIGHTLY, 'nightly', false);
      if (nightly !== 'noCandidate') outcome = nightly;
      if (outcome === 'promoted') return outcome;
    } catch (error) {
      if (!(error instanceof NoResult) && !isSystemError(error)) throw error;
      log.warn(
        { reason: error instanceof NoResult ? error.message : 'a file could not be written' },
        'the extractor update could not finish, so nothing moved',
      );
      outcome = 'unavailable';
      if (result.passed) return outcome;
    }
    return (await this.fallBack()) ? 'promoted' : outcome;
  }

  /** The version in use failed and nothing newer passed: the last one on disk that passes returns. */
  private async fallBack(): Promise<boolean> {
    const { versions, canary, now, log } = this.opts;
    for (const row of versions.fallbacks()) {
      const result = await canary(versions.pathOf(row));
      if (!result.passed) continue;
      versions.fallBack(row, result, now());
      log.warn({ version: row.version }, 'the last passing extractor is in use again');
      return true;
    }
    return false;
  }

  private async tryRelease(
    url: string,
    source: VersionSource,
    currentPassed: boolean,
  ): Promise<UpdateOutcome> {
    const { versions, canary, now, log } = this.opts;
    const release = await this.github.latest(url);
    const version = release.tag_name;
    if (version <= versions.now().version) return 'current';
    const before = versions.row(version);
    if (before?.state === 'failed') {
      const recently = now() - (before.canary_at ?? 0) < UPDATE_DUE_AFTER_MS;
      if (currentPassed || recently) return 'current';
    }
    const asset = archiveFor(this.opts.arch ?? process.arch);
    if (asset === null) return 'noCandidate';

    const incoming = versions.incoming(version);
    rmSync(incoming, { recursive: true, force: true });
    mkdirSync(incoming, { recursive: true });
    try {
      await this.unpack(release, asset, incoming);
      const inPlace = versions.folder(version);
      rmSync(inPlace, { recursive: true, force: true });
      await rename(incoming, inPlace);
      const binary = join(inPlace, BINARY);
      const result = await canary(binary);
      if (result.passed) {
        versions.promote(version, source, result, now());
        return 'promoted';
      }
      rmSync(inPlace, { recursive: true, force: true });
      if (result.reason === 'unavailable' || result.reason === 'blocked') {
        throw new NoResult(`the candidate's canary said ${result.reason}`);
      }
      versions.fail(version, source, result, now());
      log.warn({ version, reason: result.reason }, 'a new extractor failed its canary');
      return 'failed';
    } catch (error) {
      if (error instanceof BadDownload) {
        versions.fail(version, source, { passed: false, reason: 'extractorError', ms: 0 }, now());
        log.warn({ version, reason: error.message }, 'a new extractor was refused');
        return 'failed';
      }
      throw error;
    } finally {
      rmSync(incoming, { recursive: true, force: true });
    }
  }

  /** Downloads and checks the archive, and only then unpacks it and lets it run. */
  private async unpack(
    release: Release,
    asset: { archive: string; binary: string },
    into: string,
  ): Promise<void> {
    const named = (name: string) => release.assets.find((a) => a.name === name);
    const archive = named(asset.archive);
    const sums = named(SUMS);
    if (archive === undefined || sums === undefined) throw new BadDownload('an asset is missing');
    if (archive.size > MOST_ARCHIVE_BYTES) throw new BadDownload('the archive is too large');
    for (const { browser_download_url: url } of [archive, sums]) {
      if (!isDownloadHost(new URL(url))) throw new BadDownload('a download is named elsewhere');
    }
    const sum = sumOf(await this.github.text(sums.browser_download_url, {}), asset.archive);
    if (sum === undefined) throw new BadDownload('the checksum file does not name the archive');
    const zip = join(dirname(into), `${release.tag_name}.zip`);
    try {
      const got = await this.github.download(archive.browser_download_url, zip);
      if (got !== sum) throw new BadDownload('the checksum does not match');
      await this.unzip(zip, into);
    } finally {
      rmSync(zip, { force: true });
    }
    const binary = join(into, BINARY);
    try {
      renameSync(join(into, asset.binary), binary);
      await chmod(binary, 0o755);
    } catch {
      throw new BadDownload('the archive does not hold the binary');
    }
    const answer = await this.child(binary, ['--version'], into);
    if (answer.trim() !== release.tag_name) {
      throw new BadDownload('the binary does not say the release version');
    }
  }

  /** Unpacks a verified archive, and makes sure all of it stayed a plain file in `into`. */
  private async unzip(zip: string, into: string): Promise<void> {
    const result = await this.runIn('unzip', ['-q', zip, '-d', into], into);
    if (NO_ROOM.test(result.stderr)) throw new NoResult('the disk is full');
    if (result.killed || result.rc !== 0) throw new BadDownload('the archive would not unpack');
    if (holdsOtherThanFiles(into)) throw new BadDownload('the archive holds a link');
  }

  private async child(file: string, args: string[], cwd: string): Promise<string> {
    const result = await this.runIn(file, args, cwd);
    if (result.killed || result.rc !== 0) throw new BadDownload(`${BINARY} would not run`);
    return result.stdout;
  }

  private runIn(file: string, args: string[], cwd: string): Promise<RunResult> {
    const { spawn, kill, timeoutMs, home } = this.opts;
    mkdirSync(home, { recursive: true });
    return runChild(file, args, {
      env: { HOME: home, PATH: CHILD_PATH },
      cwd,
      ...(spawn === undefined ? {} : { spawn }),
      ...(kill === undefined ? {} : { kill }),
      ...(timeoutMs === undefined ? {} : { timeoutMs }),
    });
  }
}

/** A failure of the machine, such as a full disk: `ENOSPC` and its kin carry a code. */
const isSystemError = (error: unknown) => error instanceof Error && 'code' in error;

/** Whether anything under `dir` is a link or a device, which a release's archive never holds. */
function holdsOtherThanFiles(dir: string): boolean {
  return readdirSync(dir, { withFileTypes: true, recursive: true }).some(
    (entry) => !entry.isFile() && !entry.isDirectory(),
  );
}
