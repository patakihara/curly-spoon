/**
 * Listening sessions: what plays on one device. Each of a user's devices keeps its own session,
 * never mixed with another's: a music queue and a spoken queue that podcasts and books share, the
 * queue the controls drive and the play history; the queue style is the person's own setting. A
 * session's `rev` goes up on every change to what it queues, and a write naming an older one is
 * refused, so two tabs on one device cannot overwrite each other. Where playback is in the
 * current item, and autoplay's pick, are kept as playback goes and leave `rev` alone, so a
 * progress report never makes a view stale.
 */
import { MediaRef, YoutubeFlag } from './play.js';
import { z } from './zod.js';

/** Which queue: music, or the spoken queue podcasts and audiobooks share. */
export const QueueType = z.enum(['music', 'spoken']).openapi('QueueType');
export type QueueType = z.infer<typeof QueueType>;

/**
 * Where Play next and Add to queue land. YouTube Music style: one list after the current item.
 * Spotify style: your queue first, then what is playing from an album or playlist. Auralis style: what
 * plays right after, what the queue plays from, what is lined up, then what keeps going.
 */
export const QueueStyle = z.enum(['youtube', 'spotify', 'auralis']).openapi('QueueStyle');
export type QueueStyle = z.infer<typeof QueueStyle>;

/** A session's revision: it goes up by one on every change to what it queues. */
export const Revision = z.number().int().nonnegative();
export type Revision = z.infer<typeof Revision>;

/**
 * One entry in a queue. `itemId` tells two entries of the same item apart, so a reorder or a
 * removal names exactly one. `chapter` says which entry of a book this is, by the index of the
 * chapter in its plan: a book enters the spoken queue as one entry per chapter. It is never a
 * position; where playback is within the current entry is the queue's `position`. `again` is set on an
 * entry that is there only because music's whole queue repeats, and counts how many times it has come
 * round: turning repeat off takes those still queued out.
 */
export const QueueItem = z
  .object({
    itemId: z.string().uuid(),
    ref: MediaRef,
    chapter: z.number().int().nonnegative().optional(),
    again: z.number().int().positive().optional(),
  })
  .openapi('QueueItem');
export type QueueItem = z.infer<typeof QueueItem>;

/** What a queue can be playing from: an album or a playlist, a podcast show or a book. */
export const PlayingFromKind = z
  .enum(['album', 'playlist', 'show', 'book'])
  .openapi('PlayingFromKind');
export type PlayingFromKind = z.infer<typeof PlayingFromKind>;

/** The album, playlist, show or book a queue is playing from. */
export const PlayingFrom = z
  .object({ kind: PlayingFromKind, ref: MediaRef })
  .openapi('PlayingFrom');
export type PlayingFrom = z.infer<typeof PlayingFrom>;

/**
 * Spotify style's "playing from": what the queue plays from, and what is left of it. `from` is
 * kept once `items` runs out: autoplay continues from it.
 */
export const QueueContext = z
  .object({ from: PlayingFrom, items: z.array(QueueItem) })
  .openapi('QueueContext');
export type QueueContext = z.infer<typeof QueueContext>;

/**
 * Where this device last was in a queue's current item, in milliseconds from its start, and when
 * it was there (milliseconds since the epoch). On resume, the newer of this and the item's
 * upstream progress wins: upstream progress is shared across a user's devices.
 */
export const QueuePosition = z
  .object({ ms: z.number().int().nonnegative(), takenAt: z.number().int() })
  .openapi('QueuePosition');
export type QueuePosition = z.infer<typeof QueuePosition>;

/**
 * One queue of this device's session. `current` is what plays, or would play again once this
 * queue is active: switching away pauses a queue and keeps its current item, and `position`, the
 * device's last position in it. Then `user`, your queue, in order, and `context`, playing-from,
 * which only Spotify style fills. `digest` names the digest whose own queue the spoken queue is
 * while one plays; null otherwise, and always on the music queue.
 */
export const Queue = z
  .object({
    type: QueueType,
    current: QueueItem.nullable(),
    position: QueuePosition.nullable(),
    user: z.array(QueueItem),
    context: QueueContext.nullable(),
    digest: z.string().nullable(),
    rev: Revision,
  })
  .openapi('Queue');
export type Queue = z.infer<typeof Queue>;

