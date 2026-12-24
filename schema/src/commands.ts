/**
 * What a player tells its session, and what the session answers. Every change to a device's queues
 * is a command, sent as it happens or later, once a player that was offline is back: each has its own
 * id, so one sent twice applies once, and the time it happened. The answer is the session whole,
 * with what plays next ready to play, so a player plays on without asking.
 */
import { ArtUrl, MediaRef, PlaybackTrack } from './play.js';
import { EntryLabel, QueueHow, QueueItem, QueueType, QueueView, Revision } from './sessions.js';
import { z } from './zod.js';

/** The most commands sent at once; a player with more waiting sends them in parts, in order. */
export const COMMANDS_MAX = 200;

/** The most items one `add` puts in a queue. */
export const ADD_MAX = 200;

/** The most queued entries `upcoming` lists, ahead of autoplay's picks. */
export const UPCOMING_QUEUED = 20;

/** The most picks autoplay keeps for a queue, all of which `upcoming` lists. */
export const UPCOMING_PICKS = 10;

/** Music's repeat: off, the whole queue over and over, or one song, which the player loops itself. */
export const RepeatMode = z.enum(['off', 'queue', 'one']).openapi('RepeatMode');
export type RepeatMode = z.infer<typeof RepeatMode>;

/**
 * What every command has: its id, made by the player, and when it happened (milliseconds since the
 * epoch, by the player's own clock), which history keeps; a time still to come counts as now.
 */
const Made = { id: z.string().uuid(), at: z.number().int().nonnegative() };

/** An entry's id, as the session's answers give it or as the player made it in `add`. */
const EntryId = z.string().uuid();

/**
 * One item to add. `itemId`, for an item that enters as one entry (a song, an episode), is the id
 * its entry gets, so later commands can name it before the server has answered. Any other item's, and one
 * another entry has, is not taken: the command's result names the entries as they are.
 */
export const AddedRef = z.object({ ref: MediaRef, itemId: EntryId.optional() }).openapi('AddedRef');
export type AddedRef = z.infer<typeof AddedRef>;

/**
 * Items put into their queue as one block, in the order given; all of one queue, else the command is
 * dropped. Played now, `start` names by its index the item that becomes current: those before it
 * count as passed over, as `jump` passes them.
 *
 * While music is shuffled, several songs, or an album, played now or added at the end go in shuffled:
 * `start` plays first, else one picked by chance, and none is passed over. Put next they keep their
 * order. An offline player sends its own choice: `start`, then `shuffle` with its `order`.
 *
 * A lone book or episode played now starts where the person is in it, or at `from`, in milliseconds from
 * its start (past its end, a book's last chapter starts); finished before, it starts over. A book then
 * enters from the chapter that falls in: those before it neither played nor were skipped, and are
 * reached by a `position` with `backTo`, by `started`, or by this again with another `from`. One the
 * spoken queue is on already plays on there, as the same play. Any other `add` ignores `from`.
 */
export const AddCommand = z
  .object({
    ...Made,
    type: z.literal('add'),
    refs: z.array(AddedRef).min(1).max(ADD_MAX),
    how: QueueHow,
    start: z.number().int().nonnegative().optional(),
    from: z.number().int().nonnegative().optional(),
  })
  .openapi('AddCommand');
export type AddCommand = z.infer<typeof AddCommand>;

/** Next: what follows the current item plays. */
export const NextCommand = z.object({ ...Made, type: z.literal('next') }).openapi('NextCommand');
export type NextCommand = z.infer<typeof NextCommand>;

/** Back: what played before the current item plays again. */
export const BackCommand = z.object({ ...Made, type: z.literal('back') }).openapi('BackCommand');
export type BackCommand = z.infer<typeof BackCommand>;

/**
 * An entry of a queue, or one of autoplay's picks, plays now; those before it are passed over. The
 * current entry's own coming round, last in `upcoming` while music's whole queue repeats, is named by
 * its `again`, as in `started`; without it, a jump to the current entry changes nothing.
 */
export const JumpCommand = z
  .object({
    ...Made,
    type: z.literal('jump'),
    itemId: EntryId,
    again: z.number().int().positive().optional(),
  })
  .openapi('JumpCommand');
export type JumpCommand = z.infer<typeof JumpCommand>;

