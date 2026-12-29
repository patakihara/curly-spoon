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

/** `music`; or `spoken`, which podcasts and books share. */
export const QueueType = z.enum(['music', 'spoken']).openapi('QueueType');
export type QueueType = z.infer<typeof QueueType>;

/**
 * How the person's queues behave: where what is added lands, and what a play takes the place of. It is one of
 * their settings. "The queues", at the top, has the table.
 *
 * - `youtube`: one list after the current item, as in YouTube Music.
 * - `spotify`: what was added first, then the rest of what the queue plays from, as in Spotify.
 * - `auralis`: what plays right after, then what the queue plays from, then what is lined up.
 */
export const QueueStyle = z.enum(['youtube', 'spotify', 'auralis']).openapi('QueueStyle');
export type QueueStyle = z.infer<typeof QueueStyle>;

/**
 * The session's revision. It goes up by one on every change to what is queued; a new place in what plays, or a
 * new pick of autoplay's, leaves it alone.
 */
export const Revision = z.number().int().nonnegative();
export type Revision = z.infer<typeof Revision>;

/** An entry of a queue. A book is queued as one entry for each chapter. */
export const QueueItem = z
  .object({
    /** The entry's own id, which commands name it by. It tells two entries of one item apart. */
    itemId: z.string().uuid(),
    ref: MediaRef,
    /**
     * Which chapter of a book the entry is, by its place among them, from 0; left out on anything else. It is
     * no position: that is the queue's `position`.
     */
    chapter: z.number().int().nonnegative().optional(),
    /**
     * There on an entry that is queued only because music's whole queue repeats: how many times it has come
     * round. Turning repeat off takes those still queued out.
     */
    again: z.number().int().positive().optional(),
  })
  .openapi('QueueItem');
export type QueueItem = z.infer<typeof QueueItem>;

/** What kind of whole thing it is. `playlist` is any of the person's own lists. */
export const PlayingFromKind = z
  .enum(['album', 'playlist', 'show', 'book'])
  .openapi('PlayingFromKind');
export type PlayingFromKind = z.infer<typeof PlayingFromKind>;

/** An album, a playlist, a show or a book, by its ref. */
export const PlayingFrom = z
  .object({ kind: PlayingFromKind, ref: MediaRef })
  .openapi('PlayingFrom');
export type PlayingFrom = z.infer<typeof PlayingFrom>;

/** A whole thing, as a queue names it: by its `ref`, or a list of the person's by `list`. */
export const QueueFrom = z
  .object({
    kind: PlayingFromKind,
    /** The album, the show or the book; left out on a list. */
    ref: MediaRef.optional(),
    /** The id of the list, as `GET /api/lists/{id}` takes it; left out on anything else. */
    list: z.string().optional(),
    /** What it is called; null when the server does not know. */
    title: z.string().nullable(),
  })
  .openapi('QueueFrom');
export type QueueFrom = z.infer<typeof QueueFrom>;

/** `show`; `playlist`, a mix or a digest; or `radio`. */
export const QueueGoingKind = z.enum(['show', 'playlist', 'radio']).openapi('QueueGoingKind');
export type QueueGoingKind = z.infer<typeof QueueGoingKind>;

/** What keeps a queue going once nothing is left in it. */
export const QueueGoing = z
  .object({
    ...QueueFrom.shape,
    kind: QueueGoingKind,
    /** The show, or what a radio was started from: a song, or an episode or a show. Left out on a mix or a digest. */
    ref: MediaRef.optional(),
  })
  .openapi('QueueGoing');
export type QueueGoing = z.infer<typeof QueueGoing>;

/**
 * What some of a queue's entries came with: one play, or one add, of a whole thing. The same album added twice
 * makes two.
 */
export const QueueGroup = z
  .object({
    /**
     * What the entries name it by, in `group`. Of the first thing a command adds it is the command's own id.
     */
    id: z.string(),
    /**
     * What it is; null for several loose songs or episodes one command added, as an artist's songs are, which
     * are a whole thing with no name.
     */
    from: QueueFrom.nullable(),
    /**
     * Whether it went in shuffled. Once it is what music plays from, that is what the session's `shuffle` says.
     */
    shuffled: z.boolean(),
  })
  .openapi('QueueGroup');
export type QueueGroup = z.infer<typeof QueueGroup>;

/** How the person put an entry in its queue: with Play next (`next`), or with Play last (`last`). */
export const Asked = z.enum(['next', 'last']).openapi('Asked');
export type Asked = z.infer<typeof Asked>;

// What a queued entry has besides, each there only when it says something.
const EntryMarks = {
  /** The whole thing it came with, one of the queue's `groups`; left out on a single thing. */
  group: z.string().optional(),
  /** What put it there; left out when it came with Play. Once a thing is reached, none of it has this. */
  asked: Asked.optional(),
  /**
   * True when it was put last from the other queue. Once that one has nothing left but autoplay, all the
   * entries `called` play, in order, before the rest of this queue, and the controls move here
   * (`switchAtEnd`).
   */
  called: z.boolean().optional(),
  /**
   * True on this queue's current item as it was paused, waiting behind what was put ahead of it. The queue
   * may have no `current` meanwhile; with nothing left ahead of it, it is that again.
   */
  paused: z.boolean().optional(),
  /**
   * True when Back went past it, so that Next comes to it again. It is no part of what a person queued: an
   * `add` that plays now in this queue takes it out, or leaves it queued with the rest of its book or list of
   * episodes.
   */
  back: z.boolean().optional(),
};

