/**
 * What a player passes over by itself in a YouTube episode: the parts viewers marked as a sponsor's, as
 * self-promotion, or as a reminder to like and subscribe. The file has them still, so every place is
 * the video's own.
 */
import { MediaRef } from './play.js';
import { z } from './zod.js';

export const SkipKind = z.enum(['sponsor', 'selfpromo', 'reminder']).openapi('SkipKind');
export type SkipKind = z.infer<typeof SkipKind>;

/** A part to pass over, in seconds from the item's start. */
export const Skip = z
  .object({ kind: SkipKind, start: z.number().nonnegative(), end: z.number().nonnegative() })
  .openapi('Skip');
export type Skip = z.infer<typeof Skip>;

/** In order, none touching the next. Empty for all that is no YouTube episode. */
export const Skips = z.object({ ref: MediaRef, skips: z.array(Skip) }).openapi('Skips');
export type Skips = z.infer<typeof Skips>;
