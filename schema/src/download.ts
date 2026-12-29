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
  })
  .openapi('Download');
export type Download = z.infer<typeof Download>;
