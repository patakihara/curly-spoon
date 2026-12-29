/**
 * The sound and the picture of an episode that plays from its show's feed (`store/feedEpisodes.ts`), read
 * through the guard every feed is read through: each hop's every address public, redirects followed here,
 * so a player only ever talks to this server. The bytes pass through as they come, never transcoded.
 *
 * Many hosts put advertisements in as an episode is asked for, so two askings may differ in length. Where
 * the first answer came from, past every redirect, is asked again until it has not been for `SAME_FILE_MS`,
 * which keeps one play, or one download, on one file; once that address refuses, the episode's own is asked anew. How long an episode
 * is comes from the audio itself where its start says so (`measured`), as a feed often says nothing, or
 * leaves out the advertisements. It is measured as the episode is picked and again as each play begins.
 *
 * A range is answered 206 also where the host sends the whole file instead: the rest is passed over here.
 */
import { AdapterError } from '../adapters/http/fetch.js';
import { type FeedFetch, readCapped } from '../adapters/http/publicFetch.js';
import { isItunesArtHost } from '../adapters/itunes/client.js';
import { RangeNotSatisfiable } from '../adapters/stream.js';
import { mpegFrameIn, vbrFrames } from '../music/audio/duration.js';
import { id3v2Length } from '../music/id3/frames.js';
import type { StreamAnswer } from '../route.js';

/** What this server says it is to a podcast's host. */
const AGENT = 'Auralis';
const SAME_FILE_MS = 60 * 60_000;
const MOST_KEPT = 500;
/** How long a host may take to begin its answer. */
const ANSWER_MS = 15_000;
/** How much of an episode's start is read to measure it. */
const START_BYTES = 128 * 1024;
/** How long reading that may take. */
const START_MS = 20_000;
const MOST_ART_BYTES = 10 * 1024 * 1024;

const TYPES: Record<string, string> = {
  'audio/mpeg': 'audio/mpeg',
  'audio/mp3': 'audio/mpeg',
  'audio/x-mp3': 'audio/mpeg',
  'audio/mpeg3': 'audio/mpeg',
  'audio/x-mpeg': 'audio/mpeg',
  'audio/mpg': 'audio/mpeg',
  'audio/mp4': 'audio/mp4',
  'audio/m4a': 'audio/mp4',
  'audio/x-m4a': 'audio/mp4',
  'audio/aac': 'audio/aac',
  'audio/ogg': 'audio/ogg',
  'audio/opus': 'audio/ogg',
};
const BY_NAME: Record<string, string> = {
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  ogg: 'audio/ogg',
  opus: 'audio/ogg',
};
/** What a host says that knows nothing of what it sends. */
const UNSAID = new Set(['', 'application/octet-stream', 'binary/octet-stream', 'text/plain']);

const plain = (type: string | null) => (type ?? '').split(';')[0]!.trim().toLowerCase();

/**
 * The type players are told an audio is: as its host says, else its feed, else its address. Null for
 * anything players do not play, a video among them.
 */
export function audioType(said: string | null, feeds: string | null, url: string): string | null {
  const named = [plain(said), plain(feeds)].find((type) => !UNSAID.has(type));
  if (named !== undefined) return TYPES[named] ?? null;
  const path = URL.canParse(url) ? new URL(url).pathname : '';
  return BY_NAME[/\.(\w+)$/.exec(path)?.[1]?.toLowerCase() ?? ''] ?? null;
}

/** An episode's audio, and what is known of it before it is asked for. */
export interface Audio {
  audioUrl: string;
  mime: string | null;
  /** Seconds, as last said or measured. */
  duration: number | null;
}

export interface Measured {
  mime: string;
  duration: number;
}

const sizeIn = (headers: Headers): number | null => {
  const total =
    /\/(\d+)$/.exec(headers.get('content-range') ?? '')?.[1] ?? headers.get('content-length');
  return total !== null && /^\d+$/.test(total) ? Number(total) : null;
};

/** An MPEG-4 file's length from its `mvhd` box, when that is at its start; else null. */
function mp4Seconds(start: Buffer): number | null {
  const at = start.indexOf('mvhd', 0, 'latin1');
  if (at === -1 || at + 36 > start.length) return null;
  const isLong = start[at + 4] === 1;
  const scale = start.readUInt32BE(at + (isLong ? 24 : 16));
  const units = isLong ? Number(start.readBigUInt64BE(at + 28)) : start.readUInt32BE(at + 20);
  return scale > 0 && units > 0 ? units / scale : null;
}

/** The least and the most bits a second an episode's sound takes: outside them, a length said is wrong. */
const LEAST_RATE = 8_000;
const MOST_RATE = 1_000_000;

