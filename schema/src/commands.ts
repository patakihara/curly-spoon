/**
 * What a player tells its session, and what the session answers. Every change to a device's queues
 * is a command, sent as it happens or later, once a player that was offline is back: each has its own
 * id, so one sent twice applies once, and the time it happened. The answer is the session whole,
 * with what plays next ready to play, so a player plays on without asking.
 */
import { EpisodeSeed, PodcastSort } from './library.js';
import { MediaRef, PlaybackTrack, Speed, SpeedRate } from './play.js';
import {
  EntryLabel,
  QueuedItem,
  QueueHow,
  QueueItem,
  QueuePosition,
  QueueStyle,
  QueueType,
  QueueView,
  Revision,
} from './sessions.js';
import { z } from './zod.js';

/** The most commands sent at once; a player with more waiting sends them in parts, in order. */
export const COMMANDS_MAX = 200;

/**
 * The most items one `add` names. Those of a list Auralis does not hold go in one command, as only the
 * items of one are one thing; a whole thing named by `of` may hold any number.
 */
export const ADD_MAX = 500;

/** The most queued entries `upcoming` lists, ahead of autoplay's picks. */
export const UPCOMING_QUEUED = 20;

/** The most picks autoplay keeps for a queue, all of which `upcoming` lists. */
export const UPCOMING_PICKS = 10;

/**
 * Music's repeat: `off`; `queue`, the whole queue over and over; or `one`, one song, which the player loops
 * itself.
 */
export const RepeatMode = z.enum(['off', 'queue', 'one']).openapi('RepeatMode');
export type RepeatMode = z.infer<typeof RepeatMode>;

// What every command has.
const Made = {
  /** The command's own, a UUID the player makes. One sent twice applies once. */
  id: z.string().uuid(),
  /**
   * When it happened, in milliseconds since the epoch by the player's own clock (`sentAt`). A time still to
   * come counts as now.
   */
  at: z.number().int().nonnegative(),
};

/** An entry's id, as the session's answers give it or as the player made it in an `add`. */
const EntryId = z.string().uuid();

/** An item to add. */
export const AddedRef = z
  .object({
    ref: MediaRef,
    /**
     * The id its entry is to get, a UUID the player makes, for an item that goes in as one entry: a song or an
     * episode. Later commands can then name it before the server has answered. Without it, and for an item that
     * goes in as several, the ids are worked out from the command's ("Playing with no connection", at the top).
     * An id another entry has already is not taken: the command's result names the entries as they are.
     */
    itemId: EntryId.optional(),
  })
  .openapi('AddedRef');
export type AddedRef = z.infer<typeof AddedRef>;

/**
 * What an `add` is of. A `list` is any of the person's own lists; a `radio` is what is like a song, an episode
 * or a podcast, without end.
 */
export const AddedOfKind = z
  .enum(['album', 'book', 'podcast', 'list', 'radio'])
  .openapi('AddedOfKind');
export type AddedOfKind = z.infer<typeof AddedOfKind>;

/**
 * The whole thing an `add` is of: the page an item was tapped on, or what is added whole. The server reads what
 * it holds as the command applies, so a list edited while a player was offline goes in as it is now.
 *
 * A radio plays on from what it is started from. A song's plays in the music queue: that song, then songs like
 * it without end, those the household owns and YouTube Music's radio by turns, or owned ones alone while
 * nothing can be streamed. An episode's or a podcast's plays in the spoken queue: that episode, from where the
 * person is in it, or what Play on the podcast plays, then an episode each of similar podcasts, followed or not,
 * by turns without end. What plays is autoplay's picks, listed in `upcoming` as they are worked out, whether
 * that queue's autoplay is on or off. Of an episode's the first come some seconds after it was started, and the
 * rest soon after. Only when no source has anything does the queue stop.
 *
 * An episode of a podcast the person does not follow plays straight from the podcast's feed. Its ref is `abs:feed-…`,
 * an episode Auralis alone has: its place is kept, and it can be played, queued, downloaded and marked played
 * as any other, but it is in no library, search or list, and playing it follows nothing.
 *
 * To start one, send an `add` with `how` `now`, `of` the radio, and `refs` the same song, episode or podcast, with
 * the `itemId` its entry is to get, or nothing. It plays on where it is if its queue is on it already. The
 * queue's `going` is the radio from then on. It takes the place of what the queue played from, but in `spotify`
 * style, where the rest of that plays before the radio goes on. Repeat of music's whole queue is turned off by
 * a song's, and turned on again holds the radio back for as long as it is on. Whatever is put next or last
 * plays first, and then the radio goes on as if nothing had been in between. `episodeRadio` in `GET
 * /api/health` says that the server has an episode's; one without it answers `not_found`.
 *
 * Another radio, or in the spoken queue a mix, takes its place, and Clear ends it. Play on anything else in its
 * queue ends it in `youtube` and `spotify` style; in `auralis` style that plays first, and the radio goes on after it, but
 * Play on a podcast's own page takes a spoken one's place.
 */
