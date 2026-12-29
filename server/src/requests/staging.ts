/**
 * Songs of YouTube Music staged on disk: a kept song's one, an album's all, read in the background one at a
 * time through the stream cache, which asks nobody for what it holds. A song is `<id>.<size>.part` while it
 * grows and `<id>.webm` once whole, so one with that name can be built from.
 *
 * The files are the progress: a read lost to a restart or an outage goes on from the bytes there at the
 * next poll. A stream of another size than the part's is another encoding, and starts afresh. After a read
 * that broke off, polls go on saying so until more bytes are there, so an outage adds up to the job's limit
 * rather than passing for a download. A song YouTube refuses fails the download.
 */
import { existsSync } from 'node:fs';
import { mkdir, open, readdir, rename, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { JobLog } from '../jobs/schedule.js';
import { StreamingUnavailable, TrackRefused } from '../streaming/index.js';
import { RangeRefused, type StreamAnswer, StreamFailure } from '../streaming/streamCache.js';
import { type PollOutcome, StepUnavailable } from './steps.js';

/** The stream as the music side serves a client, every byte through the cache. */
export interface SongStream {
  open(id: string, range: string | undefined, signal: AbortSignal): Promise<StreamAnswer>;
}

/** Where a song's whole stream is staged. */
export const stagedPath = (folder: string, id: string) => join(folder, `${id}.webm`);

/** What is staged together: the songs, and the folder they go in, which may hold others' too. */
export interface Staged {
  folder: string;
  ids: readonly string[];
}

const PART = /^([\w-]+)\.(\d+)\.part$/;
/** The song a part is of, and its stream's size; null for any other file. */
const partOf = (name: string) => {
  const [, id, size] = PART.exec(name) ?? [];
  return id === undefined ? null : { id, size: Number(size) };
};

/** The size a `bytes=N-` answer names. */
function sizeOf(answer: StreamAnswer): number {
  const total = /\/(\d+)$/.exec(answer.headers['content-range'] ?? '')?.[1];
  if (total === undefined) throw new Error('a stream answered with no size');
  return Number(total);
}

/**
 * A read's failure as a poll answers it: a song refused fails the download, while streaming down, or a
 * stream that broke partway, holds the request.
 */
function failedRead(error: unknown): PollOutcome {
  if (error instanceof TrackRefused) return { kind: 'failed', reason: 'downloadFailed' };
  throw error instanceof StreamingUnavailable || error instanceof StreamFailure
    ? new StepUnavailable(`a song's stream could not be read: ${error.name}`)
    : error;
}

/** One background read of the songs staged together. */
interface Run {
  stop: AbortController;
  /** Of the song being read, how much is there. */
  part: number;
  ended: boolean;
  failure: unknown;
  over: Promise<void>;
}

export interface StagingDeps {
  stream: SongStream;
  log: JobLog;
  /** Called as a read ends, unless it was dropped. */
  ended?: () => void;
}

export class SongStaging {
  /** By the first song and the folder, which only one download at a time stages. */
  private readonly runs = new Map<string, Run>();
  /** The last failure of each one's reads, and the bytes there then. */
  private readonly broken = new Map<string, { failure: unknown; bytes: number }>();

  constructor(private readonly deps: StagingDeps) {}

  /** Starts reading, unless a read is going. */
  start(staged: Staged): void {
    const key = keyOf(staged);
    if (this.runs.get(key)?.ended === false) return;
    this.broken.delete(key);
    this.read(staged);
  }

  /** How far it is, reading on where no read is going. */
  async poll(staged: Staged): Promise<PollOutcome> {
    const key = keyOf(staged);
    const { folder, ids } = staged;
    const run = this.runs.get(key);
    const whole = ids.filter((id) => existsSync(stagedPath(folder, id))).length;
    if (whole === ids.length) {
      this.runs.delete(key);
      this.broken.delete(key);
      return { kind: 'done' };
    }
    const bytes = await bytesOf(staged);
    if (run?.ended === true && run.failure !== null) {
      const before = this.broken.get(key)?.bytes ?? -1;
      this.broken.set(key, { failure: run.failure, bytes: Math.max(bytes, before) });
      this.runs.delete(key);
      return failedRead(run.failure);
    }
    if (run?.ended !== false) this.read(staged);
    const last = this.broken.get(key);
    if (last !== undefined && bytes <= last.bytes) return failedRead(last.failure);
    this.broken.delete(key);
    return { kind: 'downloading', progress: (whole + (run?.part ?? 0)) / ids.length };
  }

  /** Stops any read and deletes what is staged. */
  async drop(staged: Staged): Promise<void> {
    const key = keyOf(staged);
    const run = this.runs.get(key);
    this.runs.delete(key);
    this.broken.delete(key);
    run?.stop.abort();
    await run?.over;
    for (const name of await filesOf(staged)) {
      await rm(join(staged.folder, name), { force: true });
    }
  }

  private read(staged: Staged): void {
    const { folder, ids } = staged;
    const { log, ended } = this.deps;
    const run: Run = {
      stop: new AbortController(),
      part: 0,
      ended: false,
      failure: null,
      over: Promise.resolve(),
    };
    this.runs.set(keyOf(staged), run);
    run.over = (async () => {
      await mkdir(folder, { recursive: true });
      for (const id of ids) {
        if (run.stop.signal.aborted) return;
        run.part = 0;
        if (!existsSync(stagedPath(folder, id))) await this.stage(folder, id, run);
      }
    })()
      .catch((error: unknown) => {
        run.failure = error;
        if (!run.stop.signal.aborted) {
          log.error({ reason: (error as Error).name }, 'a song stopped staging');
        }
      })
      .finally(() => {
        run.ended = true;
        // One that failed is seen at the job's next turn: woken at once, two songs would try again without pause
        // for as long as streaming is off.
        if (!run.stop.signal.aborted && run.failure === null) ended?.();
      });
  }

  /** Reads one song from the bytes there on, and names it whole once it is. */
  private async stage(folder: string, id: string, run: Run): Promise<void> {
    const begun = (await readdir(folder)).find((name) => partOf(name)?.id === id);
    const known = begun === undefined ? null : partOf(begun)!.size;
    const from = begun === undefined ? 0 : (await stat(join(folder, begun))).size;
    const afresh = async () => {
      if (begun !== undefined) await rm(join(folder, begun), { force: true });
    };
    let part = begun === undefined ? '' : join(folder, begun);
    let answer: StreamAnswer | null = null;
    try {
      answer = await this.deps.stream.open(id, `bytes=${from}-`, run.stop.signal);
    } catch (error) {
      if (!(error instanceof RangeRefused) || from === 0) throw error;
      if (error.size !== from || known !== from) {
        await afresh();
        throw new StepUnavailable('a staged song was not its stream’s size');
      }
    }
    if (answer !== null) {
      const size = sizeOf(answer);
      if (known !== null && known !== size) {
        await answer.body.cancel();
        await afresh();
        throw new StepUnavailable('a song’s stream changed');
      }
      part = join(folder, `${id}.${size}.part`);
      let have = from;
      const file = await open(part, 'a');
      try {
        for await (const chunk of answer.body) {
          if (run.stop.signal.aborted) return;
          await file.write(chunk);
          have += chunk.byteLength;
          run.part = have / size;
        }
      } finally {
        await file.close();
      }
      if (have !== size) {
        if (have > size) await rm(part, { force: true });
        throw new StepUnavailable('a song’s stream ended early');
      }
    }
    await rename(part, stagedPath(folder, id));
  }
}

const keyOf = ({ folder, ids }: Staged) => stagedPath(folder, ids[0]!);

/** The names of the songs' files in their folder, whole or in part. */
async function filesOf({ folder, ids }: Staged): Promise<string[]> {
  const names = await readdir(folder).catch(() => []);
  return names.filter((name) => ids.some((id) => name === `${id}.webm` || partOf(name)?.id === id));
}

async function bytesOf(staged: Staged): Promise<number> {
  let bytes = 0;
  for (const name of await filesOf(staged)) {
    bytes += (await stat(join(staged.folder, name)).catch(() => null))?.size ?? 0;
  }
  return bytes;
}