/**
 * One item played, newest last by `seq`, which numbers a session's plays from 0. Back makes the
 * newest one current again, in its own queue. `playedAt` is milliseconds since the epoch. `skipped`
 * marks an entry a jump passed over: listed, but never played, so Back does not return to it.
 */
export const HistoryEntry = z
  .object({
    seq: z.number().int().nonnegative(),
    queue: QueueType,
    ref: MediaRef,
    chapter: z.number().int().nonnegative().optional(),
    playedAt: z.number().int(),
    skipped: z.boolean().optional(),
  })
  .openapi('HistoryEntry');
export type HistoryEntry = z.infer<typeof HistoryEntry>;

/** Each queue's current item: what plays, or would play again once that queue is active. */
export const QueueCurrents = z
  .object({ music: QueueItem.nullable(), spoken: QueueItem.nullable() })
  .openapi('QueueCurrents');
export type QueueCurrents = z.infer<typeof QueueCurrents>;

/**
 * One device's listening session, as the session list shows it: the device, whether it is the
 * one asking, the queue the controls drive, the queue to land on after the current item when one
 * is pending, and each queue's current item.
 */
export const ListeningSession = z
  .object({
    deviceId: z.string(),
    deviceName: z.string(),
    thisDevice: z.boolean(),
    active: QueueType,
    switchAfterCurrent: QueueType.nullable(),
    currents: QueueCurrents,
    rev: Revision,
    updatedAt: z.number().int(),
  })
  .openapi('ListeningSession');
export type ListeningSession = z.infer<typeof ListeningSession>;

/** A user's listening sessions, one per device that has one. */
export const ListeningSessionList = z
  .object({ sessions: z.array(ListeningSession) })
  .openapi('ListeningSessionList');
export type ListeningSessionList = z.infer<typeof ListeningSessionList>;

/**
 * Where an item goes: play it now, put it next, add it to the end of its queue, or what its button
 * does (`default`).
 */
export const QueueHow = z.enum(['now', 'next', 'end', 'default']).openapi('QueueHow');
export type QueueHow = z.infer<typeof QueueHow>;

/**
 * What a queue row shows of its entry: its title, its artist, author or show (`sub`), and its
 * length in seconds; a book's chapter entry shows the chapter.
 */
export const EntryLabel = {
  title: z.string(),
  sub: z.string().nullable(),
  duration: z.number().nonnegative().nullable(),
  youtube: YoutubeFlag,
};

/** A queue entry as the queue page shows it: the entry and its label. */
export const QueueViewItem = z
  .object({ ...QueueItem.shape, ...EntryLabel })
  .openapi('QueueViewItem');
export type QueueViewItem = z.infer<typeof QueueViewItem>;

/** Playing-from as the queue page shows it: what it plays from, and its labelled entries left. */
export const QueueViewContext = z
  .object({ from: PlayingFrom, items: z.array(QueueViewItem) })
  .openapi('QueueViewContext');
export type QueueViewContext = z.infer<typeof QueueViewContext>;

/** Autoplay's kept pick for a queue, labelled: what plays once the queue runs out. */
export const QueueViewAutoplay = z
  .object({
    ref: MediaRef,
    chapter: z.number().int().nonnegative().optional(),
    ...EntryLabel,
  })
  .openapi('QueueViewAutoplay');
export type QueueViewAutoplay = z.infer<typeof QueueViewAutoplay>;

/** One play from the session's history, labelled. */
export const QueueViewPlayed = z
  .object({ ...HistoryEntry.shape, ...EntryLabel })
  .openapi('QueueViewPlayed');
export type QueueViewPlayed = z.infer<typeof QueueViewPlayed>;

/** How many of the newest plays the queue page lists. */
export const PLAYED_SHOWN = 20;

/**
 * One of this device's queues as the queue page shows it: the queue, every entry labelled, then
 * autoplay's kept pick (null when it keeps none; never worked out afresh for this answer), and the
 * session's newest plays, at most `PLAYED_SHOWN`, newest last.
 */
export const QueueView = z
  .object({
    type: QueueType,
    current: QueueViewItem.nullable(),
    position: QueuePosition.nullable(),
    user: z.array(QueueViewItem),
    context: QueueViewContext.nullable(),
    digest: z.string().nullable(),
    rev: Revision,
    autoplay: QueueViewAutoplay.nullable(),
    played: z.array(QueueViewPlayed).max(PLAYED_SHOWN),
  })
  .openapi('QueueView');
export type QueueView = z.infer<typeof QueueView>;