export const AddedOf = z
  .object({
    kind: AddedOfKind,
    /** The album, the book or the podcast, or what a radio starts from. Needed for any `kind` but `list`. */
    ref: MediaRef.optional(),
    /** The list's id. Needed when `kind` is `list`. */
    list: z.string().optional(),
    /**
     * The tapped item's index in the thing as the player showed it. It tells apart one the thing holds twice,
     * counting only when that item is there. And once the thing no longer holds the item, that item still
     * plays, then what is there now from that place on; without `at`, it plays on its own.
     */
    at: z.number().int().nonnegative().optional(),
    /**
     * How the page of a podcast is sorted: what stands below on it plays next. Play on the podcast begins at its
     * top while no listen of it is under way, and a listen under way that goes on turns to this order. Without
     * it, the order the person has for the podcast counts, and a listen under way keeps its own.
     */
    sort: PodcastSort.optional(),
    /**
     * The page's own `seed`, of its random order, which counts even if the podcast was shuffled again since.
     * Without it, the order it has now does.
     */
    seed: EpisodeSeed.optional(),
  })
  .openapi('AddedOf');
export type AddedOf = z.infer<typeof AddedOf>;

/**
 * Items put into their queue as one block, in the order given; all of one queue, else the command is dropped.
 * `how` is Play (`now`), Play next (`next`), Play last (`end`), or whatever the item's plain button does
 * (`default`): with nothing playing it plays; while music plays, a song goes next and an album or a list of
 * songs last, and while a podcast or a book plays, either plays now; an episode, a book or a list of them goes
 * next. With nothing playing, all four play. Where each lands is by the queue's style ("The queues", at the
 * top).
 *
 * Several songs, or several episodes, are one whole thing, as an album is, but with no name: an artist's songs,
 * or a list Auralis does not hold. Its group is `from` null. With an album or a book among them, each item is
 * its own.
 *
 * Play on a whole thing takes the place of what the queue played from, in all but `spotify` style: what is left
 * of that goes, and what was added stays. So does Play on a podcast, or on an episode on its podcast's page; an
 * episode from elsewhere takes the place of nothing.
 *
 * What of the spoken queue it cuts short goes back to the front of the rest of what it came with, under the id
 * it had and at its position, while that rest stays queued: a chapter of a book, or an episode of a list. After
 * a Back so does all that was gone back past in it. One within 30 seconds of its end, by the last `position`
 * told, does not, and neither does a song.
 *
 * With `of`, `refs` holds the one item tapped in it, or nothing for the whole thing, which naming the thing
 * itself says too:
 *
 * | To play | `refs` | `of` |
 * |---|---|---|
 * | a song or an episode from anywhere | it | |
 * | an album or a book, whole | the album or book | |
 * | a song on its album's page | the song | the album |
 * | an episode on its podcast's page | the episode | the podcast |
 * | a podcast: its latest listen goes on, or one begins at the top of its page | the podcast | the podcast |
 * | a list, whole | nothing | the list |
 * | a song or an episode on a list's page | it | the list |
 * | a title of a mix or a digest | the title | the list |
 * | a song, an episode or a podcast, then its radio | the same, or nothing | the radio |
 *
 * `of` counts for a tapped item only when the command comes out as Play: the item plays, and the rest of the
 * thing after it is what the queue plays from; those before it neither play nor count as passed over. After an
 * episode come those below it on its podcast's page, in the order of `sort`, else of the one the person has for the
 * podcast: older ones on a page with the newest first, once one that came out since was offered. An episode played from anywhere else goes on so too. Finished
 * ones are passed over, unless the one it began with was finished too. Put next
 * or last, the item is a single one and `of` says nothing. So a page can send it with any button. A list of
 * episodes or books goes in without what is played already, but for the one tapped, which starts over. A mix
 * plays one chapter or episode, that of the title whose turn it is or of the title tapped, and keeps the queue
 * going from then on; its coming turns are autoplay's. In `youtube` and `spotify` style Play on anything else spoken
 * ends it. It has no end, so put next or last while something plays it is not found. A digest is a mix in all of
 * this; the item tapped is one of its podcasts, or a new episode of one, and Play on it again begins it anew, with
 * what was jumped past in it back. A radio has no end either, so put next or
 * last while something plays it is not found, and nor is one of an album or a book.
 *
 * While what is played, or added, is kept shuffled (`shuffle`), it goes in shuffled: `start`, or the item
 * tapped, plays first, else one picked by chance, and none is passed over. Several loose songs go by the
 * session's own shuffle, which is what `shuffle` changes while music plays from no album and no list: while it
 * is on, those played now go in shuffled, and those added last but in `auralis` style. An offline player sends
 * its own choice: this, then `shuffle` with its `order`.
 */
