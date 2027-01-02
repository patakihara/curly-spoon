/**
 * What a device needs to keep a book or an episode, and play it with no connection: what it is, its files
 * and its chapters, as a plan of it has them, and where the person is in it. Asking starts no play, so what the
 * device plays meanwhile goes on.
 */
import { MediaRef, PlaybackChapter, PlaybackMeta, PlaybackTrack, Speed } from './play.js';
import { QueuePosition } from './sessions.js';
import { z } from './zod.js';

/** What a device needs to keep a book or an episode and play it with no connection. */
export const Download = z
  .object({
    /**
     * The item's name now. An episode kept from YouTube before Audiobookshelf had it gets another once it has.
     */
    ref: MediaRef,
    meta: PlaybackMeta,
    /** Its files in order, each whole at its `url` and never a transcode. */
    tracks: z.array(PlaybackTrack).min(1),
    /** Its chapters in order; empty when it has none. */
    chapters: z.array(PlaybackChapter),
    /** How fast the person plays it. */
    speed: Speed.optional(),
    /** Where the person is in it, and since when: at 0 once finished, and left out when never begun. */
    place: QueuePosition.optional(),
    /** When they finished it, in milliseconds since the epoch; left out while they have not, or are in it again. */
    finishedAt: z.number().int().nonnegative().optional(),
  })
  .openapi('Download');
export type Download = z.infer<typeof Download>;

/** The most books and episodes a device is told to keep ahead: the one it is on, and three more. */
export const AHEAD_MAX = 4;

/** A book or an episode the spoken queue comes to. */
export const AheadItem = z
  .object({
    ref: MediaRef,
    kind: z.enum(['book', 'episode']),
    title: z.string(),
    /** Its author, or its podcast; null when none is known. */
    sub: z.string().nullable(),
    /** Where its picture is; null without one. */
    art: z.string().nullable(),
  })
  .openapi('AheadItem');
export type AheadItem = z.infer<typeof AheadItem>;

/** What this device's spoken queue plays next, to be kept before it does. */
export const Ahead = z
  .object({
    /** In the order they play. */
    items: z.array(AheadItem).max(AHEAD_MAX),
  })
  .openapi('Ahead');
export type Ahead = z.infer<typeof Ahead>;