/** An entry of a queue, current or waiting, with how it came there. */
export const QueuedItem = z.object({ ...QueueItem.shape, ...EntryMarks }).openapi('QueuedItem');
export type QueuedItem = z.infer<typeof QueuedItem>;

/**
 * What a queue plays from, and what is left of it. It is kept once `items` runs out.
 *
 * Play on a whole thing makes it what the queue plays from. In `auralis` and `youtube` style that is in the
 * place of what it played from before; in `spotify` style the rest of that plays after it. In `youtube` style
 * the queue plays, besides, from any thing in `groups` it has reached: the one its current item came with, and
 * each with entries queued and none of them `asked`.
 *
 * What was put next or last becomes the `context` only once it is reached: in `auralis` style as its first
 * entry plays, the rest of it then being `items`, and whatever waited behind it from the other lists being
 * `line`; in `spotify` style once nothing is left of what the queue played from before; and in `youtube` style
 * never.
 */
export const QueueContext = z
  .object({
    /** Which of the queue's `groups` it is. */
    group: z.string(),
    /** What that is; null as in the group. */
    from: QueueFrom.nullable(),
    /**
     * What is left of it, in order: its first 100 entries. Always empty in `youtube` style, whose one list,
     * `user`, holds the rest too.
     */
    items: z.array(QueuedItem),
  })
  .openapi('QueueContext');
export type QueueContext = z.infer<typeof QueueContext>;

/** How many entries each of a queue's lists holds after the 100 that are shown. */
export const QueueMore = z
  .object({
    /** After those of `user`. */
    user: z.number().int().nonnegative(),
    /** After those of `context.items`. */
    context: z.number().int().nonnegative(),
    /** After those of `line`. */
    line: z.number().int().nonnegative(),
  })
  .openapi('QueueMore');
export type QueueMore = z.infer<typeof QueueMore>;

/**
 * A place in an item, and when somebody was there. Of two, the later one counts, whichever device it is from.
 */
export const QueuePosition = z
  .object({
    /** In milliseconds from the start of the whole item: of the book, not of the chapter. */
    ms: z.number().int().nonnegative(),
    /** When it was, in milliseconds since the epoch. */
    takenAt: z.number().int(),
  })
  .openapi('QueuePosition');
export type QueuePosition = z.infer<typeof QueuePosition>;

const QueueParts = {
  type: QueueType,
  /** Where the person is in the `current` item; null when nowhere yet, or with none. */
  position: QueuePosition.nullable(),
  /**
   * What keeps the queue going once its three lists are empty; null when nothing does but autoplay. What
   * plays then is in the session's `upcoming`.
   */
  going: QueueGoing.nullable(),
  /**
   * True on a queue that Clear left with its current item alone, which nothing follows by itself, until
   * something is played or added there.
   */
  cleared: z.boolean().optional(),
  /** The whole things its entries came with, in no order. */
  groups: z.array(QueueGroup),
  more: QueueMore,
  /**
   * The id of the digest whose own queue this is, while one plays; null otherwise, and always on the music
   * queue.
   */
  digest: z.string().nullable(),
  rev: Revision,
};

/**
 * A queue of this device. After its current item it plays three lists, one after the other: `user`, then
 * `context`, then `line`. Every style plays them in that order; only where an added item lands differs.
 * `youtube` style fills `user` alone, and `spotify` style `user` and `context`. Each shows its first 100
 * entries, and `more` counts the rest.
 */
export const Queue = z
  .object({
    ...QueueParts,
    /**
     * What plays, or would play again once this queue is active: switching away pauses a queue and keeps its
     * current item. Null when there is none.
     */
    current: QueuedItem.nullable(),
    /** What plays right after the current item, in order. */
    user: z.array(QueuedItem),
    /** What the queue plays from; null when it plays from nothing. */
    context: QueueContext.nullable(),
    /** What is lined up after that, in order. Only `auralis` style fills it. */
    line: z.array(QueuedItem),
  })
  .openapi('Queue');
export type Queue = z.infer<typeof Queue>;

/** An item played. */
export const HistoryEntry = z
  .object({
    /** The place of the play in the session's history, from 0. A later play has a greater one. */
    seq: z.number().int().nonnegative(),
    queue: QueueType,
    ref: MediaRef,
    /** Which chapter of a book it was, by its place among them, from 0; left out on anything else. */
    chapter: z.number().int().nonnegative().optional(),
    /** When, in milliseconds since the epoch. */
    playedAt: z.number().int(),
    /** True on an entry a jump passed over: listed, and never played, so Back does not return to it. */
    skipped: z.boolean().optional(),
  })
  .openapi('HistoryEntry');