export const AddCommand = z
  .object({
    ...Made,
    type: z.literal('add'),
    /**
     * The items, at most 500; none, or the one tapped, with `of`. Those of a list Auralis does not hold go in
     * one command, as only the items of one are one thing.
     */
    refs: z.array(AddedRef).max(ADD_MAX),
    how: QueueHow,
    /**
     * For several `refs` played now: the index of the one that becomes current. Those before it count as passed
     * over, as `jump` passes them.
     */
    start: z.number().int().nonnegative().optional(),
    /**
     * Where to start a lone book or episode played now, in milliseconds from its start (past its end, a book's
     * last chapter starts). Without it, it starts where the person is in it, or over when it is finished. A
     * book enters from the chapter that falls in: those before it neither played nor were skipped, and are
     * reached by a `position` with `backTo`, by `started`, or by this again with another `from`. One the spoken
     * queue is on already plays on there, as the same play; in another of its chapters that is a seek, as
     * `started` has it, and what was put next stays right after it. Any other `add` ignores this.
     */
    from: z.number().int().nonnegative().optional(),
    /**
     * Plays the one book or podcast in `refs` in another listen of it than the latest; with `how` `now`, and
     * without `of` or `from`. The id of one of the page's `listens` goes on with that one, from its own place,
     * whatever newer place another listen or Audiobookshelf has, and in a podcast what follows is what follows in
     * it. `new`, for a book, starts it again from its beginning. Either is the title's latest listen from then
     * on, unless another was heard after `at`, and the listens before it keep their places. It is a new play,
     * even of the book or episode playing. One the server does not know, or a book it cannot start, is not
     * found.
     */
    listen: z.string().min(1).optional(),
    /** What the items are of. */
    of: AddedOf.optional(),
    /**
     * How the albums and lists of songs added go in, shuffled or in their order, whatever they were kept as,
     * and they are kept so from then on: a page's Shuffle button plays the thing with it `true`. It says
     * nothing of loose songs, a book or a podcast.
     */
    shuffle: z.boolean().optional(),
  })
  .openapi('AddCommand');
export type AddCommand = z.infer<typeof AddCommand>;

/** Next: what follows the current item plays, the first of `upcoming`. */
export const NextCommand = z.object({ ...Made, type: z.literal('next') }).openapi('NextCommand');
export type NextCommand = z.infer<typeof NextCommand>;

