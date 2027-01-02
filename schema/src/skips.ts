/**
 * What a player passes over in an episode: in a YouTube one the parts viewers marked, by what each is, and in a
 * podcast's the adverts its host put into the file, each a `sponsor`. A person chooses for
 * each kind whether it is passed over, offered with a button, or left alone. The file has them still, so every
 * place is the video's own.
 */
import { MediaRef } from './play.js';
import { z } from './zod.js';

/**
 * `sponsor`, an advertisement; `selfpromo`, what the channel sells itself; `reminder`, to like and subscribe;
 * `intro`, an opening or a pause with nothing in it; `outro`, the credits; `preview`, of what comes or came before;
 * `hook`, a greeting or a teaser; `filler`, tangents and jokes; or `offtopic`, what is no music in a music video.
 */
export const SkipKind = z
  .enum([
    'sponsor',
    'selfpromo',
    'reminder',
    'intro',
    'outro',
    'preview',
    'hook',
    'filler',
    'offtopic',
  ])
  .openapi('SkipKind');
export type SkipKind = z.infer<typeof SkipKind>;

/** `skip`: passed over by itself; `ask`: the player shows a button to pass it over; `off`: it plays. */
export const SkipMode = z.enum(['skip', 'ask', 'off']).openapi('SkipMode');
export type SkipMode = z.infer<typeof SkipMode>;

/** What is done with each kind of part. */
export const SkipModes = z
  .object({
    sponsor: SkipMode,
    selfpromo: SkipMode,
    reminder: SkipMode,
    intro: SkipMode,
    outro: SkipMode,
    preview: SkipMode,
    hook: SkipMode,
    filler: SkipMode,
    offtopic: SkipMode,
  })
  .openapi('SkipModes');
export type SkipModes = z.infer<typeof SkipModes>;

/** A change to what is done with some kinds: only those named change. */
export const SkipModesChange = SkipModes.partial().strict().openapi('SkipModesChange');
export type SkipModesChange = z.infer<typeof SkipModesChange>;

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
    /** To pass over by itself, in order, none touching the next. Empty for all that is no episode. */
    skips: z.array(Skip),
    /**
     * The size in bytes of the file these are in, as a podcast's adverts differ with each fetch of it: in a file of another
     * size they are elsewhere. Null where any copy will do.
     */
    size: z.number().int().nullable(),
    /** To offer a button for while it plays, in order, none within one of `skips`. */
    asks: z.array(Skip),
  })
  .openapi('Skips');
export type Skips = z.infer<typeof Skips>;