const isLikely = (seconds: number | null, size: number | null): seconds is number =>
  seconds !== null &&
  seconds > 0 &&
  (size === null || ((size * 8) / seconds >= LEAST_RATE && (size * 8) / seconds <= MOST_RATE));

/** `body` from byte `skip` on, `take` bytes of it. */
function part(
  body: ReadableStream<Uint8Array>,
  skip: number,
  take: number,
): ReadableStream<Uint8Array> {
  const reader = body.getReader();
  let [before, left] = [skip, take];
  return new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) return controller.close();
          const from = Math.min(before, value.byteLength);
          before -= from;
          const chunk = value.subarray(from, from + left);
          if (chunk.byteLength === 0) continue;
          left -= chunk.byteLength;
          controller.enqueue(chunk);
          if (left > 0) return;
          controller.close();
          return reader.cancel();
        }
      },
      cancel: (reason) => reader.cancel(reason),
    },
    { highWaterMark: 0 },
  );
}

/** The first and last byte a `Range` asks of a file of `size`; null for none it has. */
function bytesOf(range: string, size: number): { first: number; last: number } | null {
  const [, from = '', to = ''] = /^bytes=(\d*)-(\d*)$/.exec(range) ?? [];
  if (from === '' && to === '') return null;
  const first = from === '' ? Math.max(0, size - Number(to)) : Number(from);
  const last = from === '' || to === '' ? size - 1 : Math.min(Number(to), size - 1);
  return first <= last ? { first, last } : null;
}

const CALL = 'GET episode';

export class FeedAudio {
  /** Where each episode's audio last came from, and when it last did, by its own address; the latest last. */
  private readonly places = new Map<string, { url: string; at: number }>();

  constructor(
    private readonly fetch: FeedFetch,
    private readonly now: () => number,
  ) {}

  /** The bytes of an episode, or a range of them. A failure is an `AdapterError`. */
  async open(audio: Audio, asks?: string, signal?: AbortSignal): Promise<StreamAnswer> {
    const range = asks?.startsWith('bytes=-') ? await this.fromStart(audio, asks, signal) : asks;
    const response = await this.ask(audio.audioUrl, range, signal);
    const { status, headers } = response;
    const mime = audioType(headers.get('content-type'), audio.mime, audio.audioUrl);
    if (mime === null) {
      await response.body?.cancel();
      throw new AdapterError('parse', CALL, 'not audio');
    }
    const passed: Record<string, string> = { 'content-type': mime, 'accept-ranges': 'bytes' };
    for (const name of ['etag', 'last-modified', 'content-length', 'content-range']) {
      const value = headers.get(name);
      if (value !== null) passed[name] = value;
    }
    const body = response.body!;
    const size = sizeIn(headers);
    if (status === 206 || range === undefined || size === null) {
      return { status: status === 206 ? 206 : 200, headers: passed, body };
    }
    const asked = bytesOf(range, size);
    if (asked === null) {
      await body.cancel();
      throw new RangeNotSatisfiable(CALL, size);
    }
    const { first, last } = asked;
    const length = last - first + 1;
    passed['content-range'] = `bytes ${first}-${last}/${size}`;
    passed['content-length'] = String(length);
    return { status: 206, headers: passed, body: part(body, first, length) };
  }

  /** A range that counts from the end as one that counts from the start, as some hosts answer the first with nothing. */
  private async fromStart(audio: Audio, range: string, signal?: AbortSignal): Promise<string> {
    const response = await this.ask(audio.audioUrl, 'bytes=0-0', signal);
    await response.body?.cancel();
    const size = sizeIn(response.headers);
    const bytes = size === null ? null : bytesOf(range, size);
    return bytes === null ? range : `bytes=${bytes.first}-${bytes.last}`;
  }