/**
 * Back: what played before the current item plays again, under the command's own id. A chapter or an episode
 * goes on where it was left, or starts again when that was within 30 seconds of its end; a song starts again. The
 * item left waits right after it (`back`), and Next goes through what Back went past, in order, before the rest,
 * also where that is in the other queue, which `switchAfterCurrent` does not say. Once something new plays, the
 * item first left counts as what played last.
 */
export const BackCommand = z.object({ ...Made, type: z.literal('back') }).openapi('BackCommand');
export type BackCommand = z.infer<typeof BackCommand>;

/** An entry of a queue, or one of autoplay's picks, plays now. Those before it are passed over. */
export const JumpCommand = z
  .object({
    ...Made,
    type: z.literal('jump'),
    itemId: EntryId,
    /**
     * The current entry's own coming round, last in `upcoming` while music's whole queue repeats, is named by
     * its `again`, as in `started`. Without it, a jump to the current entry changes nothing.
     */
    again: z.number().int().positive().optional(),
  })
  .openapi('JumpCommand');
export type JumpCommand = z.infer<typeof JumpCommand>;

/**
 * The player moved on by itself to this entry. An id the session does not know is looked for by `ref` and
 * `chapter`, and plays now when it is not in line: what really played always counts.
 *
 * Right after a `back`, it is what the player went back to. When `back` led to something else, that was passed
 * over before it was ever heard, and the queue goes back further, to the newest play of `ref`.
 *
 * Another chapter of the book that plays is where a seek went, and a seek is no play. Forward, the chapter left
 * is over; those passed over leave the queue, neither played nor skipped, and all else stays, so what was put
 * next is right after the chapter come to. That has the id it is queued under. With nothing of the book queued
 * any more, what follows in it is queued again, but in a mix's turn, which is the one chapter: the next title
 * plays after it. Back, it does as `backTo` of `position` says.
 */
export const StartedCommand = z
  .object({
    ...Made,
    type: z.literal('started'),
    /** The entry's id, as `upcoming` has it. */
    itemId: EntryId,
    /** What the entry is of. */
    ref: MediaRef,
    /** Which chapter of the book, as the entry has it; left out on anything else. */
    chapter: z.number().int().nonnegative().optional(),
    /**
     * While music's whole queue repeats, an entry comes round under the same id. This is the entry's own, as
     * `upcoming` lists it, or one more each round for a player offline, and tells the rounds apart: the current
     * entry started with a greater one than it has is a new play of it, and with the same, or none, is what
     * plays already.
     */
    again: z.number().int().positive().optional(),
  })
  .openapi('StartedCommand');
export type StartedCommand = z.infer<typeof StartedCommand>;

/**
 * Where the device was in an entry. Send one every 10 seconds or so while it plays, at each pause and seek, and
 * at its end. The newest wins. One for an entry no queue holds any more is `gone`, and its `listened` is lost.
 */
export const PositionCommand = z
  .object({
    ...Made,
    type: z.literal('position'),
    itemId: EntryId,
    /** In milliseconds from the start of the whole item: of the book, not of the chapter. */
    ms: z.number().int().nonnegative(),
    /** The seconds spent listening since the last one told. */
    listened: z.number().nonnegative(),
    /** Whether it was paused then. No answer says so again: whether to play on is the player's to remember. */
    paused: z.boolean(),
    /**
     * Says that the device went back to before the chapter its queue is on (`itemId`, a chapter of a book), and
     * is the id, a UUID the player makes, that the chapter `ms` falls in goes under from now on; the next
     * `position` names it so. A seek is no play: the queue moves back there, history is left alone, and the
     * chapters gone back over are queued after it again, in order, the one left under the id it had, in front
     * of the rest of the book and behind what was put next.
     *
     * With `ms` in that same chapter it only takes the new id. It is ignored anywhere else, and on a position
     * older than one told already. Without it a position moves no queue, though one outside the entry's
     * chapter is where the person then is in the book; going forward is `started`, then a `position`.
     */
    backTo: EntryId.optional(),
  })
  .openapi('PositionCommand');
export type PositionCommand = z.infer<typeof PositionCommand>;

/** Entries taken out of their queues; never a current item, which `next` leaves. */
export const RemoveCommand = z
  .object({
    ...Made,
    type: z.literal('remove'),
    /** At least one. */
    itemIds: z.array(EntryId).min(1),
  })
  .openapi('RemoveCommand');