export type HistoryEntry = z.infer<typeof HistoryEntry>;

/** What each queue is on. */
export const QueueCurrents = z
  .object({
    /** What plays, or would play again once the music queue is active; null when there is nothing. */
    music: QueueItem.nullable(),
    /** The same of the spoken queue; null when there is nothing. */
    spoken: QueueItem.nullable(),
  })
  .openapi('QueueCurrents');
export type QueueCurrents = z.infer<typeof QueueCurrents>;

/** What plays on a device, in short. */
export const ListeningSession = z
  .object({
    /** The device, as `GET /api/devices` lists it. */
    deviceId: z.string(),
    /** What the device is called. */
    deviceName: z.string(),
    /** Whether it is the one asking. */
    thisDevice: z.boolean(),
    /** The queue its controls drive. */
    active: QueueType,
    /** The queue playback moves to after the current item; null when it stays. */
    switchAfterCurrent: QueueType.nullable(),
    currents: QueueCurrents,
    rev: Revision,
    /** When it last changed, in milliseconds since the epoch. */
    updatedAt: z.number().int(),
  })
  .openapi('ListeningSession');
export type ListeningSession = z.infer<typeof ListeningSession>;

/** What plays on the person's devices. */
export const ListeningSessionList = z
  .object({
    /** One for each device that has one. */
    sessions: z.array(ListeningSession),
  })
  .openapi('ListeningSessionList');
export type ListeningSessionList = z.infer<typeof ListeningSessionList>;

/**
 * `now`, Play; `next`, Play next; `end`, Play last; or `default`, whatever the item's plain button does
 * (`AddCommand`).
 */
export const QueueHow = z.enum(['now', 'next', 'end', 'default']).openapi('QueueHow');
export type QueueHow = z.infer<typeof QueueHow>;

// What a row of a queue shows of its entry.
export const EntryLabel = {
  /**
   * Of the song, the episode or the book, or of the chapter where the entry is one. Empty when it cannot be
   * read now.
   */
  title: z.string(),
  /**
   * Its artists, its show or its authors, in one line, or the book's title where the entry is a chapter; null
   * when nobody is named, or it cannot be read now.
   */
  sub: z.string().nullable(),
  /** How long the entry is, in seconds: the chapter, where it is one. Null when it is not known. */
  duration: z.number().nonnegative().nullable(),
  youtube: YoutubeFlag,
};

/** An entry of a queue, with what a row shows of it. */
export const QueueViewItem = z
  .object({ ...QueuedItem.shape, ...EntryLabel })
  .openapi('QueueViewItem');
export type QueueViewItem = z.infer<typeof QueueViewItem>;

/** What a queue plays from, as `QueueContext` has it, each entry with what a row shows of it. */
export const QueueViewContext = z
  .object({
    /** Which of the queue's `groups` it is. */
    group: z.string(),
    /** What that is; null as in the group. */
    from: QueueFrom.nullable(),
    /**
     * What is left of it, in order: its first 100 entries. Always empty in `youtube` style, whose one list,
     * `user`, holds the rest too.
     */
    items: z.array(QueueViewItem),
  })
  .openapi('QueueViewContext');
export type QueueViewContext = z.infer<typeof QueueViewContext>;

/** What autoplay has picked to play once the queue runs out, with what a row shows of it. */
export const QueueViewAutoplay = z
  .object({
    ref: MediaRef,
    /** Which chapter of a book it is, by its place among them, from 0; left out on anything else. */
    chapter: z.number().int().nonnegative().optional(),
    ...EntryLabel,
  })
  .openapi('QueueViewAutoplay');
export type QueueViewAutoplay = z.infer<typeof QueueViewAutoplay>;

/** A play from the session's history, with what a row shows of it. */
export const QueueViewPlayed = z
  .object({ ...HistoryEntry.shape, ...EntryLabel })
  .openapi('QueueViewPlayed');
export type QueueViewPlayed = z.infer<typeof QueueViewPlayed>;

/** How many of the newest plays the queue page lists. */
export const PLAYED_SHOWN = 20;

/** A queue of this device, as `Queue` has it, with what each row shows. */
export const QueueView = z
  .object({
    ...QueueParts,
    /**
     * What plays, or would play again once this queue is active: switching away pauses a queue and keeps its
     * current item. Null when there is none.
     */
    current: QueueViewItem.nullable(),
    /** What plays right after the current item, in order. */
    user: z.array(QueueViewItem),
    /** What the queue plays from; null when it plays from nothing. */
    context: QueueViewContext.nullable(),
    /** What is lined up after that, in order. Only `auralis` style fills it. */
    line: z.array(QueueViewItem),
    /** What autoplay has picked to play once the queue runs out; null when it has picked nothing yet. */
    autoplay: QueueViewAutoplay.nullable(),
    /** The session's newest plays, of both queues, at most 20, the newest last. */
    played: z.array(QueueViewPlayed).max(PLAYED_SHOWN),
  })
  .openapi('QueueView');
export type QueueView = z.infer<typeof QueueView>;