/**
 * The player moved on by itself to this entry. An id the session does not know is looked for by
 * `ref` and `chapter`, and plays now when it is not in line: what really played always counts.
 *
 * While music's whole queue repeats, an entry comes round under the same id. `again` is the entry's
 * own, as `upcoming` lists it, or one more each round for a player offline, and tells the rounds apart:
 * the current entry started with a greater `again` than it has is a new play of it, and with the same, or
 * none, is what plays already.
 */
export const StartedCommand = z
  .object({
    ...Made,
    type: z.literal('started'),
    itemId: EntryId,
    ref: MediaRef,
    chapter: z.number().int().nonnegative().optional(),
    again: z.number().int().positive().optional(),
  })
  .openapi('StartedCommand');
export type StartedCommand = z.infer<typeof StartedCommand>;

/**
 * Where the device was in an entry, in milliseconds from its item's start, the seconds spent
 * listening since the last one told, and whether it was paused. The newest wins.
 *
 * `backTo` says the device went back to before the chapter its queue is on (`itemId`, a chapter of a
 * book), and is the id, made by the player, that the chapter `ms` falls in goes under from now on; the
 * next `position` names it so. A seek is no play: the queue moves back there, history is left alone, and
 * the chapters gone back over are queued after it again, in order, the one left under the id it had.
 * With `ms` in that same chapter it only takes the new id. It is ignored anywhere else, and on a position
 * older than one told already. Without it a position moves no queue; going forward is `started`.
 */
export const PositionCommand = z
  .object({
    ...Made,
    type: z.literal('position'),
    itemId: EntryId,
    ms: z.number().int().nonnegative(),
    listened: z.number().nonnegative(),
    paused: z.boolean(),
    backTo: EntryId.optional(),
  })
  .openapi('PositionCommand');
export type PositionCommand = z.infer<typeof PositionCommand>;

/** Entries taken out of their queues; never a current item. */
export const RemoveCommand = z
  .object({
    ...Made,
    type: z.literal('remove'),
    itemIds: z.array(EntryId).min(1),
  })
  .openapi('RemoveCommand');
export type RemoveCommand = z.infer<typeof RemoveCommand>;

/** An entry moved within its queue to right before another, or to the end when `before` is null. */
export const MoveCommand = z
  .object({ ...Made, type: z.literal('move'), itemId: EntryId, before: EntryId.nullable() })
  .openapi('MoveCommand');
export type MoveCommand = z.infer<typeof MoveCommand>;

/** Everything after a queue's current item taken out; the current item stays. */
export const ClearCommand = z
  .object({ ...Made, type: z.literal('clear'), queue: QueueType })
  .openapi('ClearCommand');
export type ClearCommand = z.infer<typeof ClearCommand>;

/** The meta-queue switch: the queue the controls drive from now on. */
export const SwitchCommand = z
  .object({ ...Made, type: z.literal('switch'), queue: QueueType })
  .openapi('SwitchCommand');
export type SwitchCommand = z.infer<typeof SwitchCommand>;

/**
 * Music's shuffle, on or off. `order` is the order a player that shuffled offline plays the entries
 * in; an entry it leaves out follows them. Off puts the entries back in their own order.
 */
export const ShuffleCommand = z
  .object({
    ...Made,
    type: z.literal('shuffle'),
    on: z.boolean(),
    order: z.array(EntryId).optional(),
  })
  .openapi('ShuffleCommand');
export type ShuffleCommand = z.infer<typeof ShuffleCommand>;

/** Music's repeat, set. */
export const RepeatCommand = z
  .object({ ...Made, type: z.literal('repeat'), mode: RepeatMode })
  .openapi('RepeatCommand');
export type RepeatCommand = z.infer<typeof RepeatCommand>;

/** One change to a device's session, by its `type`. */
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
  ])
  .openapi('Command');
export type Command = z.infer<typeof Command>;

/**
 * Commands, applied in order. `rev`, when given, must be the session's revision, else 409 and none
 * applies; a player sending what it did offline leaves it out. `person` is whose doing they were, as
 * the session's answers name them, and must be who is signed in, else 409 and none applies. `sentAt` is the player's own clock as it
 * sends them: every `at` is moved by how far that is from the server's.
 */
export const CommandsBody = z
  .object({
    rev: Revision.optional(),
    person: z.string().optional(),
    sentAt: z.number().int().nonnegative(),
    commands: z.array(Command).min(1).max(COMMANDS_MAX),
  })
  .openapi('CommandsBody');
export type CommandsBody = z.infer<typeof CommandsBody>;