export type RemoveCommand = z.infer<typeof RemoveCommand>;

/**
 * An entry moved within its queue. It joins the list it is dropped in, and leaves its group when it is dropped
 * outside it. It takes on the `asked` of the entry it is put before (or, at the end, behind); beside one with
 * none it loses its own, unless it is still in its group.
 */
export const MoveCommand = z
  .object({
    ...Made,
    type: z.literal('move'),
    itemId: EntryId,
    /**
     * The entry it goes right before; null for the end, which is that of the last of the queue's lists that
     * holds anything.
     */
    before: EntryId.nullable(),
  })
  .openapi('MoveCommand');
export type MoveCommand = z.infer<typeof MoveCommand>;

/**
 * Everything after a queue's current item taken out, from all three lists, and what it plays from; the
 * current item stays, as does one `paused`. Nothing follows it by itself from then on (`cleared`): no autoplay,
 * no repeat of the queue, no more of a mix, a digest or a radio, until something is played or added there. A
 * seek, a step and a switch add nothing. With the queue that plays, what was to play after it in the other one
 * (`switchAfterCurrent`, `called`) waits there.
 */
export const ClearCommand = z
  .object({ ...Made, type: z.literal('clear'), queue: QueueType })
  .openapi('ClearCommand');
export type ClearCommand = z.infer<typeof ClearCommand>;

/**
 * The queue the controls drive from now on. It comes back as it was left, on the item
 * it was `paused` on; what was put next there meanwhile plays right after that.
 */
export const SwitchCommand = z
  .object({ ...Made, type: z.literal('switch'), queue: QueueType })
  .openapi('SwitchCommand');
export type SwitchCommand = z.infer<typeof SwitchCommand>;

/**
 * Music's shuffle, on or off, kept for the album or list music plays from (its group), or for the session with
 * none, or with several loose songs. It moves what is left of that; in `youtube` and `spotify` style,
 * all that is queued, each list within itself. Off puts the entries back in their own order.
 */
export const ShuffleCommand = z
  .object({
    ...Made,
    type: z.literal('shuffle'),
    /** Whether it is shuffled from now on. */
    on: z.boolean(),
    /**
     * A player online leaves this out, and the server picks the order. One that shuffled offline sends the
     * order it plays the entries it knows in. Those it leaves out, as the ones past what it was shown, come
     * after them, in each list, in an order the server picks.
     */
    order: z.array(EntryId).optional(),
  })
  .openapi('ShuffleCommand');
export type ShuffleCommand = z.infer<typeof ShuffleCommand>;

/**
 * Music's repeat, set. While `queue`, each entry of what music plays from that ends, or is passed over,
 * goes in again, `again` one more, right behind the last of its group; what was added plays once, in
 * between, and nothing lined up or picked by autoplay is reached. In `youtube` style, and with nothing
 * to play from, that is all music holds, and each goes to the end. `one` the player does by itself.
 */
export const RepeatCommand = z
  .object({ ...Made, type: z.literal('repeat'), mode: RepeatMode })
  .openapi('RepeatCommand');
export type RepeatCommand = z.infer<typeof RepeatCommand>;

/**
 * How fast the person plays a book, or a podcast's episodes, from now on and on every device. It changes no queue.
 * The newest `at` wins, whichever device it is from.
 */
export const SpeedCommand = z
  .object({
    ...Made,
    type: z.literal('speed'),
    /** The book or the podcast, as an entry's or a plan's `speed` names it. */
    of: MediaRef,
    rate: SpeedRate,
  })
  .openapi('SpeedCommand');
export type SpeedCommand = z.infer<typeof SpeedCommand>;

/** A change to a device's session. `type` says which. */
export const Command = z
  .discriminatedUnion('type', [
    AddCommand,
    NextCommand,
    BackCommand,
    JumpCommand,
    StartedCommand,
    PositionCommand,
    RemoveCommand,
    MoveCommand,
    ClearCommand,
    SwitchCommand,
    ShuffleCommand,
    RepeatCommand,
    SpeedCommand,
  ])
  .openapi('Command');
