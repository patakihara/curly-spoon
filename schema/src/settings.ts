/**
 * Each person's settings, the same on every device of theirs: the theme, autoplay on or off for
 * each queue, the queue style, whether they have finished first-run setup, and whether their
 * library shows everything the household has. A person who never
 * changed one has its default. A change names only what it changes, so two devices changing
 * different settings never undo each other; the last write of a setting wins.
 */
import { QueueStyle } from './sessions.js';
import { z } from './zod.js';

/** Light or dark from the system, unless the person picks one. */
export const Theme = z.enum(['system', 'light', 'dark']).openapi('Theme');
export type Theme = z.infer<typeof Theme>;

/**
 * Whether each queue autoplays once it runs out: music, and the spoken queue. A mix, a digest and a radio
 * go on whatever this says.
 */
export const AutoplaySwitches = z
  .object({ music: z.boolean(), spoken: z.boolean() })
  .openapi('AutoplaySwitches');
export type AutoplaySwitches = z.infer<typeof AutoplaySwitches>;

/** A person's settings, every one answered. */
export const Settings = z
  .object({
    theme: Theme,
    autoplay: AutoplaySwitches,
    queueStyle: QueueStyle,
    /** Whether this person has finished first-run setup; Setup then goes straight to Browse. */
    firstRunDone: z.boolean(),
    /** Whether this person's library lists everything indexed, not just their own. */
    showEveryonesLibrary: z.boolean(),
  })
  .openapi('Settings');
export type Settings = z.infer<typeof Settings>;

/**
 * The settings of a person who never changed one. user_settings' column DEFAULTs (migrations 15
 * and 17) repeat all but the queue style, for its copied rows.
 */
export const DEFAULT_SETTINGS: Settings = {
  theme: 'system',
  autoplay: { music: true, spoken: true },
  queueStyle: 'youtube',
  firstRunDone: false,
  showEveryonesLibrary: false,
};

/** A change to some autoplay switches: only those named change. */
export const AutoplaySwitchesChange = z
  .object({ music: z.boolean().optional(), spoken: z.boolean().optional() })
  .strict()
  .openapi('AutoplaySwitchesChange');
export type AutoplaySwitchesChange = z.infer<typeof AutoplaySwitchesChange>;

/** A change to some settings: only those named change, and an unknown one is refused. */
export const SettingsBody = z
  .object({
    theme: Theme.optional(),
    autoplay: AutoplaySwitchesChange.optional(),
    queueStyle: QueueStyle.optional(),
    firstRunDone: z.boolean().optional(),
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
    state: z.enum(['off', 'connected', 'expired']),
    /** When it last synced, in milliseconds since the epoch; null if it never has. */
    lastSyncedAt: z.number().int().nullable(),
  })
  .openapi('YoutubeAccount');
export type YoutubeAccount = z.infer<typeof YoutubeAccount>;

/** A YouTube sign-in, as a browser exports it: a Netscape `cookies.txt`, or a `Cookie` header. */
export const YoutubeAccountBody = z
  .object({ cookies: z.string().min(1).max(200_000) })
  .strict()
  .openapi('YoutubeAccountBody');
export type YoutubeAccountBody = z.infer<typeof YoutubeAccountBody>;
