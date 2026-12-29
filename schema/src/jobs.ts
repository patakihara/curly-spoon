/**
 * What admin sees of the server's background jobs. Today that is the extractor's: its state, the
 * version in use, what its canary last said of each version, and of the direct resolve (YouTube's
 * player, asked ahead of the extractor). A reason is one word, never the extractor's own output.
 */
import { z } from './zod.js';

/** A version of the extractor the server has, and what its last trial run, the canary, said of it. */
export const JobVersion = z
  .object({
    /** The version's own name, a date. */
    version: z.string(),
    /** Where it came from: `image`, built in; `release`; or `nightly`. */
    source: z.enum(['image', 'release', 'nightly']),
    /** `promoted`, in use; `kept`, to go back to; or `failed`, not used again. */
    state: z.enum(['promoted', 'kept', 'failed']),
    /** When it was last tried, in milliseconds since the epoch; null when it never was. */
    canaryAt: z.number().nullable(),
    /** How long it took to find and open a song, in milliseconds; null when it was not tried, or failed. */
    canaryMs: z.number().nullable(),
    /** Which way of asking YouTube worked, for whoever keeps the server; null when none did. */
    tier: z.string().nullable(),
    /** Why it failed, in one word; null when it did not. */
    reason: z.string().nullable(),
  })
  .openapi('JobVersion');
export type JobVersion = z.infer<typeof JobVersion>;

/** `extractor`: finds and checks new versions of what opens YouTube's songs. */
export const JobName = z.enum(['extractor']).openapi('JobName');

/** What the last trial said of asking YouTube's own player, which is tried ahead of the extractor. */
export const JobDirect = z
  .object({
    /** Whether it worked. */
    passed: z.boolean(),
    /** Why it did not, in one word; null when it did. */
    reason: z.string().nullable(),
    /** When it was tried, in milliseconds since the epoch. */
    at: z.number(),
  })
  .openapi('JobDirect');
export type JobDirect = z.infer<typeof JobDirect>;

/** A job, with what it has found. */
export const Job = z
  .object({
    name: JobName,
    /** `unavailable` while nothing from outside the library can play. */
    state: z.enum(['ok', 'unavailable']),
    /** Why it cannot, in one word; null while it can. */
    reason: z.string().nullable(),
    /** The version in use. */
    current: z.string(),
    /** Every version it knows of. */
    versions: z.array(JobVersion),
    /** What the last trial said of the way tried first; null before the first run. */
    direct: JobDirect.nullable(),
  })
  .openapi('Job');
export type Job = z.infer<typeof Job>;

/** The server's jobs. */
export const JobList = z
  .object({
    /** One for each `JobName` that runs here. */
    jobs: z.array(Job),
  })
  .openapi('JobList');
export type JobList = z.infer<typeof JobList>;

/** One job. */
export const JobParams = z.object({
  /** Which job. */
  name: JobName,
});
