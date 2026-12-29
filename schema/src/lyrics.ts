/**
 * A track's lyrics: synced lines timed in seconds, as playback positions are, plain lines untimed,
 * or none. Status and source are enums and the text is the upstream's own, so a client words
 * "No lyrics found" itself, apart from an error.
 */
import { MediaRef } from './play.js';
import { z } from './zod.js';

/**
 * `synced`, each line with its time; `plain`, lines with no times; `instrumental`, a recording with no words;
 * or `none`, no lyrics found anywhere.
 */
export const LyricsStatus = z
  .enum(['synced', 'plain', 'instrumental', 'none'])
  .openapi('LyricsStatus');
export type LyricsStatus = z.infer<typeof LyricsStatus>;

/** Where the lyrics came from: the household's own Jellyfin, or LRCLIB. */
export const LyricsSource = z.enum(['jellyfin', 'lrclib']).openapi('LyricsSource');
export type LyricsSource = z.infer<typeof LyricsSource>;

/** One line. */
export const LyricLine = z
  .object({
    /**
     * When it is sung, in seconds from the track's start; null in every line of `plain` lyrics, and in none of
     * `synced` ones.
     */
    start: z.number().finite().nonnegative().nullable(),
    /** Empty for a break without words. */
    text: z.string(),
  })
  .openapi('LyricLine');
export type LyricLine = z.infer<typeof LyricLine>;

/** A track's lyrics. */
export const Lyrics = z
  .object({
    ref: MediaRef,
    status: LyricsStatus,
    /** Where they came from; null exactly when `status` is `none`. */
    source: LyricsSource.nullable(),
    /** In order; empty when `status` is `instrumental` or `none`. */
    lines: z.array(LyricLine),
  })
  .openapi('Lyrics');
export type Lyrics = z.infer<typeof Lyrics>;