export type Command = z.infer<typeof Command>;

/** What is wrong with what an `add` names; null for nothing. */
function misnamed({ refs, of, how, from, listen }: AddCommand): string | null {
  if (listen !== undefined) {
    const isAlone = refs.length === 1 && of === undefined && from === undefined && how === 'now';
    return isAlone ? null : 'a listen of one book or podcast, played now';
  }
  if (of === undefined) return refs.length === 0 ? 'nothing to add' : null;
  if (refs.length > 1) return 'one item of a thing, or none';
  const named = of.kind === 'list' ? of.list : of.ref;
  return named === undefined ? 'a list by its id, any other thing by its ref' : null;
}

/** What a player did, in order. */
export const CommandsBody = z
  .object({
    /**
     * The session's `rev` as last seen: when it has changed since, `stale_revision` answers and nothing
     * applies. A player that sends a log of what it did leaves it out, and never gets that.
     */
    rev: Revision.optional(),
    /**
     * Whose doing they were, the session's `person`. When somebody else is signed in now, `other_person`
     * answers and nothing applies. Send it with what was done offline.
     */
    person: z.string().optional(),
    /**
     * The player's own clock as it sends them, in milliseconds since the epoch. Every `at` is moved by how far
     * that is from the server's.
     */
    sentAt: z.number().int().nonnegative(),
    /**
     * 1 to 200, in the order they happened. A player with more waiting sends them in parts. An `add` names what
     * it adds: `refs`, or `of` with at most one of `refs`, `of` having `list` when its `kind` is `list` and
     * `ref` otherwise; one with `listen` has one of `refs`, `how` `now`, and neither `of` nor `from`. One that
     * does not is `bad_request`, and none applies.
     */
    commands: z
      .array(Command)
      .min(1)
      .max(COMMANDS_MAX)
      .superRefine((commands, ctx) => {
        for (const [at, command] of commands.entries()) {
          const message = command.type === 'add' ? misnamed(command) : null;
          if (message !== null) ctx.addIssue({ code: z.ZodIssueCode.custom, path: [at], message });
        }
      }),
  })
  .openapi('CommandsBody');
export type CommandsBody = z.infer<typeof CommandsBody>;

/**
 * `applied`; `repeated`, applied already by an earlier send; or `dropped`, which it stays however often it is
 * sent.
 */
export const CommandOutcome = z.enum(['applied', 'repeated', 'dropped']).openapi('CommandOutcome');
export type CommandOutcome = z.infer<typeof CommandOutcome>;

/**
 * Why a command was dropped, or applied in part.
 *
 * - `gone`: an entry it names is not queued, as a current item is not for `remove`, or, for an `add`, the item is
 *   off the thing it is `of`.
 * - `not_found`: the library does not hold what it adds.
 * - `mixed_kinds`: it adds items of both queues.
 * - `superseded`: of a position that was applied, a newer one is known, told by this device or from elsewhere,
 *   and stands. What was listened to counts all the same.
 */
export const CommandReason = z
  .enum(['gone', 'not_found', 'mixed_kinds', 'superseded'])
  .openapi('CommandReason');
export type CommandReason = z.infer<typeof CommandReason>;

/** What became of a command. */
export const CommandResult = z
  .object({
    /** The command's. */
    id: z.string().uuid(),
    outcome: CommandOutcome,
    /** Why it was dropped, or which part of it could not apply; left out when all of it did. */
    reason: CommandReason.optional(),
    /**
     * Of an `add`: the entries it made, in the order added, with the ids they have, whatever ids it asked for;
     * of an item that played already, that entry. An `add` with `of`, which may put
     * in thousands, names only what plays now by it, and any entry whose id is not the one worked out from the
     * command's. One sent again names them again.
     */
    entries: z.array(QueueItem).optional(),
    /**
     * Of a `superseded` position: the one that counts. Of several told of one item, the last one's answer is
     * the one to go by.
     */
    stands: QueuePosition.optional(),
  })
  .openapi('CommandResult');
export type CommandResult = z.infer<typeof CommandResult>;