/**
 * What became of a command: applied, applied already by an earlier send, or dropped, which it stays
 * however often it is sent.
 */
export const CommandOutcome = z.enum(['applied', 'repeated', 'dropped']).openapi('CommandOutcome');
export type CommandOutcome = z.infer<typeof CommandOutcome>;

/**
 * Why a command was dropped: an entry it names is no longer there (`gone`), the library does not
 * hold what it adds (`not_found`), or it adds items of both queues (`mixed_kinds`). A position applied
 * is `superseded` when a newer one is known, told by this device or from elsewhere, which stands.
 */
export const CommandReason = z
  .enum(['gone', 'not_found', 'mixed_kinds', 'superseded'])
  .openapi('CommandReason');
export type CommandReason = z.infer<typeof CommandReason>;

/**
 * What became of one command. An applied one has a `reason` when only a part of it could apply. An `add`
 * names its `entries`, in the order added, with the ids they have, whatever ids it asked for; when it
 * brought back a queue left part played, those of the item there. One sent again names them again.
 */
export const CommandResult = z
  .object({
    id: z.string().uuid(),
    outcome: CommandOutcome,
    reason: CommandReason.optional(),
    entries: z.array(QueueItem).optional(),
  })
  .openapi('CommandResult');
export type CommandResult = z.infer<typeof CommandResult>;

/**
 * An entry that plays later, as a Next would reach it: what it is, whether autoplay picked it, and
 * how to play it with nothing more asked.
 *
 * `startAt`, `endAt` and each track's `offset` are seconds from the start of the whole item, as in a
 * plan, so a `position` told of the entry is too. A book's chapter shares the book's files: its
 * `tracks` are those it plays from, and it ends at `endAt`, mostly inside the last of them, where the
 * player stops or runs on into the next chapter. Without `endAt` an entry ends with its last track.
 *
 * `tracks` is null when the server cannot say without opening the item upstream (one that plays as a
 * transcode), or the entry cannot play now. A streamed song not yet resolved is given the type most
 * have; the track's own answer says what it is.
 */
export const UpcomingEntry = z
  .object({
    ...QueueItem.shape,
    ...EntryLabel,
    queue: QueueType,
    art: ArtUrl.nullable(),
    autoplay: z.boolean(),
    startAt: z.number().nonnegative(),
    endAt: z.number().nonnegative().optional(),
    tracks: z.array(PlaybackTrack).min(1).nullable(),
  })
  .openapi('UpcomingEntry');
export type UpcomingEntry = z.infer<typeof UpcomingEntry>;

/**
 * What is current in each queue, or null, as `upcoming` lists what follows: with the tracks to play it,
 * and in `startAt` where the person is in it. `autoplay` is false, as what plays is no pick.
 */
export const CurrentEntries = z
  .object({ music: UpcomingEntry.nullable(), spoken: UpcomingEntry.nullable() })
  .openapi('CurrentEntries');
export type CurrentEntries = z.infer<typeof CurrentEntries>;

/** Both of a device's queues. */
export const QueueViews = z.object({ music: QueueView, spoken: QueueView }).openapi('QueueViews');
export type QueueViews = z.infer<typeof QueueViews>;

/**
 * This device's session: whose it is (`person`, their id), its queues, the one the controls drive and the one to land on after the
 * current item, music's shuffle and repeat, what is current ready to play, and what plays next, in order: queued entries, at most
 * `UPCOMING_QUEUED`, then autoplay's picks. The picks follow the last entry queued, so they are listed
 * only when every entry ahead of them is. While music's whole queue repeats it lists the coming round,
 * the current item last, and no picks. A change's answer never waits for picks being worked out: they
 * are in the session's next answer.
 */
export const SessionView = z
  .object({
    person: z.string(),
    rev: Revision,
    active: QueueType,
    switchAfterCurrent: QueueType.nullable(),
    shuffle: z.boolean(),
    repeat: RepeatMode,
    queues: QueueViews,
    currents: CurrentEntries,
    upcoming: z.array(UpcomingEntry).max(UPCOMING_QUEUED + UPCOMING_PICKS),
  })
  .openapi('SessionView');
export type SessionView = z.infer<typeof SessionView>;

/** The session after a batch of commands, and what became of each, in the order sent. */
export const CommandsAnswer = z
  .object({ session: SessionView, results: z.array(CommandResult) })
  .openapi('CommandsAnswer');
export type CommandsAnswer = z.infer<typeof CommandsAnswer>;
