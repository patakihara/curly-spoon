/**
 * What a player passes over by itself in a YouTube episode: the parts viewers marked as a sponsor's, as
 * self-promotion, or as a reminder to like and subscribe. The file has them still, so every place is
 * the video's own.
 */
import { MediaRef } from './play.js';
import { z } from './zod.js';

/**
 * `sponsor`, an advertisement; `selfpromo`, what the channel sells itself; or `reminder`, to like and
 * subscribe.
 */
export const SkipKind = z.enum(['sponsor', 'selfpromo', 'reminder']).openapi('SkipKind');
export type SkipKind = z.infer<typeof SkipKind>;

/** A part to pass over. The file has it still, so every place is the video's own. */
export const Skip = z
  .object({
    kind: SkipKind,
    /** In seconds from the item's start. */
    start: z.number().nonnegative(),
    /** In seconds from the item's start. */
    end: z.number().nonnegative(),
  })
  .openapi('Skip');
export type Skip = z.infer<typeof Skip>;

/** The parts of an item to pass over. */
export const Skips = z
  .object({
    ref: MediaRef,
    /** In order, none touching the next. Empty for all that is no YouTube episode. */
    skips: z.array(Skip),
  })
  .openapi('Skips');
export type Skips = z.infer<typeof Skips>;