  /** What an episode's audio is and how long, from its start; null for one no player here plays. */
  async measured(audio: Audio): Promise<Measured | null> {
    const { headers, start } = await this.start(audio, 0);
    const mime = audioType(headers.get('content-type'), audio.mime, audio.audioUrl);
    if (mime === null || /^\s*[<{]/.test(start.toString('latin1', 0, 64))) return null;
    const size = sizeIn(headers);
    const found =
      mime === 'audio/mpeg'
        ? await this.mp3Seconds(audio, start, size)
        : mime === 'audio/mp4'
          ? mp4Seconds(start)
          : null;
    const duration = [found, audio.duration].find((seconds) => isLikely(seconds, size)) ?? null;
    return duration === null ? null : { mime, duration };
  }

  /**
   * An MP3's length: of a constant rate by its size, advertisements and all, else by the frames its header
   * counts; null where neither says.
   */
  private async mp3Seconds(
    audio: Audio,
    start: Buffer,
    size: number | null,
  ): Promise<number | null> {
    let from: number;
    try {
      from = id3v2Length(start);
    } catch {
      return null;
    }
    // A tag with a picture in it may be longer than what was read.
    const isPast = from + START_BYTES / 4 > start.length && size !== null && from < size;
    const rest = isPast ? (await this.start(audio, from)).start : start.subarray(from);
    const found = mpegFrameIn(rest);
    if (found === null) return null;
    const { frame, bytes, at } = found;
    const frames = vbrFrames(frame, bytes);
    // LAME marks a constant rate `Info`.
    const isConstant = frames === null || bytes.subarray(0, 64).includes('Info');
    if (isConstant && size !== null) return ((size - from - at) * 8) / frame.bitRate;
    return frames === null ? null : (frames * frame.samples) / frame.sampleRate;
  }

  /** The bytes of `audio` from `from` on, as many as measuring takes. */
  private async start(audio: Audio, from: number): Promise<{ headers: Headers; start: Buffer }> {
    const range = `bytes=${from}-${from + START_BYTES - 1}`;
    const response = await this.ask(audio.audioUrl, range, AbortSignal.timeout(START_MS));
    const whole = response.status === 200 && from > 0;
    const body = whole ? part(response.body!, from, START_BYTES) : response.body!;
    const reader = body.getReader();
    const chunks: Uint8Array[] = [];
    let read = 0;
    while (read < START_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      read += value.byteLength;
    }
    await reader.cancel().catch(() => undefined);
    return { headers: response.headers, start: Buffer.concat(chunks) };
  }

  /** The show's picture, about `width` pixels wide where Apple serves it. */
  async picture(address: string, width = 600): Promise<StreamAnswer> {
    const url = new URL(address);
    if (isItunesArtHost(url.hostname)) {
      url.pathname = url.pathname.replace(/\/\d+x\d+(\w*\.\w+)$/, `/${width}x${width}$1`);
    }
    const { response } = await this.fetch(url.href, {
      headers: { 'user-agent': AGENT },
      signal: AbortSignal.timeout(ANSWER_MS),
    });
    const type = plain(response.headers.get('content-type'));
    if (!response.ok || !/^image\/(?!svg)/.test(type)) {
      await response.body?.cancel();
      throw new AdapterError('status', 'GET picture', 'no picture', 404);
    }
    const bytes = await readCapped(response, MOST_ART_BYTES);
    if (bytes === null) throw new AdapterError('parse', 'GET picture', 'past the byte cap');
    return {
      status: 200,
      headers: { 'content-type': type, 'content-length': String(bytes.byteLength) },
      body: new Blob([bytes]).stream(),
    };
  }

  /** The answer of where the audio last came from, while that is known, else of its own address. */
  private async ask(url: string, range?: string, signal?: AbortSignal): Promise<Response> {
    const kept = this.places.get(url);
    if (kept !== undefined && this.now() - kept.at < SAME_FILE_MS) {
      try {
        const { response } = await this.get(kept.url, range, signal);
        this.keep(url, kept.url);
        return response;
      } catch (error) {
        if (error instanceof RangeNotSatisfiable || signal?.aborted) throw error;
      }
    }
    this.places.delete(url);
    const { response, at } = await this.get(url, range, signal);
    this.keep(url, at);
    return response;
  }

  private keep(url: string, place: string): void {
    this.places.delete(url);
    this.places.set(url, { url: place, at: this.now() });
    const oldest = this.places.keys().next().value;
    if (this.places.size > MOST_KEPT && oldest !== undefined) this.places.delete(oldest);
  }

  private async get(url: string, range?: string, signal?: AbortSignal) {
    const late = new AbortController();
    const timer = setTimeout(() => late.abort(), ANSWER_MS);
    const headers = { 'user-agent': AGENT, ...(range === undefined ? {} : { range }) };
    try {
      const got = await this.fetch(url, {
        headers,
        signal: signal === undefined ? late.signal : AbortSignal.any([late.signal, signal]),
      });
      const { status, headers: said, body } = got.response;
      if ((status === 200 || status === 206) && body !== null) return got;
      await body?.cancel();
      if (status === 416) throw new RangeNotSatisfiable(CALL, sizeIn(said) ?? undefined);
      throw new AdapterError('status', CALL, `answered ${status}`, status);
    } catch (cause) {
      if (cause instanceof AdapterError) throw cause;
      const kind = late.signal.aborted ? 'timeout' : 'network';
      throw new AdapterError(kind, CALL, 'the request failed', undefined, { cause });
    } finally {
      clearTimeout(timer);
    }
  }
}
