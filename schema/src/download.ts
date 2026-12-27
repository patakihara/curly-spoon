/**
 * What a device needs to keep a book or an episode, and play it with no connection: what it is, its files
 * and its chapters, as a plan of it has them, and where the person is in it. Asking starts no play, so what the
 * device plays meanwhile goes on.
 */
import { MediaRef, PlaybackChapter, PlaybackMeta, PlaybackTrack, Speed } from './play.js';
import { QueuePosition } from './sessions.js';
import { z } from './zod.js';

export const Download = z
  .object({
    /** The item's name now: an episode kept from YouTube before Audiobookshelf had it has another by then. */
    ref: MediaRef,
    meta: PlaybackMeta,
    /** Each file whole at its `url`, ranges and all, never a transcode. */
    tracks: z.array(PlaybackTrack).min(1),
    chapters: z.array(PlaybackChapter),
    speed: Speed.optional(),
    /** Where the person is in it, and since when; at 0 once finished, and absent when never begun. */
    place: QueuePosition.optional(),
  })
  .openapi('Download');
export type Download = z.infer<typeof Download>;
