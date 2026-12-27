/** The start of an enclosure, for a stub: `bytes=0-<end>`, read no further whatever the host sends. */
import type { EnclosureFetch } from '../adapters/http/publicFetch.js';
import type { RangeGet } from './format.js';

const TIMEOUT_MS = 60_000;

/**
 * A host that ignores the range answers 200 and the whole episode: what is past `end` is left
 * unread, and its `Content-Length` says how long the episode is.
 */
export function rangeGet(fetchEnclosure: EnclosureFetch, timeoutMs = TIMEOUT_MS): RangeGet {
  return async (url, end) => {
    const response = await fetchEnclosure(url, {
      range: `bytes=0-${end}`,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const { status, headers } = response;
    const chunks: Uint8Array[] = [];
    let read = 0;
    if (response.ok && response.body !== null) {
      const reader = response.body.getReader();
      while (read <= end) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        read += value.byteLength;
      }
      await reader.cancel().catch(() => undefined);
    } else await response.body?.cancel();
    const body = Buffer.concat(chunks).subarray(0, end + 1);
    const length = headers.get('content-length');
    const whole = status === 200 && length !== null && /^\d+$/.test(length);
    return {
      status,
      contentRange:
        headers.get('content-range') ?? (whole ? `bytes 0-${body.byteLength - 1}/${length}` : null),
      body,
    };
  };
}
