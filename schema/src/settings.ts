/**
 * Each person's settings, the same on every device of theirs: the theme, autoplay on or off for
 * each queue, the queue style, what is done with the marked parts of YouTube episodes, whether they have
 * finished first-run setup, and whether their library shows everything the household has. A person who never
 * changed one has its default. A change names only what it changes, so two devices changing
 * different settings never undo each other; the last write of a setting wins.
 */
import { QueueStyle } from './sessions.js';
import { SkipModes, SkipModesChange } from './skips.js';
import { z } from './zod.js';

/** `system`: light or dark as the device is; `light` or `dark`: always so. */
export const Theme = z.enum(['system', 'light', 'dark']).openapi('Theme');
export type Theme = z.infer<typeof Theme>;

/**
 * Whether each queue autoplays once it runs out: music, and the spoken queue. A mix, a digest and a radio
 * go on whatever this says.
 */
export const AutoplaySwitches = z
  .object({
    /** The music queue. */
    music: z.boolean(),
    /** The queue of podcasts and books. */
    spoken: z.boolean(),
  })
  .openapi('AutoplaySwitches');
export type AutoplaySwitches = z.infer<typeof AutoplaySwitches>;

/** A person's settings, every one answered, a default for each they never changed. */
export const Settings = z
  .object({
    theme: Theme,
    autoplay: AutoplaySwitches,
    queueStyle: QueueStyle,
    skips: SkipModes,
    /** Whether they have been through the app's first-run pages. */
    firstRunDone: z.boolean(),
    /** Whether their library lists all that the household holds, and not just what is theirs. */
    showEveryonesLibrary: z.boolean(),
  })
  .openapi('Settings');
export type Settings = z.infer<typeof Settings>;

/**
 * The settings of a person who never changed one. user_settings' column DEFAULTs (migrations 15
 * and 17) repeat all but the queue style, for its copied rows, and `skips`, of which a row has only what was changed.
 */
export const DEFAULT_SETTINGS: Settings = {
  theme: 'system',
  autoplay: { music: true, spoken: true },
  queueStyle: 'youtube',
  skips: {
    sponsor: 'skip',
    selfpromo: 'skip',
    reminder: 'skip',
    intro: 'off',
    outro: 'off',
    preview: 'off',
    hook: 'off',
    filler: 'off',
    offtopic: 'off',
  },
  firstRunDone: false,
  showEveryonesLibrary: false,
};

/** A change to some autoplay switches: only those named change. */
export const AutoplaySwitchesChange = z
  .object({
    /** The music queue. */
    music: z.boolean().optional(),
    /** The queue of podcasts and books. */
    spoken: z.boolean().optional(),
  })
  .strict()
  .openapi('AutoplaySwitchesChange');
export type AutoplaySwitchesChange = z.infer<typeof AutoplaySwitchesChange>;

/** A change to some settings: only those named change. A name that is no setting is refused. */
export const SettingsBody = z
  .object({
    theme: Theme.optional(),
    autoplay: AutoplaySwitchesChange.optional(),
    queueStyle: QueueStyle.optional(),
    skips: SkipModesChange.optional(),
    /** Whether they have been through the app's first-run pages. */
    firstRunDone: z.boolean().optional(),
    /** Whether their library lists all that the household holds, and not just what is theirs. */
    showEveryonesLibrary: z.boolean().optional(),
  })
  .strict()
  .openapi('SettingsBody');
export type SettingsBody = z.infer<typeof SettingsBody>;

/**
 * Whether a person's YouTube account is connected, so that places in their channels' videos sync
 * with it: `off` until they connect one, `expired` once YouTube no longer takes its sign-in.
 */
export const YoutubeAccount = z
  .object({
    /**
     * `off` until they connect one; `connected`; or `expired`, once YouTube no longer takes its sign-in, when
     * they connect it again.
     */
    state: z.enum(['off', 'connected', 'expired']),
    /** When it last synced, in milliseconds since the epoch; null if it never has. */
    lastSyncedAt: z.number().int().nullable(),
  })
  .openapi('YoutubeAccount');
export type YoutubeAccount = z.infer<typeof YoutubeAccount>;

/** A sign-in to YouTube, as a browser holds it. */
export const YoutubeAccountBody = z
  .object({
    /** The text of a Netscape `cookies.txt`, or of a `Cookie` header. */
    cookies: z.string().min(1).max(200_000),
  })
  .strict()
  .openapi('YoutubeAccountBody');
export type YoutubeAccountBody = z.infer<typeof YoutubeAccountBody>;
