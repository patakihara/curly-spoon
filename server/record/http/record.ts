/**
 * Record mode. The recorder wraps a real `fetch`; a client built on the wrapper runs as usual.
 * Inside `capture(call, fn)` exactly one request must go through; it is scrubbed and written as
 * `<dir>/<call>.json`. Requests outside `capture` pass through unrecorded (the lookups that find
 * an item id to record).
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { type FetchLike } from '../../src/adapters/http/fetch.js';
import {
  type BytesBody,
  type RecordedBody,
  type Recording,
  serializeRecording,
} from './recording.js';
import { type RawExchange, scrub } from './scrub.js';

export interface RecorderOptions {
  fetch: FetchLike;
  dir: string;
  upstream: string;
  upstreamVersion: string;
  /** Read at each capture, so a secret learned mid-run (a one-time code) can be added. */
  secrets: string[];
  baseUrl: string;
  /** Runs on each raw exchange before the scrubber: re-signing tokens, anonymizing accounts. */
  prepare?: (raw: RawExchange) => RawExchange;
}

export interface Recorder {
  fetch: FetchLike;
  /**
   * Runs `fn`, requires exactly one request inside it, writes its recording, returns fn's result.
   * With `standIn`, the response body is never read: the recording names the stand-in instead.
   */
  capture<T>(call: string, fn: () => Promise<T>, options?: CaptureOptions<T>): Promise<T>;
}

export interface CaptureOptions<T = unknown> {
  /** A committed file that stands in for a body that must not be kept (household audio). */
  standIn?: BytesBody;
  /** Runs on fn's result and the scrubbed recording before it is written; a throw writes none. */
  verify?: (result: T, recording: Recording) => void;
}

type Captured = Pick<RawExchange, 'request' | 'response'>;

function headerRecord(headers: ConstructorParameters<typeof Headers>[0]): Record<string, string> {
  return Object.fromEntries(new Headers(headers).entries());
}

function toBody(text: string, contentType: string | null): RecordedBody {
  if (text.length === 0) return null;
  if (/json/i.test(contentType ?? '')) {
    try {
      return { json: JSON.parse(text) as unknown };
    } catch {
      return { text };
    }
  }
  return { text };
}

export function createRecorder(opts: RecorderOptions): Recorder {
  let active: { captured: Captured[]; standIn: BytesBody | undefined } | undefined;

  const fetch: FetchLike = async (url, init) => {
    const response = await opts.fetch(url, init);
    if (active) {
      const requestHeaders = headerRecord(init?.headers);
      const requestText = typeof init?.body === 'string' ? init.body : '';
      const { standIn } = active;
      active.captured.push({
        request: {
          method: init?.method ?? 'GET',
          url,
          headers: requestHeaders,
          body: toBody(requestText, requestHeaders['content-type'] ?? null),
        },
        response: {
          status: response.status,
          headers: headerRecord(response.headers),
          body:
            standIn ?? toBody(await response.clone().text(), response.headers.get('content-type')),
        },
      });
    }
    return response;
  };

  async function capture<T>(
    call: string,
    fn: () => Promise<T>,
    options: CaptureOptions<T> = {},
  ): Promise<T> {
    if (active) throw new Error(`capture ${call}: another capture is already running`);
    const captured: Captured[] = [];
    active = { captured, standIn: options.standIn };
    let result: T;
    try {
      result = await fn();
    } finally {
      active = undefined;
    }
    if (captured.length !== 1) {
      throw new Error(`capture ${call}: expected exactly one request, saw ${captured.length}`);
    }
    const [exchange] = captured as [Captured];
    const raw: RawExchange = {
      upstream: opts.upstream,
      upstreamVersion: opts.upstreamVersion,
      call,
      ...exchange,
    };
    const recording: Recording = scrub(opts.prepare ? opts.prepare(raw) : raw, {
      secrets: opts.secrets,
      baseUrl: opts.baseUrl,
    });
    options.verify?.(result, recording);
    await mkdir(opts.dir, { recursive: true });
    await writeFile(join(opts.dir, `${call}.json`), serializeRecording(recording));
    return result;
  }

  return { fetch, capture };
}

/**
 * Runs `work`, then `cleanup` whatever happened. A failing cleanup never hides work's own
 * failure: it goes to `report` and work's error is the one thrown. After work that succeeded, a
 * failing cleanup is thrown.
 */
export async function withCleanup<T>(
  work: () => Promise<T>,
  cleanup: () => Promise<void>,
  report: (error: unknown) => void,
): Promise<T> {
  let result: T;
  try {
    result = await work();
  } catch (error) {
    await cleanup().catch(report);
    throw error;
  }
  await cleanup();
  return result;
}
