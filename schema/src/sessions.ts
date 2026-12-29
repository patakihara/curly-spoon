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

/** The most entries an answer shows of each of a queue's lists; `more` counts those after them. */
export const QUEUE_SHOWN = 100;

/** Which queue: music, or the spoken queue podcasts and audiobooks share. */
export const QueueType = z.enum(['music', 'spoken']).openapi('QueueType');
export type QueueType = z.infer<typeof QueueType>;

/**
 * Where what is added lands, as `placement` has it for each style. YouTube Music style: one list after
 * the current item. Spotify style: what you add first, then the rest of what is playing from. Auralis
 * style: what plays right after, what the queue plays from, what is lined up, then what keeps going. In
 * all but Spotify style, Play on a whole thing takes the place of what the queue played from.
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

/** An album, a playlist, a show or a book an upstream holds, by its ref. */
export const PlayingFrom = z
  .object({ kind: PlayingFromKind, ref: MediaRef })
  .openapi('PlayingFrom');
export type PlayingFrom = z.infer<typeof PlayingFrom>;

/**
 * A whole thing as a queue names it, with its title, null when the server knows none. It has a `ref`,
 * or, for one of the person's own lists, whichever kind of list it is, `kind` is `playlist` and `list`
 * is its id, as `/lists/{id}` takes it.
 */
export const QueueFrom = z
  .object({
    kind: PlayingFromKind,
    ref: MediaRef.optional(),
    list: z.string().optional(),
    title: z.string().nullable(),
  })
  .openapi('QueueFrom');
export type QueueFrom = z.infer<typeof QueueFrom>;

/** What keeps a queue going once nothing is left in it: a show, a mix or a digest, or a radio. */
export const QueueGoingKind = z.enum(['show', 'playlist', 'radio']).openapi('QueueGoingKind');
export type QueueGoingKind = z.infer<typeof QueueGoingKind>;

/**
 * What keeps a queue going, named as `QueueFrom` names a whole thing: a show by its `ref`, or a mix or a
 * digest, `kind` `playlist`, by its `list`. Of a `radio`, `ref` is the song it was started from in the music
 * queue, and the episode or the show in the spoken one, and `title` that one's. It plays what is like it without
 * end (`AddedOf`).
 */
export const QueueGoing = z
  .object({ ...QueueFrom.shape, kind: QueueGoingKind })
  .openapi('QueueGoing');
export type QueueGoing = z.infer<typeof QueueGoing>;

/**
 * What a queue's entries came with, which each names by `group`: one play, or one add, of a whole thing.
 * The same album added twice makes two. Several loose songs or episodes one command adds, as an artist's
 * songs are, came with a whole thing too, whose `from` is null: a thing with no name. `shuffled` is whether it went in shuffled: once it is what music
 * plays from, that is what the session's `shuffle` says. Its id is the command's that added it
 * (`groupId`); of several things one command added, the others' are worked out from that.
 */
export const QueueGroup = z
  .object({ id: z.string(), from: QueueFrom.nullable(), shuffled: z.boolean() })
  .openapi('QueueGroup');
export type QueueGroup = z.infer<typeof QueueGroup>;

/** How a person put an entry in its queue: with Play next, or with Play last. */
export const Asked = z.enum(['next', 'last']).openapi('Asked');
export type Asked = z.infer<typeof Asked>;

/** What a queued entry has besides, each there only when it says something. */
const EntryMarks = {
  /** The whole thing it came with, by its id in the queue's `groups`. A single thing has none. */
  group: z.string().optional(),
  /** What put it there; nothing when it came with Play. Once a thing is reached, none of it has this. */
  asked: Asked.optional(),
  /**
   * Put last from the other queue. Once that one has nothing left but autoplay, all the entries `called`
   * play, in order, before the rest of this queue, and the controls move here (`switchAtEnd`).
   */
  called: z.boolean().optional(),
  /**
   * This queue's current item as it was paused, waiting behind what was put ahead of it. The queue may
   * have no `current` meanwhile; with nothing left ahead of it, it is that again.
   */
  paused: z.boolean().optional(),
  /**
   * Back went past it, so Next comes to it again. It is no part of what a person queued: an `add` that
   * plays now in this queue takes it out, or leaves it queued with the rest of its book or list of episodes.
   */
  back: z.boolean().optional(),
};

