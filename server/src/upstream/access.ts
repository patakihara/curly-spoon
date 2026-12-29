/** What acting upstream as a person takes, and what an upstream's failure is as this server's answer. */
import { AdapterError, type FetchLike } from '../adapters/http/fetch.js';
import { RangeNotSatisfiable } from '../adapters/stream.js';
import { Refusal } from '../route.js';
import type { Linker, UpstreamConfig, Upstreams } from './links.js';

/** What the server needs to act upstream as a person: their tokens' key and the upstreams. */
export interface UpstreamAccess {
  key: Buffer;
  config: UpstreamConfig;
  fetch: FetchLike;
  linker?: Linker;
  /** Auralis's own accounts, which act where a person's own does not reach (`upstream/reach.ts`). */
  household?: Upstreams;
}

/**
 * An upstream failure as this server's answer: a missing item stays that, and a range past the
 * end stays that too, naming the file's size as the upstream did.
 */
export function refusalFor(error: unknown): never {
  if (error instanceof AdapterError) {
    if (error.status === 404) throw new Refusal(404, 'not_found');
    if (error.status === 416) {
      const size = error instanceof RangeNotSatisfiable ? error.size : undefined;
      const headers: Record<string, string> =
        size === undefined ? {} : { 'content-range': `bytes */${size}` };
      throw new Refusal(416, 'range_not_satisfiable', headers);
    }
    throw new Refusal(502, 'upstream_failed');
  }
  throw error;
}