/** An entry with all it takes to play it, so that a player plays on without asking. */
export const UpcomingEntry = z
  .object({
    ...QueuedItem.shape,
    ...EntryLabel,
    /** The queue it is in. */
    queue: QueueType,
    /** Whether autoplay picked it. False on what a queue is on now. */
    autoplay: z.boolean(),
    /**
     * Where to start, in seconds from the start of the whole item: of the book, not of the chapter. `ms` of a
     * `position` counts from there too.
     */
    startAt: z.number().nonnegative(),
    /** How fast the person plays it, on a book or an episode. */
    speed: Speed.optional(),
    /**
     * Where a book's chapter ends, in seconds from the start of the whole book, mostly inside the last of
     * `tracks`: the player stops there, or runs on into the next chapter. Left out where an entry ends with its
     * last track.
     */
    endAt: z.number().nonnegative().optional(),
    /**
     * The files to play it from; of a chapter, those of the book's it is in, as `GET /api/downloads/{ref}` has all
     * of them, and the chapters. Null when the server cannot say without opening the item where it is from (it
     * plays as a transcode), or when it cannot play now: `POST /api/play` then plans it, or says why not. A
     * streamed song that has not been opened yet is given the type most have; the file's own answer says what it
     * is.
     */
    tracks: z.array(PlaybackTrack).min(1).nullable(),
  })
  .openapi('UpcomingEntry');
export type UpcomingEntry = z.infer<typeof UpcomingEntry>;

/**
 * What each queue is on: its current item, or else the one `paused` behind what was put ahead of it. For the
 * queue that is not active, it is what a button to go on with it names.
 */
export const CurrentEntries = z
  .object({
    /** Null when the music queue is on nothing. */
    music: UpcomingEntry.nullable(),
    /** Null when the spoken queue is on nothing. */
    spoken: UpcomingEntry.nullable(),
  })
  .openapi('CurrentEntries');
export type CurrentEntries = z.infer<typeof CurrentEntries>;

/** Both of a device's queues. */
export const QueueViews = z.object({ music: QueueView, spoken: QueueView }).openapi('QueueViews');
export type QueueViews = z.infer<typeof QueueViews>;

/** What plays on this device and what comes next, with all it takes to play on. */
export const SessionView = z
  .object({
    /** Whose it is, by an id of theirs, to send back as `person` with commands. */
    person: z.string(),
    rev: Revision,
    style: QueueStyle,
    /** The queue the controls drive. The other one is paused as it was. */
    active: QueueType,
    /** The queue playback moves to after the current item, for what was put next there; null when it stays. */
    switchAfterCurrent: QueueType.nullable(),
    /**
     * The other queue, when it holds entries `called`: playback moves to those once the active one has nothing
     * left but autoplay, which a queue that repeats never comes to. Null when it holds none.
     */
    switchAtEnd: QueueType.nullable(),
    /** Whether what music plays from is shuffled, or, with nothing it plays from, the session itself. */
    shuffle: z.boolean(),
    repeat: RepeatMode,
    queues: QueueViews,
    currents: CurrentEntries,
    /**
     * What plays next, in order, across both queues: at most 20 queued entries, then at most 10 of autoplay's
     * picks. The picks follow the last entry queued, so they are listed only when every entry ahead of them is.
     * While music's whole queue repeats it is the coming round, the current item last, and no picks. After a
     * `clear` it is empty. An answer never waits for picks being worked out: they are in the session's next
     * answer. Each entry is as it will be when it plays, so what put it there (`asked`, `called`, `paused`,
     * `back`) is in `queues` alone.
     */
    upcoming: z.array(UpcomingEntry).max(UPCOMING_QUEUED + UPCOMING_PICKS),
  })
  .openapi('SessionView');
export type SessionView = z.infer<typeof SessionView>;

/** What a batch of commands came to. */
export const CommandsAnswer = z
  .object({
    /** The session after them. */
    session: SessionView,
    /** One for each command, in the order sent. */
    results: z.array(CommandResult),
  })
  .openapi('CommandsAnswer');
export type CommandsAnswer = z.infer<typeof CommandsAnswer>;