/** An entry of a queue, current or waiting, with how it came there. */
export const QueuedItem = z.object({ ...QueueItem.shape, ...EntryMarks }).openapi('QueuedItem');
export type QueuedItem = z.infer<typeof QueuedItem>;

/**
 * What a queue plays from: which of its `groups`, what that is (null as in the group), and what is left of
 * it, in order. It is kept once `items` runs out. In YouTube Music style `items` is always empty: the one
 * list, `user`, holds the rest too.
 *
 * Play on a whole thing makes it what the queue plays from. In Auralis and in YouTube Music style that is
 * in the place of what it played from before; in Spotify style the rest of that plays after it. In YouTube
 * Music style the queue played from any thing in `groups` it has reached too: the one its current item came
 * with, and each with entries queued and none of them `asked`.
 *
 * What was put next or last becomes the `context` only once it is reached: in Auralis style as its first
 * entry plays, the rest of it then being `items` and whatever waited behind it from the other lists being
 * `line`; in Spotify style once nothing is left of what the queue played from before; and in YouTube Music
 * style never.
 */
export const QueueContext = z
  .object({ group: z.string(), from: QueueFrom.nullable(), items: z.array(QueuedItem) })
  .openapi('QueueContext');
export type QueueContext = z.infer<typeof QueueContext>;

/** How many entries each of a queue's lists holds after those shown. */
export const QueueMore = z
  .object({
    user: z.number().int().nonnegative(),
    context: z.number().int().nonnegative(),
    line: z.number().int().nonnegative(),
  })
  .openapi('QueueMore');
export type QueueMore = z.infer<typeof QueueMore>;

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
 * One queue of this device's session. `current` is what plays, or would play again once this queue is
 * active: switching away pauses a queue and keeps its current item, and `position`, the device's last
 * position in it.
 *
 * After it the queue plays three lists, one after the other: `user`, what plays right after; `context`,
 * what it plays from; and `line`, what is lined up. Every style plays them in that order, and only where
 * an added item lands differs (`placement`). YouTube Music style fills `user` alone, Spotify style `user`
 * and `context`. Each shows its first `QUEUE_SHOWN` entries, and `more` counts the rest.
 *
 * With all three empty, `going` is the show, the list or the radio that keeps going; what it plays, like
 * whatever else autoplay plays then, are in the session's `upcoming`. `cleared` marks a queue Clear left with
 * its current item, which nothing follows by itself, `going` null, until something is played or added there.
 *
 * `digest` names the digest whose own queue the spoken queue is while one plays; null otherwise, and
 * always on the music queue.
 */
const QueueParts = {
  type: QueueType,
  position: QueuePosition.nullable(),
  going: QueueGoing.nullable(),
  cleared: z.boolean().optional(),
  groups: z.array(QueueGroup),
  more: QueueMore,
  digest: z.string().nullable(),
  rev: Revision,
};

/** One of this device's queues, its entries without their titles, as described above. */
export const Queue = z
  .object({
    ...QueueParts,
    current: QueuedItem.nullable(),
    user: z.array(QueuedItem),
    context: QueueContext.nullable(),
    line: z.array(QueuedItem),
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
  .object({ ...QueuedItem.shape, ...EntryLabel })
  .openapi('QueueViewItem');
export type QueueViewItem = z.infer<typeof QueueViewItem>;

/** What a queue plays from, as `QueueContext`, its entries labelled. */
export const QueueViewContext = z
  .object({ group: z.string(), from: QueueFrom.nullable(), items: z.array(QueueViewItem) })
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
 * One of this device's queues as the queue page shows it: the queue, as `Queue`, every entry labelled, then
 * autoplay's kept pick (null when it keeps none; never worked out afresh for this answer), and the
 * session's newest plays, at most `PLAYED_SHOWN`, newest last.
 */
export const QueueView = z
  .object({
    ...QueueParts,
    current: QueueViewItem.nullable(),
    user: z.array(QueueViewItem),
    context: QueueViewContext.nullable(),
    line: z.array(QueueViewItem),
    autoplay: QueueViewAutoplay.nullable(),
    played: z.array(QueueViewPlayed).max(PLAYED_SHOWN),
  })
  .openapi('QueueView');
export type QueueView = z.infer<typeof QueueView>;
