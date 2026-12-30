/**
 * What a row that shows a thing says of it, by the same names in every answer, so that a client draws them all by one
 * card. Each row has besides its own `kind` and `ref`, and what only it has.
 */
import { ArtUrl, Parent, YoutubeFlag } from './play.js';
import { z } from './zod.js';

/** From 0 to 1. */
export const Fraction = z.number().min(0).max(1);

/**
 * Where a request stands. Each kind of thing passes only the ones it needs.
 *
 * - `requested`: made, and waiting its turn.
 * - `searching`: looking for a release.
 * - `needsChoice`: the person is to choose one of the `candidates`.
 * - `queued`: waiting to download.
 * - `downloading`: `progress` says how far.
 * - `importing`: being put in the library.
 * - `inLibrary`: done; it plays.
 * - `failed`: `reason` says why.
 */
export const RequestStatus = z
  .enum([
    'requested',
    'searching',
    'needsChoice',
    'queued',
    'downloading',
    'importing',
    'inLibrary',
    'failed',
  ])
  .openapi('RequestStatus');
export type RequestStatus = z.infer<typeof RequestStatus>;

/**
 * `owned`: in the household's library, and plays. `streamable`: outside it, and plays all the same; `POST
 * /api/keep` brings it in. `requested`: asked for and not there yet, `status` saying how far, or that it
 * `failed`. `external`: neither.
 */
export const AvailabilityKind = z
  .enum(['owned', 'streamable', 'requested', 'external'])
  .openapi('AvailabilityKind');
export type AvailabilityKind = z.infer<typeof AvailabilityKind>;

/** Where you stand with an item. */
export const Availability = z
  .object({
    kind: AvailabilityKind,
    /** How far the request is; there exactly when `kind` is `requested`. */
    status: RequestStatus.optional(),
    /** How much of it is downloaded, from 0 to 1; there only while `status` is `downloading`. */
    progress: Fraction.optional(),
    /** Whether it can be asked for; there exactly when `kind` is `external`. */
    requestable: z.boolean().optional(),
  })
  .superRefine((value, ctx) => {
    const requested = value.kind === 'requested';
    const external = value.kind === 'external';
    const misplaced = (key: string) =>
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: [key], message: `not on ${value.kind}` });
    if (requested && value.status === undefined) misplaced('status');
    if (!requested && value.status !== undefined) misplaced('status');
    if (value.status !== 'downloading' && value.progress !== undefined) misplaced('progress');
    if (external !== (value.requestable !== undefined)) misplaced('requestable');
  })
  .openapi('Availability');
export type Availability = z.infer<typeof Availability>;

export const CardFields = {
  title: z.string(),
  /**
   * Who it is by, each by name: a book's authors, an album's or a song's artists, a podcast's host, or that of an
   * episode's podcast. Empty when nobody is named.
   */
  creators: z.array(z.string()),
  /** The path of its picture on this server, or of its album's or its podcast's; null when it has none. */
  art: ArtUrl.nullable(),
  /** The podcast an episode is of, or the album a song is on; null on anything else, and when no library holds that. */
  parent: Parent.nullable(),
  availability: Availability,
  youtube: YoutubeFlag,
};

// Only the rows of what the library holds say how far through it you are: nothing else keeps a place.
export const StandingFields = {
  /** How far through a book or an episode you are, from 0 to 1; null when not begun, and on anything else. */
  progress: Fraction.nullable(),
  /**
   * Whether you are done with it: with a book, an episode, or every episode of a podcast. Left out on music, on a
   * podcast whose episodes the answer does not go through, and when it cannot be read now.
   */
  finished: z.boolean().optional(),
};
