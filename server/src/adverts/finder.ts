/**
 * Finds the adverts a podcast's host put into an episode's file as it was fetched, by fetching it once more: what the
 * second copy lacks was put in (`audioFiles/mp3Frames.ts`). Adverts that the hosts read are in both, and stay. Files
 * are looked at soon after they are filled, one at a time, and one somebody is about to play goes first. Only a file
 * the stubs filled is known to come from an address that can be asked again; a bought episode's never is.
 *
 * A host may send the same adverts twice. A file in which nothing was found is looked at again, `MOST_LOOKS` times in
 * all: first only the other copy's size is asked for, as the same size is the same copy.
 */
import { createReadStream } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import type { EnclosureFetch } from '../adapters/http/publicFetch.js';
import { insertedIn, readFrames, type Span } from '../audioFiles/mp3Frames.js';
import type { JobLog, ServerJob } from '../jobs/schedule.js';
import { type Filling, foundAdverts, keepAdverts } from '../store/adverts.js';
import type { Db } from '../store/connection.js';
import { isPatreonAddress, readStubState } from '../stubs/format.js';

const LOOK_EVERY_MS = 5 * 60_000;
const LOOK_AGAIN_MS = 60 * 60_000;
const MOST_LOOKS = 3;
const FETCH_TIMEOUT_MS = 5 * 60_000;
/** A filled file holds its size to within a block. */
const FILLED_SHARE = 0.98;

interface Filled extends Filling {
  file: string;
  url: string;
}

export interface FinderDeps {
  db: Db;
  /** The podcasts' folder, one folder in it for each. */
  folder: string;
  fetchEnclosure: EnclosureFetch;
  /** This household's own feeds, which have no adverts. */
  ownOrigin: string | null;
  now: () => number;
  log: JobLog;
}

export class AdvertFinder {
  private readonly looking = new Map<string, Promise<void>>();
  private last: Promise<unknown> = Promise.resolve();

  constructor(private readonly deps: FinderDeps) {}

  /**
   * The adverts in the file Audiobookshelf has at `absPath`, and that file's size. Null while that is not known: it is
   * no whole file yet, or is being looked at, which this has begun.
   */
  async of(absPath: string): Promise<{ adverts: Span[]; size: number | null } | null> {
    const path = join(basename(dirname(absPath)), basename(absPath));
    const filled = await this.filled(path);
    if (filled === 'stub') return null;
    if (filled === null) return { adverts: [], size: null };
    const found = foundAdverts(this.deps.db, filled);
    if (found !== null) return { adverts: found.adverts, size: filled.size };
    void this.look(filled);
    return null;
  }

  /** Looks at each file filled since the last run, the latest first, until told to stop. */
  job(): ServerJob {
    return {
      name: 'adverts',
      everyMs: LOOK_EVERY_MS,
      run: async (signal) => {
        for (const filled of await this.due()) {
          if (signal.aborted) return;
          await this.look(filled);
        }
      },
    };
  }

  private async due(): Promise<Filled[]> {
    const { db, folder, now } = this.deps;
    const due: Filled[] = [];
    for (const show of await readdir(folder, { withFileTypes: true })) {
      if (!show.isDirectory()) continue;
      for (const name of await readdir(join(folder, show.name)).catch(() => [])) {
        const filled = await this.filled(join(show.name, name)).catch(() => null);
        if (filled === null || filled === 'stub') continue;
        const found = foundAdverts(db, filled);
        const isSettled =
          found !== null &&
          (found.adverts.length > 0 ||
            found.looks >= MOST_LOOKS ||
            now() - found.lookedAt < LOOK_AGAIN_MS);
        if (!isSettled) due.push(filled);
      }
    }
    return due.sort((a, b) => b.filledAt - a.filledAt);
  }

  /** The file as the stubs filled it; `stub` while it is not whole, and null when there is nothing to compare. */
  private async filled(path: string): Promise<Filled | 'stub' | null> {
    const file = join(this.deps.folder, path);
    if (!/\.mp3$/i.test(path)) return null;
    const { size, blocks } = await stat(file);
    if (size === 0 || blocks * 512 < size * FILLED_SHARE) return 'stub';
    const state = readStubState(file);
    if (state.kind === 'stub') return 'stub';
    if (state.kind === 'plain' || state.origUrl === null) return null;
    const { origUrl: url, hydratedAt } = state;
    const isOwn = URL.canParse(url) && new URL(url).origin === this.deps.ownOrigin;
    if (isOwn || isPatreonAddress(url)) return null;
    return { path, file, url, size, filledAt: hydratedAt ?? 0 };
  }

  private look(filled: Filled): Promise<void> {
    const going = this.looking.get(filled.path);
    if (going !== undefined) return going;
    const look = this.last
      .then(() => this.compare(filled))
      .catch((err: unknown) => {
        this.deps.log.error({ file: filled.path, err }, 'adverts could not be looked for');
        this.keep(filled, []);
      })
      .finally(() => this.looking.delete(filled.path));
    this.looking.set(filled.path, look);
    this.last = look;
    return look;
  }

  private async compare(filled: Filled): Promise<void> {
    if ((await this.sizeOfAnother(filled.url)) === filled.size) return this.keep(filled, []);
    const signal = AbortSignal.timeout(FETCH_TIMEOUT_MS);
    const answer = await this.deps.fetchEnclosure(filled.url, { signal });
    if (answer.status !== 200 || answer.body === null) {
      await answer.body?.cancel();
      throw new Error(`the enclosure answered ${answer.status}`);
    }
    const other = await readFrames(answer.body as unknown as AsyncIterable<Uint8Array>);
    const mine = await readFrames(createReadStream(filled.file, { highWaterMark: 1 << 20 }));
    const still = await this.filled(filled.path);
    if (still === null || still === 'stub' || still.filledAt !== filled.filledAt) return;
    this.keep(filled, insertedIn(mine, other) ?? []);
  }

  /** How many bytes another copy has, where the host says so for a part of it. */
  private async sizeOfAnother(url: string): Promise<number | null> {
    const answer = await this.deps.fetchEnclosure(url, {
      range: 'bytes=0-1',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    await answer.body?.cancel();
    const size = /\/(\d+)$/.exec(answer.headers.get('content-range') ?? '')?.[1];
    return size === undefined ? null : Number(size);
  }

  private keep(filled: Filled, adverts: Span[]): void {
    const { db, now } = this.deps;
    const looks = (foundAdverts(db, filled)?.looks ?? 0) + 1;
    keepAdverts(db, filled, { adverts, looks, lookedAt: now() });
  }
}
