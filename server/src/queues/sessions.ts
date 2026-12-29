/**
 * Listening sessions as the routes run them: each request works on the caller's own device's
 * session only, read, changed by the queue engine and saved at once, with nothing awaited in
 * between. Every change, and every play started, then works autoplay's picks out again in the
 * background, as the person, for each queue whose picks are due (`autoplayDue`) or follow another
 * entry than before; so does a progress report once the last run is over two minutes old.
 * A failure there is logged and leaves the picks as they were. Only a play, or a Next, that needs
 * a pick still being worked out waits for it, and never longer than `AUTOPLAY_WAIT_MS`.
 *
 * A plan of many tracks or chapters (an album, a book) reports its progress under its own ref, as
 * a position from the start of the plan. The session follows it: its current entry moves on to
 * the track or chapter that position falls in, recording each entry passed as played, in order:
 * within one play, an entry is recorded at most once. Where a device is in its current entry is
 * kept from those reports, in the entry's own item: from the start of a book for its chapters,
 * from the start of a track for an album's. On a play or a read, the newer of that and the item's
 * upstream progress, which every device shares, wins. That resumes the same entry only: a plan
 * after a Back, or a Next within the item, starts at the start of the entry it reached.
 *
 * A seek is not a play: a position in an earlier track or chapter of the plan moves the current
 * entry back to it, with nothing recorded in history and nothing taken out of it. A device that tells
 * commands says so with a `position` that has a `backTo`. Of the reports, only those of the
 * device's current play move its session: the play it started last, until a Back, a Next, a Play
 * now or the switch moves the controls off the entry it played. A late report from a play no
 * longer current changes nothing on the session (the upstream still hears it). The play is named
 * by the play id its plan answered, which every report carries.
 *
 * An entry's play counts once beyond the session too (`listens.ts`), whether a play planned here reports
 * it, commands tell of it, or both by turns: the entry keeps what is counted already (`heard`).
 *
 * A track a queue is on plays on through the rest of its album as one plan, as far as stepping
 * next reaches the album's following tracks in order (`albumRun`), so a Next or Back inside an
 * album keeps it gapless.
 *
 * What a device plays starts and moves the person's runs of shows and books, and where it is in them is
 * kept there too (`bookmarks.ts`). While a mix keeps the spoken queue going, whose turn it is follows what
 * plays, written with the session (`lists/mixes.ts`), and its coming turns are worked out within a batch of
 * commands too once those kept are used up, so a player back from offline is where it would be live.
 *
 * An episode a digest played as its own that a Next, a jump, a player moving on
 * by itself, or a play stepping on to what follows, moves out of that queue (it ended, or was skipped)
 * is marked played; one a jump passes over is not. The mark is made at once in
 * Auralis, then on Audiobookshelf in the background, as the person, once the episode's play
 * session there is closed, so nothing Auralis sends after the mark undoes it. A failure there is
 * logged, the mark Auralis keeps still holds, and a step or play sends it again, at most once in
 * ten minutes and five times in all. An episode the person's own account does not reach is marked
 * in Auralis alone: nothing goes to their account until it reaches the episode, when a step or play
 * sends the mark as any other. Play now of anything else, and the switch, mark nothing.
 */
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import {
  type Command,
  type CommandResult,
  type CommandsBody,
  type ListeningSession,
  type ListKind,
  type MediaRef,
  mediaRefKey,
  parseMediaRefKey,
  PLAYED_SHOWN,
  type QueuePosition,
  type QueueStyle,
  type Queue,
  type QueueType,
  type SessionView,
  UPCOMING_PICKS,
  type UpcomingEntry,
} from '@auralis/schema';
import type { AbsClient } from '../adapters/audiobookshelf/client.js';
import { AdapterError } from '../adapters/http/fetch.js';
import type { PlayableItem } from '../adapters/jellyfin/schemas.js';
import { albumTracks, indexedRow, type StoredRow } from '../libraryIndex/store.js';
import { heldProgressOf } from '../store/heldProgress.js';
import {
  confirmMark,
  getList,
  itemsOf,
  markPlayed,
  markRefused,
  playedMarks,
  sendingMark,
  type StoredList,
} from '../store/lists.js';
import { Refusal } from '../route.js';
import { artOf } from '../routes/art.js';
import type { Db } from '../store/connection.js';
import {
  answeredCommands,
  listSessions,
  openSession,
  rememberCommands,
  saveAutoplay,
  saveHeard,
  savePosition,
  saveSession,
  type Heard,
  type QueueEntry,
  type SavedQueue,
  type SessionItem,
  type SessionPlay,
  type SessionValue,
  StaleRevision,
  type StoredSession,
} from '../store/listening.js';
import { asQueued, given, onList } from '../lists/import/state.js';
import { listExpansion, type ListRun, listRun, type Tapped } from '../lists/play.js';
import { heldStand, type Stand, standIn } from '../lists/listening.js';
import {
  followTurns,
  mixAhead,
  mixGoing,
  mixPlays,
  type Titles,
  type Went,
} from '../lists/mixes.js';
import { keptReader, knownTo, nothingPlayed, type Reader } from '../lists/reader.js';
import { keepPlayed } from '../store/played.js';
import { restartDigestRuns } from '../store/runs.js';
import { savedShuffle, saveShuffle } from '../store/shuffles.js';
import { keepSpeed, speedOf } from '../store/speeds.js';
import type { User } from '../store/users.js';
import type { Upstreams } from '../upstream/links.js';
import {
  asPicks,
  type AutoplayDeps,
  type AutoplayRadio,
  autoplayDue,
  autoplayKept,
  autoplayStale,
  followed,
  followedMoved,
  goesByItself,
  indexedMix,
  pendingPicks,
  prepareAutoplay,
  type SpokenRadio,
  storedAutoplay,
} from './autoplay.js';
import {
  ENDED_WITHIN_S,
  type Came,
  followPlay,
  hearRun,
  leaveListen,
  listenPlays,
  pickedAt,
  placeLeft,
  Reads,
  showPlays,
  type Spot,
} from './bookmarks.js';
import {
  applyCommand,
  type CommandDeps,
  playAlone,
  type PlayDeps,
  type QueueCommand,
  type Turn,
  type Whole,
} from './commands.js';
import {
  add,
  type AddDeps,
  endGoing,
  type EngineDeps,
  goNext,
  idsFor,
  isShuffled,
  isTurn,
  lineLength,
  listsOf,
  movedBack,
  queued,
  resumeSaved,
  seekTo,
  setQueueStyle,
  shuffleKeptWith,
  step,
  switchTo,
} from './engine.js';
import { followList, forgetList, type ListEdit } from './followList.js';
import { Kept } from './kept.js';
import { type EntryLabel, labelled } from './labels.js';
import type { Listens } from './listens.js';
import type { ChapterSource, IndexLookup } from './lookup.js';
import type { Positions, ToldPosition } from './positions.js';
import {
  labelledQueue,
  type On,
  onOf,
  shownItem,
  shownQueue,
  switchAtEnd,
  titleOf,
} from './shown.js';
import { isAuralisOwn } from '../youtube/awaited.js';
import { type EntryTracks, tracksOf } from './tracks.js';
import { type Reached, upcoming } from './upcoming.js';

/** The signed-in person on one of their devices. */
export type Caller = User & { deviceId: string };

/** What reads a Jellyfin track as playing it does. */
export interface JellyfinTracks {
  getPlayable(id: string): Promise<PlayableItem>;
}

export interface Log {
  warn(detail: object, message: string): void;
}

/** One entry a plan plays, and where it starts in the plan, in seconds. */
export interface PlanEntry {
  entry: QueueEntry;
  start: number;
}

/** A device's current play: its play id, and each entry it recorded as played, with its play. */
interface CurrentPlay {
  playId: string;
  recorded: Map<string, number>;
}

/**
 * A play the device holds: its play id, the ref key it was planned for, and the entries it plays,
 * in order.
 */
export interface HeldPlan {
  playId: string;
  ref: string;
  entries: readonly PlanEntry[];
}

/** How near its end, in seconds, a saved queue's current item, or one a play cuts short, counts as finished. */
export const FINISHED_WITHIN_S = 30;

/** How long a Jellyfin track read for what plays next is kept; a changed one is read again. */
const PLAYABLES_KEPT_MS = 24 * 60 * 60_000;

/** How long where a person stands on Audiobookshelf is kept, for where what plays next starts. */
const STANDINGS_KEPT_MS = 60_000;

/** How long a play, or a Next at a queue's end, waits for autoplay being worked out. */
export const AUTOPLAY_WAIT_MS = 3_000;

/** A device's clock this near the server's, or a batch this long on its way, moves no command. */
export const CLOCK_SLACK_MS = 5_000;

/**
 * How long after commands last told of an entry a play planned of it still carries on what they told,
 * instead of being another play of it, unless they told of it to within `ENDED_WITHIN_S` of its end.
 */
export const CARRIES_ON_MS = 10 * 60_000;

/** What is logged when Audiobookshelf did not take an episode marked played in a digest. */
export const MARK_FAILED =
  'an episode played in a digest could not be marked finished on Audiobookshelf; Auralis keeps its mark';

/** How long a mark Audiobookshelf has not taken waits before it is sent again. */
export const MARK_RESEND_MS = 10 * 60_000;

/** How many refused sends of a mark it takes to stop sending it; the local mark still holds. */
export const MARK_TRIES = 5;

/** What is logged when a list plays while the upstream holding its entries does not answer. */
export const LIST_KEPT =
  'an upstream does not say what a list holds for the person; it plays as Auralis knows it';

/** What is logged when autoplay's picks are worked out twice for a session that moved on. */
export const AUTOPLAY_MISSED =
  'autoplay was worked out twice for a session that changed meanwhile; its picks wait for the next run';

const key = (ref: MediaRef) => `${ref.source}:${ref.id}`;
const QUEUES: readonly QueueType[] = ['music', 'spoken'];

const entryKey = (e: QueueEntry) => `${key(e.ref)}#${e.chapter ?? ''}`;
const sameEntry = (a: QueueEntry, b: QueueEntry) => entryKey(a) === entryKey(b);

/** How far past a chapter's end a player that is to stop there may run before it does, in seconds. */
const RUNS_OVER_S = 1;

/** The entry of `entries` a position `seconds` into the plan falls in: the last started by then. */
const entryAt = (entries: readonly PlanEntry[], seconds: number): number => {
  const at = entries.findLastIndex((e) => e.start <= seconds);
  return at === -1 ? 0 : at;
};

const entryOf = ({ ref, chapter }: QueueEntry): QueueEntry => ({
  ref,
  ...(chapter === undefined ? {} : { chapter }),
});

/** The lists commands add from, by id, each as it was when they came, and who reads it. */
type NamedLists = Map<string, { list: StoredList; reader: Reader }>;

/** A list commands play from: which, what was tapped in it, and where its page showed that. */
interface Asked {
  id: string;
  refs: readonly MediaRef[];
  at?: number | undefined;
}

/** The newer of two positions in the same item; either may be missing. */
export function newer<T extends QueuePosition>(saved: T | null, upstream: T | null): T | null {
  if (saved === null) return upstream;
  if (upstream === null) return saved;
  return saved.takenAt > upstream.takenAt ? saved : upstream;
}

/** Where Auralis holds a person to be in an item, and where their own account does. */
type Standings = [held: Stand | null, own: Stand | null];

/** The newer position of the two; what Auralis holds as finished is none. */
function positionOf([held, own]: Standings): QueuePosition | null {
  const newest = newer(held?.finished === true ? null : held, own);
  return newest === null ? null : { ms: newest.ms, takenAt: newest.takenAt };
}

/** An entry ready to play, short of its label. */
type Unlabelled = Omit<UpcomingEntry, keyof EntryLabel>;

const valueOf = ({
  active,
  switchAfterCurrent,
  queueStyle,
  autoplayOn,
  queues,
  history,
  shuffle,
  repeat,
  musicFrom,
  autoplay,
  radio,
  autoplayAt,
  spokenRadio,
  spokenDigest,
  saved,
}: StoredSession): SessionValue => ({
  active,
  switchAfterCurrent,
  queueStyle,
  autoplayOn,
  queues,
  history,
  shuffle,
  repeat,
  musicFrom,
  autoplay,
  radio,
  autoplayAt,
  spokenRadio,
  spokenDigest,
  saved,
});

/** Commands that step on or back, as a Next and a Back do. */
const STEPS: ReadonlySet<Command['type']> = new Set<QueueCommand['type']>([
  'next',
  'back',
  'jump',
  'started',
]);

/** The items a command names, whose books' chapters the engine needs. */
const refsOf = (command: Command): MediaRef[] =>
  command.type === 'add'
    ? [
        ...command.refs.map(({ ref }) => ref),
        ...(command.of?.ref === undefined ? [] : [command.of.ref]),
      ]
    : command.type === 'started'
      ? [command.ref]
      : [];

/** An entry in its queue, and the device's position kept in it. */
interface Placed {
  queue: QueueType;
  item: SessionItem;
  position: QueuePosition | null;
}

/** Where the session holds the entry `itemId`; null when no queue does. */
function placeOf(s: SessionValue, itemId: string): Placed | null {
  for (const queue of QUEUES) {
    const { current, position } = s.queues[queue];
    if (current?.itemId === itemId) return { queue, item: current, position };
    const item = queued(s.queues[queue]).find((i) => i.itemId === itemId);
    if (item !== undefined) return { queue, item, position: item.position ?? null };
  }
  return null;
}

/** `s` with the device at `position` in an entry, and `heard` counted of its play. */
function toldOf(
  s: SessionValue,
  { queue, item }: Pick<Placed, 'queue' | 'item'>,
  position: QueuePosition | null,
  heard: Heard | undefined,
): SessionValue {
  const q = s.queues[queue];
  const counted = <T extends SessionItem>(i: T): T => (heard === undefined ? i : { ...i, heard });
  const told = (list: SessionItem[]) =>
    list.map((i) =>
      i.itemId === item.itemId ? { ...counted(i), ...(position === null ? {} : { position }) } : i,
    );
  const next =
    q.current?.itemId === item.itemId
      ? { ...q, current: counted(q.current), position }
      : {
          ...q,
          user: told(q.user),
          context: q.context === null ? null : { ...q.context, items: told(q.context.items) },
          line: told(q.line),
        };
  return { ...s, queues: { ...s.queues, [queue]: next } };
}

/** When something at `at` by a device's clock happened by the server's, never later than `now`. */
function atHere(at: number, sentAt: number, now: number): number {
  const off = now - sentAt;
  return Math.max(0, Math.min(now, Math.abs(off) < CLOCK_SLACK_MS ? at : at + off));
}

/**
 * Where an entry starts, in seconds from its item's start: at `position` while that is within what
 * the entry plays, else at the entry's own start.
 */
function startAt({ start, end, length }: EntryTracks, position: QueuePosition | null): number {
  const seconds = (position?.ms ?? 0) / 1000;
  const within = seconds >= start && seconds < (end ?? length ?? Number.POSITIVE_INFINITY);
  return within ? seconds : start;
}

/** Whether what is heard of an entry moves the person's own place in its title: a digest's and a radio's do not. */
const isOwnEntry = ({ list, radio }: SessionItem) => list === undefined && radio === undefined;

/** Whether the spoken queue plays one chapter alone, a mix's turn, which a place elsewhere in its book leaves be. */
const isAlone = (s: SessionValue) => isTurn(s) && s.queues.spoken.cleared !== true;

const currentOf = (s: SessionValue) => s.queues[s.active].current;

/** The plays `after` recorded that `before` did not hold, played in a digest's queue; none skipped. */
const leftDigest = (before: SessionValue, after: SessionValue): SessionPlay[] => {
  const newest = before.history.at(-1)?.seq ?? -1;
  return after.history.filter((h) => h.seq > newest && h.list !== undefined && !h.skipped);
};

/**
 * What the controls drive: the active queue and its current entry. The play it followed tells one
 * song that repeats, under the same id, from its play before.
 */
const controlled = (s: SessionValue) => {
  const current = currentOf(s);
  return `${s.active} ${current?.itemId ?? ''} ${current?.after ?? ''}`;
};

export class Sessions {
  /** The autoplay runs each device has under way, by `userId deviceId`. */
  private readonly preparing = new Map<string, Set<Promise<void>>>();
  /**
   * Each device's current play, by `userId deviceId`: held in memory, like the plays themselves,
   * so a restart forgets both together.
   */
  private readonly plays = new Map<string, CurrentPlay>();
  /** Marks being sent to Audiobookshelf, by `userId source:id`. */
  private readonly marking = new Map<string, Promise<void>>();
  /** Jellyfin tracks read for what plays next, by person, id and index version. */
  private readonly playables: Kept<PlayableItem>;
  /** Where each person is in what they have begun on Audiobookshelf, by item id. */
  private readonly standings: Kept<Map<string, QueuePosition>>;
  /** Where each person is on Audiobookshelf in what a queue is on, by person and item. */
  private readonly places: Kept<Stand | null>;

  constructor(
    private readonly options: {
      db: Db;
      lookup: IndexLookup;
      /** The person's own upstream clients. */
      clients: (user: Caller) => Upstreams;
      /** Auralis's own Audiobookshelf client, which reads chapters for a household play. */
      householdAbs?: AbsClient | null;
      /**
       * Auralis's own Jellyfin client, which answers Instant Mix for someone with no account, and
       * reads an indexed track their own does not reach.
       */
      householdJellyfin?: (AutoplayDeps['jellyfin'] & JellyfinTracks) | null;
      /** How a streamed song's file is typed; null while it cannot play. */
      streamed?: (id: string) => string | null;
      /** Passes on to an item's upstream where a device tells it was. */
      positions: Positions;
      /** Counts what a device tells it listened to. */
      listens: Listens;
      /** Whether the person's own account reaches an indexed row, now; a failed check throws. */
      ownReaches?: (user: Caller, row: StoredRow) => Promise<boolean>;
      now: () => number;
      log: Log;
      /** How long a play or a Next waits for autoplay; `AUTOPLAY_WAIT_MS` when not given. */
      autoplayWaitMs?: number;
      /**
       * Closes upstream, with its last report, every play of `ref` the person holds on any device
       * that was opened no later than `before`; never fails.
       */
      closePlay?: (caller: Caller, ref: MediaRef, before: number) => Promise<void>;
      /** What reads the person's lists as they stand, to play one of `kind`, and `named` on it. */
      lists: (user: User, kind: ListKind, named: readonly MediaRef[]) => Promise<Reader>;
      /** YouTube Music's radio, when the server has it. */
      ytmusic?: AutoplayRadio;
      /** The radio of an episode or a show, when the server has it. */
      spokenRadio?: SpokenRadio;
      /** This device's queues just changed, and this is what a Next would play now; never fails. */
      onChange?: (caller: Caller, next: MediaRef | undefined) => void;
    },
  ) {
    this.playables = new Kept(PLAYABLES_KEPT_MS, options.now);
    this.standings = new Kept(STANDINGS_KEPT_MS, options.now);
    this.places = new Kept(STANDINGS_KEPT_MS, options.now);
  }

  /** The engine's dependencies: the index, autoplay's kept picks, new ids and the clock. */
  readonly deps: EngineDeps = {
    expand: (ref) => this.options.lookup.expand(ref),
    autoplay: storedAutoplay,
    newId: randomUUID,
    random: Math.random,
    now: () => this.options.now(),
    listed: (list, ref) => onList(this.options.db, list, ref),
    isOver: (entry, ms) => this.isOver(entry, ms),
  };

  /** Whether an entry is as good as over `ms` into its item. */
  private isOver(entry: QueueEntry, ms: number): boolean {
    const end = this.options.lookup.endOf(entry);
    return end !== null && ms >= (end - FINISHED_WITHIN_S) * 1000;
  }

  /** How a device went on, for whose turn it is in a mix. */
  private went(forward: boolean): Went {
    return { forward, books: this.options.lookup, isOver: (entry, ms) => this.isOver(entry, ms) };
  }

  /** How the titles of a mix stand for the person as `reader` has them, with the chapters read by then. */
  private titles(reader: Reader): Titles {
    return { ...knownTo(reader), books: this.options.lookup };
  }

  /**
   * As `titles`, asked now. While the upstream fails (logged) it is as Auralis knows it, so what the person
   * started plays on.
   */
  private async titlesNow(caller: Caller, { id, kind }: StoredList): Promise<Titles> {
    const { db, lists, log, now } = this.options;
    try {
      const reader = await lists(caller, kind, []);
      // Noted, so that a run moved by a pick later goes the way it was picked.
      keepPlayed(db, caller.id, 'abs', reader.access?.finished ?? []);
      return this.titles(reader);
    } catch (err) {
      log.warn({ err, list: id }, LIST_KEPT);
      return this.titles(keptReader(db, caller.id, now()));
    }
  }

  /** Those of an add: with which albums and lists the person keeps shuffled. */
  adding({ id }: User): AddDeps {
    return { ...this.deps, shuffled: (from) => savedShuffle(this.options.db, id, from) };
  }

  /** Those of a Play of one book or episode, `own` being where the person's account has them in it. */
  private playDeps(caller: Caller, reads: Reads, own: (ref: MediaRef) => Stand | null): PlayDeps {
    const { lookup } = this.options;
    return {
      ...this.adding(caller),
      resume: (s, ref) => this.resumed(reads, s, lookup.covered(ref)),
      place: (s, ref) => this.placeOf(reads, s, ref, own(ref)),
      at: (ref, ms) => lookup.at(ref, ms),
    };
  }

  /** This device's session, made on first use. */
  open(caller: Caller): StoredSession {
    const s = openSession(this.options.db, caller.id, caller.deviceId, this.options.now());
    if (s === null) throw new Error('invariant: a signed-in device has no listening session');
    return s;
  }

  /** The caller's sessions, one per device, saying which one is asking. */
  list(caller: Caller): ListeningSession[] {
    return listSessions(this.options.db, caller.id).map((s) => ({
      ...s,
      thisDevice: s.deviceId === caller.deviceId,
    }));
  }

  /** Reads the chapters of any books among `refs`, for the engine's lookup. */
  async load(caller: Caller, refs: readonly MediaRef[]): Promise<void> {
    await this.options.lookup.load(refs, this.chapterSource(caller));
  }

  /** The books whose chapters the turns of the mixes need that keep this device's spoken queues going. */
  private mixedBooks(caller: Caller): MediaRef[] {
    const s = this.open(caller);
    const aside = s.saved.flatMap(({ queue: { going } }) =>
      going?.kind === 'list' ? itemsOf(this.options.db, going.list) : [],
    );
    const isMixed = s.queues.spoken.going?.kind === 'list';
    return [...(isMixed ? this.options.lookup.autoplayBooks(s) : []), ...aside];
  }

  /**
   * What reads a book's chapters for the person: their own account, and Auralis's on a book their
   * own refuses, or with no account of their own. The lookup reads only indexed books, and those
   * are the household's.
   */
  private chapterSource(caller: Caller): ChapterSource | null {
    const own = this.options.clients(caller).abs;
    const household = this.options.householdAbs ?? null;
    if (own === null || household === null) return own ?? household;
    return {
      getBookDetail: (id) =>
        own.getBookDetail(id).catch((err: unknown) => {
          if (err instanceof AdapterError && [401, 403, 404].includes(err.status ?? 0)) {
            return household.getBookDetail(id);
          }
          throw err;
        }),
    };
  }

  /**
   * Changes this device's session with `change` and saves it, then works autoplay out again. A
   * `rev` that is not the session's answers 409 `stale_revision`.
   */
  change(
    caller: Caller,
    rev: number | undefined,
    change: (s: SessionValue) => SessionValue,
  ): StoredSession {
    const s = this.open(caller);
    if (rev !== undefined && rev !== s.rev) throw new Refusal(409, 'stale_revision');
    const saved = this.save(caller, s, change(valueOf(s)));
    this.changed(caller, s, saved);
    return saved;
  }

  /** What a saved change sets off: the device's play, what is fetched ahead, and autoplay follow it. */
  private changed(caller: Caller, before: StoredSession, after: StoredSession, ran = false): void {
    // A Back, a Next, a Play now or the switch moves the controls off the play's entry: the play
    // is no longer current, and its late reports change nothing.
    if (controlled(after) !== controlled(before)) this.plays.delete(this.device(caller));
    this.options.onChange?.(caller, currentOf(step(valueOf(after), 'next', this.deps))?.ref);
    void this.refreshAutoplay(caller, this.movedOn(before, after, ran));
  }

  /** The queues whose picks a change moved on from; with `ran`, a run it changed says what follows now. */
  private movedOn(before: SessionValue, after: SessionValue, ran: boolean): QueueType[] {
    const moved = followedMoved(before, after);
    return ran && !moved.includes('spoken') ? [...moved, 'spoken'] : moved;
  }

  /**
   * Applies a device's commands, in order, each as of when it happened, in one write with what
   * became of each: one sent again changes nothing and is answered as it was, and one that names an
   * entry since gone is dropped for good while the rest apply. The device's clock is set by the
   * server's as `sentAt` has it. A `rev` that is not the session's answers 409 `stale_revision`, a
   * `person` who is not the caller 409 `other_person`, and none applies.
   *
   * A Next at a queue's end waits for autoplay's pick being worked out, up to the wait. An episode a
   * Next, a jump or a player's moving on takes out of a digest's queue is marked played; one passed
   * over is not. Where the device was is kept in the session and told upstream (`positions.ts`), and
   * what it listened to counts (`listens.ts`).
   */
  async apply(
    caller: Caller,
    { rev, person, sentAt, ...body }: CommandsBody,
  ): Promise<CommandResult[]> {
    if (person !== undefined && person !== caller.id) throw new Refusal(409, 'other_person');
    const { db, positions, listens } = this.options;
    const arrived = this.options.now();
    const commands = body.commands.map((c) => ({ ...c, at: atHere(c.at, sentAt, arrived) }));
    const goesBack = commands.some((c) => c.type === 'position' && c.backTo !== undefined);
    const book = goesBack ? this.open(caller).queues.spoken.current : null;
    const mixed = this.mixedBooks(caller);
    await this.load(caller, [
      ...commands.flatMap(refsOf),
      ...(book === null ? [] : [book.ref]),
      ...mixed,
    ]);
    const lists = await this.listsNamed(caller, [
      ...commands.flatMap((command) =>
        command.type === 'add' && command.of?.list !== undefined
          ? [{ id: command.of.list, refs: command.refs.map(({ ref }) => ref), at: command.of.at }]
          : [],
      ),
      ...this.mixesGoing(caller, commands),
    ]);
    const standings = await this.standingsOf(caller, commands, lists);
    if (commands.some(({ type }) => type === 'next')) await this.beforeNext(caller);

    const now = this.options.now();
    // Nothing here changes a show's episodes; what is finished may, by a position.
    const reads = new Reads(db, caller.id, [], caller.deviceId);
    const left: MediaRef[] = [];
    const fresh: CommandResult[] = [];
    const told: (ToldPosition & { id: string })[] = [];
    /** Those, and where each listen picked here plays from. */
    const places: ToldPosition[] = [];
    const deps: CommandDeps = {
      ...this.playDeps(caller, reads, (ref) => standings.get(key(ref)) ?? null),
      hasSpokenRadio: this.options.spokenRadio !== undefined,
      episodeOf: (s, ref, page) => showPlays(reads, s, ref, now, page),
      listen: (s, ref, listen) =>
        listenPlays(reads, s, ref, listen, this.options.lookup.chapters(ref)),
      list: (id, tapped, s) =>
        this.turnOf(reads, lists, id, tapped, s) ?? this.playOf(lists, id, tapped),
    };
    let ran = false;
    let reworks = false;
    const { before, after, results, stepped, followed } = db.transaction(() => {
      if (rev !== undefined && rev !== this.open(caller).rev) {
        throw new Refusal(409, 'stale_revision');
      }
      // The queues that play a list have all of it that is given before more of it is queued.
      const followed = [...lists.values()].map(({ list }) => this.give(caller, list.id));
      const before = this.open(caller);
      const known = answeredCommands(
        db,
        caller.deviceId,
        commands.map(({ id }) => id),
      );
      const placed = new Set<string>();
      let value = valueOf(before);
      let requeued = false;
      let stepped = false;
      /** When what this device plays now began, once a command here played it. */
      let began: number | null = null;
      const answer = (sent: Command): CommandResult => {
        const { id } = sent;
        const command = this.pickedNow(reads, sent, standings);
        if (command.type === 'speed') {
          return keepSpeed(db, caller.id, command, Math.min(command.at, now))
            ? { id, outcome: 'applied' }
            : { id, outcome: 'dropped', reason: 'not_found' };
        }
        if (command.type === 'position') {
          const place = placeOf(value, command.itemId);
          if (place === null) return { id, outcome: 'dropped', reason: 'gone' };
          const { ms, listened, paused, at, backTo } = command;
          const entry = entryOf(place.item);
          const before = place.item.heard;
          const counted = listened > 0 ? positions.heard(caller, entry, before, listened) : null;
          if (counted !== null && before === undefined) listens.claim(caller.id, entry.ref, at);
          const one = { id, entry, ms, listened, paused, at, counted };
          told.push(one);
          places.push(one);
          const since = [place.position?.takenAt, began];
          const newest = (place.position?.takenAt ?? 0) <= at;
          const position = newest ? { ms, takenAt: at } : place.position;
          const back =
            backTo === undefined || !newest ? null : this.wentBack(value, place, ms, backTo);
          // The same play of the book goes on, with what is counted of it.
          value =
            back === null
              ? toldOf(value, place, position, counted?.heard)
              : toldOf(back.session, back, position, counted?.heard ?? before);
          const on = back?.item ?? place.item;
          if (isOwnEntry(on)) {
            const heard = { entry: entryOf(on), ms, listened, at };
            if (hearRun(db, caller, { ...heard, since }, now)) reworks = true;
          }
          requeued ||= back !== null;
          placed.add(command.itemId);
          const isHeld = positions.hold(caller, one);
          reads.finishedMore();
          if (isHeld && newest) return { id, outcome: 'applied' };
          const stands = newer(place.position, heldStand(new Reads(db, caller.id), entry.ref));
          return {
            id,
            outcome: 'applied',
            reason: 'superseded',
            ...(stands !== null && { stands: { ms: stands.ms, takenAt: stands.takenAt } }),
          };
        }
        const goesForward = STEPS.has(command.type) && command.type !== 'back';
        const from = goesForward ? this.withTurns(reads, lists, value) : value;
        const applied = applyCommand(from, command, deps);
        const { session: moved, came, page, digest, ...result } = applied;
        const then = Math.min(command.at, now);
        if (digest !== undefined) restartDigestRuns(db, digest);
        const session = came === undefined ? this.whereLeft(reads, from, moved, then) : moved;
        const how = came ?? 'moved';
        if (followTurns(reads, from, session, then, this.went(goesForward))) ran = true;
        if (followPlay(reads, from, session, how, then, undefined, page)) ran = true;
        if (typeof came === 'object') {
          // It is where the person is from now on, on every device and in Audiobookshelf's own app.
          const { current, position } = session.queues.spoken;
          const at = { ms: position!.ms, at: then, listened: 0, paused: true, counted: null };
          const place = { entry: entryOf(current!), ...at };
          places.push(place);
          positions.hold(caller, place);
        }
        if (command.type === 'shuffle') {
          const from = shuffleKeptWith(session);
          if (from !== null) saveShuffle(db, caller.id, from, command.on, then);
        }
        if (command.type === 'add' && command.shuffle !== undefined) {
          const had = new Set(value.queues.music.groups.map((group) => group.id));
          for (const { id: group, from } of session.queues.music.groups) {
            if (from !== null && !had.has(group)) {
              saveShuffle(db, caller.id, from, command.shuffle, then);
            }
          }
        }
        if (STEPS.has(command.type)) {
          stepped = true;
          const ended = this.notePlayed(caller, leftDigest(value, session), now);
          // What the digest plays next leaves them out.
          if (ended.length > 0) reads.finishedMore();
          left.push(...ended);
        }
        if (came !== undefined || controlled(session) !== controlled(value)) began = then;
        // Turns worked out for a command that changed nothing are not kept.
        if (session !== from) {
          requeued = true;
          value = session;
        }
        return { id, ...result };
      };
      const results = commands.map((command) => {
        const once = known.get(command.id);
        if (once?.outcome === 'dropped') return once;
        if (once !== undefined) return { ...once, outcome: 'repeated' as const };
        const result = answer(command);
        known.set(command.id, result);
        fresh.push(result);
        return result;
      });
      rememberCommands(db, caller.deviceId, fresh, now);
      // Where playback is moves no revision.
      if (requeued) {
        return { before, after: this.save(caller, before, value), results, stepped, followed };
      }
      for (const itemId of placed) {
        const { queue, item, position } = placeOf(value, itemId)!;
        const at = [db, caller.id, caller.deviceId, queue, itemId] as const;
        if (position !== null) savePosition(...at, position);
        if (item.heard !== undefined) saveHeard(...at, item.heard);
      }
      return { before, after: null, results, stepped, followed };
    })();
    for (const follow of followed) follow();

    if (after !== null) this.changed(caller, before, after, ran || reworks);
    else if (!reworks && told.length > 0 && !this.preparing.has(this.device(caller))) {
      void this.refreshAutoplay(caller);
    }
    if (reworks) this.reworkAutoplay(caller, after === null ? undefined : caller.deviceId);
    // Asked before Audiobookshelf is told, which dates its progress anew.
    const beaten =
      told.length === 0 ? new Map<string, QueuePosition>() : await this.beaten(caller, told);
    // Told before the marks, which wait for it, so no position undoes one.
    positions.tell(caller, places);
    positions.resend(caller);
    if (stepped) {
      this.sendMarks(caller, left);
      this.resendMarks(caller);
    }
    if (beaten.size === 0) return results;
    const late = <T extends CommandResult>(result: T): T => {
      const stands = beaten.get(result.id);
      return stands === undefined ? result : { ...result, reason: 'superseded' as const, stands };
    };
    rememberCommands(db, caller.deviceId, fresh.map(late), now);
    return results.map(late);
  }

  /**
   * `command`, when it picks a listen, as of when that was by what was heard of the title before (`pickedAt`),
   * with the listen it leaves brought to where the person is by their own account, in `standings`, or by
   * what Auralis holds.
   */
  private pickedNow(
    reads: Reads,
    command: Command,
    standings: ReadonlyMap<string, Stand>,
  ): Command {
    const title = command.type === 'add' && command.listen !== undefined && command.refs[0]?.ref;
    if (!title) return command;
    const at = pickedAt(reads, title, command.at);
    const told = newer(standings.get(key(title)) ?? null, heldStand(reads, title));
    leaveListen(reads, title, told, this.options.lookup.chapters(title), at);
    return { ...command, at };
  }

  /**
   * The mixes that keep this device's spoken queues going, to be read with the lists `commands` name when
   * those may need turns that are not kept, as they step on. One step alone needs only those of the queue in
   * use, and they are kept unless they are still being worked out.
   */
  private mixesGoing(caller: Caller, commands: readonly Command[]): Asked[] {
    const s = this.open(caller);
    const changes = commands.filter(({ type }) => type !== 'position' && type !== 'speed');
    const on = changes.filter(({ type }) => STEPS.has(type) && type !== 'back');
    const isStep = on.length === 1 && changes.every(({ type }) => STEPS.has(type));
    if (on.length === 0 || (isStep && autoplayKept('spoken', s, followed(s, 'spoken')))) return [];
    const aside = isStep ? [] : s.saved.map(({ queue }) => queue);
    return [s.queues.spoken, ...aside].flatMap(({ going }) =>
      going?.kind === 'list' ? [{ id: going.list, refs: [] }] : [],
    );
  }

  /**
   * `s` with the coming turns of the mix that keeps it going, when it keeps none for what it plays: those
   * it had were used up, or a change before this one moved on what they follow, or changed the mix. One it
   * had already keeps its id.
   */
  private withTurns(reads: Reads, lists: NamedLists, s: SessionValue): SessionValue {
    const { db, now } = this.options;
    const mix = mixGoing(reads, s);
    const after = followed(s, 'spoken');
    if (mix === null || after === null || autoplayKept('spoken', s, after)) return s;
    const reader = lists.get(mix.id)?.reader ?? keptReader(db, reads.userId, now());
    const turns = mixAhead(reads, s, mix, UPCOMING_PICKS, now(), this.titles(reader));
    if (turns.length === 0) return s;
    const picks = asPicks(turns, s.autoplay.spoken, this.deps);
    return { ...s, autoplay: { ...s.autoplay, spoken: { after, picks } } };
  }

  /** `s` with the coming turns of each mix that keeps a queue put aside going, where that keeps none. */
  private withSavedTurns(reads: Reads, s: SessionValue): SessionValue {
    const saved = s.saved.map((q) => {
      if (q.autoplay !== null || q.queue.going?.kind !== 'list') return q;
      const own = {
        ...s,
        spokenDigest: q.owner,
        queues: { ...s.queues, spoken: q.queue },
        autoplay: { ...s.autoplay, spoken: null },
      };
      return { ...q, autoplay: this.withTurns(reads, new Map(), own).autoplay.spoken };
    });
    return { ...s, saved };
  }

  /**
   * The person's lists `asked` for, by id, with who reads them. While an
   * upstream fails, or does not answer in time (logged), a list is read as Auralis knows it, so neither
   * it nor what was told along with it waits for that upstream.
   */
  private async listsNamed(caller: Caller, asked: readonly Asked[]): Promise<NamedLists> {
    const { db, lists } = this.options;
    const named: NamedLists = new Map();
    /** Whether music's upstream, or the other lists', did not answer for an earlier command. */
    const away = new Set<boolean>();
    for (const { id, refs, at } of asked) {
      let list = getList(db, caller.id, id);
      if (list === null) continue;
      const isMusic = list.kind === 'music';
      let reader: Reader | null = null;
      if (!away.has(isMusic)) {
        let err: unknown = new Error('it did not answer in time');
        await this.within(
          lists(caller, list.kind, refs).then(
            (read) => (reader = read),
            (failed: unknown) => (err = failed),
          ),
        );
        if (reader === null) {
          this.options.log.warn({ err, list: list.id }, LIST_KEPT);
          away.add(isMusic);
        }
      }
      // Reading it brings In Progress up to date.
      if (list.inProgress) list = getList(db, caller.id, id) ?? list;
      named.set(list.id, { list, reader: reader ?? keptReader(db, caller.id, this.options.now()) });
      if (list.kind === 'music') continue;
      if (list.kind === 'mix' || list.kind === 'digest') {
        // Noted, so that the runs go on past what was finished elsewhere.
        const finished = named.get(list.id)!.reader.access?.finished ?? [];
        keepPlayed(db, caller.id, 'abs', finished);
        if (list.kind === 'mix') await this.load(caller, list.items);
        continue;
      }
      const [ref] = refs;
      const run = this.runOf(named, list.id, ref && { ref, at });
      await this.load(caller, run?.refs ?? []);
    }
    return named;
  }

  /**
   * The turn Play on the mix or digest `id` begins with, or on its title or episode `tapped`; null for
   * neither, or nothing left.
   */
  private turnOf(
    reads: Reads,
    lists: NamedLists,
    id: string,
    tapped: Tapped | undefined,
    s: SessionValue,
  ): Turn | null {
    const { list, reader } = lists.get(id) ?? {};
    if (reader === undefined || (list?.kind !== 'mix' && list?.kind !== 'digest')) return null;
    const entry = mixPlays(reads, s, list, tapped?.ref, this.options.now(), this.titles(reader));
    return entry === null ? null : { mix: id, isDigest: list.kind === 'digest', entry };
  }

  /**
   * What Play on each title of `mix` plays on this device, labelled as the queue labels it, by the title's
   * key; none for one with nothing left.
   */
  async nextIn(
    caller: Caller,
    mix: StoredList,
    reader: Reader,
  ): Promise<ReadonlyMap<string, QueueEntry & EntryLabel>> {
    await this.load(caller, mix.items);
    const s = valueOf(this.open(caller));
    const [titles, at] = [this.titles(reader), this.options.now()];
    const next = mix.items.flatMap((ref): [string, QueueEntry][] => {
      const entry = mixPlays(reader.reads, s, mix, ref, at, titles);
      return entry === null ? [] : [[mediaRefKey(ref), entry]];
    });
    const { db, lookup, log } = this.options;
    const entries = next.map(([, entry]) => entry);
    // Each is indexed, or it would have no turn, so its label asks no upstream.
    const label = await labelled({ db, lookup, jellyfin: null, abs: null, log }, entries);
    return new Map(next.map(([title, entry]) => [title, { ...entry, ...label(entry) }]));
  }

  /** What a play of the list `id` plays, from the one `tapped`, as the list is now; null for nothing. */
  private runOf(lists: NamedLists, id: string, tapped: Tapped | undefined): ListRun | null {
    const named = lists.get(id);
    if (named === undefined || ['mix', 'digest'].includes(named.list.kind)) return null;
    const list = { ...named.list, items: asQueued(this.options.db, id) };
    let run = listRun(named.reader, list, tapped);
    // Known only as Auralis keeps it, one with nothing left may have something: all of it plays.
    if (run === 'empty' && named.reader.kept) {
      run = listRun(nothingPlayed(named.reader), list, tapped);
    }
    return run === 'gone' || run === 'empty' ? null : run;
  }

  /** That play, as what it puts in a queue. */
  private playOf(lists: NamedLists, id: string, tapped: Tapped | undefined): Whole | null {
    const run = this.runOf(lists, id, tapped);
    if (run === null) return null;
    const { refs, start, again } = run;
    const expansion = listExpansion(id, refs, this.options.lookup.expand);
    return expansion === null ? null : { expansion, start, again };
  }

  /**
   * Where the person's own account has them, now, in each lone item `commands` play now from there, or
   * that a list played now begins with, by ref key; an account that does not say in time, or at all
   * (logged), leaves it to what Auralis knows. A song has no place to go on from.
   */
  private async standingsOf(
    caller: Caller,
    commands: readonly Command[],
    lists: NamedLists,
  ): Promise<ReadonlyMap<string, Stand>> {
    const found = new Map<string, Stand>();
    let idle: boolean | undefined;
    const isIdle = () => (idle ??= currentOf(this.open(caller)) === null);
    const asked = commands.flatMap((command) => {
      if (command.type !== 'add' || command.refs.length > 1 || command.from !== undefined)
        return [];
      if (command.how !== 'now' && !isIdle()) return [];
      const { of } = command;
      if (of?.list !== undefined && lists.get(of.list)?.list.kind === 'music') return [];
      const [one] = command.refs;
      const { db, now } = this.options;
      const s = valueOf(this.open(caller));
      const reads = new Reads(db, caller.id);
      const tapped = one && { ref: one.ref, at: of?.at };
      const turn = of?.list === undefined ? null : this.turnOf(reads, lists, of.list, tapped, s);
      const run = of?.list && this.runOf(lists, of.list, tapped);
      const first = turn?.entry.ref ?? (run ? run.refs[run.start ?? 0] : (one?.ref ?? of?.ref));
      return [first]
        .flatMap((it) => it ?? [])
        .map(async (it) => {
          const ref = showPlays(reads, s, it, now(), of) ?? it;
          // A play just closed is dated anew there.
          await this.options.positions.settled(caller, ref);
          const [, own] = await this.standingsIn(caller, ref, false);
          if (own !== null) found.set(key(ref), own);
        });
    });
    if (asked.length > 0) await this.within(Promise.all(asked));
    return found;
  }

  /**
   * Where the person is in `ref`, the newest of what `own` says, what Auralis holds, this device's place in
   * it and, for a book, their latest run (`standIn`). Null when nothing says, or when its queue was stepped
   * to it, which plays from its start.
   */
  private placeOf(
    reads: Reads,
    s: SessionValue,
    ref: MediaRef,
    own: Stand | null,
  ): QueuePosition | 'finished' | null {
    const { current, position } = s.queues.spoken;
    const mine = (item: SessionItem) => key(item.ref) === key(ref);
    const isOn = current !== null && mine(current);
    if (isOn && position === null && this.stepTo(s, current)) return null;
    const here = [
      isOn ? position : null,
      ...queued(s.queues.spoken)
        .filter(mine)
        .map((i) => i.position ?? null),
    ].reduce((newest, one) => newer(newest, one), null);
    const kept = here === null ? null : { ...here, finished: this.isAtEnd(ref, here) };
    const told = newer(newer(own, heldStand(reads, ref)), kept);
    const row = indexedRow(reads.db, ref.source, ref.id);
    const newest = row?.kind === 'book' ? standIn(reads, row, told, this.options.lookup) : told;
    if (newest === null) return null;
    return newest.finished ? 'finished' : { ms: newest.ms, takenAt: newest.takenAt };
  }

  /**
   * The newer position Audiobookshelf knows for each of those `told`, by id, as of at most a minute ago;
   * none when it knows none, or does not say in time.
   */
  private async beaten(
    caller: Caller,
    told: readonly (ToldPosition & { id: string })[],
  ): Promise<ReadonlyMap<string, QueuePosition>> {
    const beaten = new Map<string, QueuePosition>();
    const refs = new Map(told.map(({ entry: { ref } }) => [key(ref), ref]));
    const asked = [...refs].map(async ([refKey, ref]) => {
      const own = await this.ownPosition(caller, ref, true).catch(() => null);
      if (own === null) return;
      const stands = { ms: own.ms, takenAt: own.takenAt };
      for (const t of told) {
        if (key(t.entry.ref) === refKey && t.at < own.takenAt) beaten.set(t.id, stands);
      }
    });
    await this.within(Promise.all(asked));
    return new Map(beaten);
  }

  /**
   * How many seconds commands told of `ref`'s play that a play planned of it now carries on, as when a
   * player is back in reach of the server; null when it is another play of it.
   */
  carriedOn(caller: Caller, ref: MediaRef): number | null {
    const { queues } = this.open(caller);
    const queue = QUEUES.find((q) => {
      const c = queues[q].current;
      return c !== null && key(c.ref) === key(ref);
    });
    const { current, position } = queue === undefined ? { current: null } : queues[queue];
    const heard = current?.heard;
    if (current === null || heard === undefined || heard.toldAt === null) return null;
    if (this.options.now() - heard.toldAt > CARRIES_ON_MS) return null;
    const end = this.options.lookup.endOf(current);
    const ended = end !== null && (position?.ms ?? 0) >= (end - ENDED_WITHIN_S) * 1000;
    return ended ? null : heard.seconds;
  }

  /**
   * The person's queue style or autoplay switches changed in their settings: each of their devices'
   * sessions follows the style as the engine's `setQueueStyle` says, whatever revision it is at, and
   * works autoplay out again; the new revision drops picks being worked out under the old switches.
   * Call it once the settings are stored, since a session reads them from there; `was` is the style
   * before.
   */
  followSettings(user: User, was: QueueStyle, style: QueueStyle): void {
    for (const { deviceId } of listSessions(this.options.db, user.id)) {
      this.change({ ...user, deviceId }, undefined, (s) =>
        setQueueStyle({ ...s, queueStyle: was }, style),
      );
    }
  }

  /**
   * The person's queues, on each of their devices, follow an edit of a playlist of theirs, or its being
   * `deleted`, as `followList.ts` says; `plays` is whether a play of it would play an entry. A session
   * none of this changes is not written. Call it in the transaction that writes the list, so neither is
   * kept without the other, and what it answers once that is done: autoplay then follows.
   */
  followList(
    user: User,
    edit: ListEdit | { deleted: string },
    plays: (ref: MediaRef) => boolean = () => true,
  ): () => void {
    const { db } = this.options;
    const moved = listSessions(db, user.id).flatMap(({ deviceId }) => {
      const caller = { ...user, deviceId };
      const before = this.open(caller);
      const value =
        'deleted' in edit
          ? forgetList(valueOf(before), edit.deleted, this.deps)
          : followList(valueOf(before), edit, { ...this.deps, plays });
      return value === null ? [] : [{ caller, before, after: this.save(caller, before, value) }];
    });
    return () => {
      for (const { caller, before, after } of moved) this.changed(caller, before, after);
    };
  }

  /**
   * The person's queues playing `list` are given what its import has found since they were last; `whole`,
   * once that is all it finds. A play of the list calls it first, so what it queues is all that is given.
   */
  giveFound(user: User, list: string, { whole = false } = {}): void {
    this.give(user, list, { whole })();
  }

  /** `giveFound`, as a part of what is being written: what it answers is to be called once that is. */
  private give(user: User, list: string, { whole = false } = {}): () => void {
    const { db } = this.options;
    return db.transaction(() => {
      const before = asQueued(db, list);
      given(db, list, { whole });
      const after = asQueued(db, list);
      if (isDeepStrictEqual(after, before)) return () => undefined;
      return this.followList(user, { list, before, after });
    })();
  }

  /**
   * What follows an episode or a book changed for the person: each of their devices works the spoken
   * queue's picks out again, though they follow the same entry as before; all but `done`, which did.
   */
  reworkAutoplay(user: User, done?: string): void {
    for (const { deviceId } of listSessions(this.options.db, user.id)) {
      if (deviceId === done) continue;
      void this.refreshAutoplay({ ...user, deviceId }, ['spoken']);
    }
  }

  /** Waits for every position and mark being sent upstream, when the server stops. */
  async settled(): Promise<void> {
    await this.options.positions.settled();
    await Promise.all(this.marking.values());
  }

  /** Marks each episode of `plays` played in Auralis, at `now`, and answers those to be sent (`sendMarks`). */
  private notePlayed(caller: Caller, plays: readonly SessionPlay[], now: number): MediaRef[] {
    const refs = plays.map(({ ref }) => ref).filter((ref) => this.showOf(ref) !== null);
    for (const ref of refs) markPlayed(this.options.db, caller.id, ref, now);
    return refs;
  }

  /** Sends the marks just made on `refs` to Audiobookshelf; before `resendMarks`, which leaves these be. */
  private sendMarks(caller: Caller, refs: readonly MediaRef[]): void {
    for (const ref of refs) this.send(caller, ref, this.options.now());
  }

  /**
   * Sends again each of the person's marks Audiobookshelf has not taken and is not being sent:
   * at most once in `MARK_RESEND_MS`, and no more once it refused `MARK_TRIES` sends. The local
   * mark holds either way.
   */
  private resendMarks(caller: Caller): void {
    const now = this.options.now();
    for (const [refKey, mark] of playedMarks(this.options.db, caller.id)) {
      const ref = parseMediaRefKey(refKey);
      if (mark.confirmed || ref === null || this.marking.has(`${caller.id} ${refKey}`)) continue;
      if (mark.failures >= MARK_TRIES) continue;
      if (mark.sentAt !== null && now - mark.sentAt < MARK_RESEND_MS) continue;
      this.send(caller, ref, mark.at);
    }
  }

  /** The show an Audiobookshelf episode is of, as the index holds it; null for anything else. */
  private showOf(ref: MediaRef): string | null {
    const row = indexedRow(this.options.db, ref.source, ref.id);
    return ref.source === 'abs' && row?.kind === 'episode' ? row.parentId : null;
  }

  /**
   * Whether a mark on an indexed episode waits in Auralis, since their own account lacks it, or
   * Audiobookshelf itself does yet.
   */
  private async markWaits(caller: Caller, ref: MediaRef): Promise<boolean> {
    const { householdAbs, ownReaches, db } = this.options;
    const row = indexedRow(db, ref.source, ref.id);
    if (isAuralisOwn(ref)) return true;
    if (householdAbs == null || ownReaches === undefined || row === undefined) return false;
    return !(await ownReaches(caller, row));
  }

  /**
   * Sends a mark made at `markedAt` to Audiobookshelf in the background, as the person, dated now:
   * after every play of the episode they started before the mark is closed there, on any device,
   * so a play's last sync lands before the mark and never undoes it. Notes whether Audiobookshelf
   * took it; a refusal is logged. One their own account does not reach yet stays unsent, asked again
   * at the same pace.
   */
  private send(caller: Caller, ref: MediaRef, markedAt: number): void {
    const { db, log } = this.options;
    const show = this.showOf(ref);
    if (show === null) return;
    const at = this.options.now();
    sendingMark(db, caller.id, ref, at);
    const sending = `${caller.id} ${key(ref)}`;
    const abs = this.options.clients(caller).abs;
    const sent = (async () => {
      try {
        if (await this.markWaits(caller, ref)) return;
        if (abs === null) throw new Error('no Audiobookshelf account is linked');
        await this.options.closePlay?.(caller, ref, markedAt);
        await abs.markEpisodeFinished(show, ref.id);
      } catch (err) {
        markRefused(db, caller.id, ref, at);
        log.warn({ err, ref }, MARK_FAILED);
        return;
      }
      confirmMark(db, caller.id, ref, at);
    })()
      .catch((err: unknown) => log.warn({ err, ref }, MARK_FAILED))
      .finally(() => {
        if (this.marking.get(sending) === sent) this.marking.delete(sending);
      });
    this.marking.set(sending, sent);
  }

  private save(caller: Caller, from: StoredSession, value: SessionValue): StoredSession {
    try {
      const saved = saveSession(
        this.options.db,
        caller.id,
        caller.deviceId,
        from.rev,
        value,
        this.options.now(),
      );
      if (saved === null) throw new Error('invariant: a signed-in device has no listening session');
      return saved;
    } catch (err) {
      if (err instanceof StaleRevision) throw new Refusal(409, 'stale_revision');
      throw err;
    }
  }

  /**
   * A play starts on this device: `ref` becomes its current item, unless it already is (an album
   * is, while one of its tracks is current); when it is the paused queue's, that queue resumes.
   * When `ref` is what follows in the queue, past what the device's last plan (`heldBefore`, a ref
   * key) already played, the session steps on to it; otherwise `ref` plays now, a book or an episode as
   * Play on its page has it (`playAlone`). A book goes on where the person is in it, its chapter there
   * becoming the current one (`onTo`). Answers what plays after this plan, and where to start in it.
   * It never waits for autoplay: while that is worked out it answers nothing next, and `later` gives the
   * pick once the run is over, or nothing when the device has played or stepped on meanwhile.
   * When `ref` is a saved spoken queue's current item, or what follows it once that finished, that
   * queue comes back instead, stepping on in the second case. `playId` becomes the device's
   * current play. `startAt` is where the plan starts, in seconds, unless the session says.
   */
  async played(
    caller: Caller,
    playId: string,
    ref: MediaRef,
    heldBefore: string | null,
    entries: readonly PlanEntry[],
    options: { startAt?: number } = {},
  ): Promise<{
    next: MediaRef | undefined;
    position: QueuePosition | null;
    later?: Promise<MediaRef | undefined>;
  }> {
    const { db, lookup } = this.options;
    this.plays.set(this.device(caller), { playId, recorded: new Map() });
    await this.load(caller, [ref, ...this.mixedBooks(caller)]);
    const [, own] = await this.standingsIn(caller, ref, false);
    // One started meanwhile stands.
    const playing = this.plays.get(this.device(caller));
    if (playing !== undefined && playing.playId !== playId) {
      return { next: undefined, position: null };
    }
    const isSpoken = ref.source === 'abs';
    const reads = new Reads(db, caller.id, [], caller.deviceId);
    const deps = this.playDeps(caller, reads, () => own);
    // What the plan plays: an album's tracks, or a track and the rest of its album after it.
    const covered = new Set([...lookup.covered(ref), ...entries.map((e) => key(e.entry.ref))]);
    const s = this.open(caller);
    const holding = QUEUES.find((q) => {
      const c = s.queues[q].current;
      return c !== null && covered.has(key(c.ref));
    });
    const value = valueOf(s);
    const advanced = holding === undefined ? this.advancedTo(value, ref, heldBefore) : null;
    const isAnew = holding === undefined && advanced === null;
    const playNow = () => {
      if (isSpoken) return playAlone(value, randomUUID(), ref, deps);
      // The plan plays an album in its own order, whatever they keep shuffled.
      const inOrder = { ...this.deps, shuffled: () => false };
      const added = add(value, ref, 'now', inOrder, { keeps: true });
      return added && endGoing(added);
    };
    const reached =
      holding !== undefined
        ? switchTo(value, holding, this.deps)
        : advanced && this.whereLeft(reads, value, advanced, this.options.now());
    const changed =
      reached === null ? playNow() : this.onTo(deps, reached, ref, { stepped: advanced !== null });
    let saved = s;
    let ran = false;
    let left: MediaRef[] = [];
    if (changed !== null && changed !== value) {
      const now = this.options.now();
      saved = db.transaction(() => {
        const kept = this.save(caller, s, changed);
        // Stepping on to what follows moves the episode it leaves out of a digest's queue; a Play
        // now leaves it unmarked.
        if (advanced !== null) left = this.notePlayed(caller, leftDigest(value, changed), now);
        if (left.length > 0) reads.finishedMore();
        ran = followTurns(reads, value, changed, now, this.went(advanced !== null));
        return kept;
      })();
    }
    if (advanced !== null) {
      this.sendMarks(caller, left);
      this.resendMarks(caller);
    }
    // An item the session could not take (one the index does not hold) has nothing after it.
    const now = currentOf(saved);
    if (now === null || !covered.has(key(now.ref))) return { next: undefined, position: null };
    const position = this.startIn(deps, saved, ref, entries);
    if (indexedRow(db, ref.source, ref.id)?.kind === 'book') {
      // Its place is the run's.
      const ms = position?.ms ?? Math.round((options.startAt ?? 0) * 1000);
      const spot: Spot = { ms, chapter: this.chapterAt(ref, ms) };
      followPlay(reads, s, saved, 'play', this.options.now(), spot);
    } else {
      const came: Came = isAnew ? 'play' : 'moved';
      if (followPlay(reads, s, saved, came, this.options.now())) ran = true;
    }
    const running = this.refreshAutoplay(caller, this.movedOn(s, saved, ran));
    const told = this.carriedOn(caller, now.ref) === null ? undefined : now.heard;
    const heard = { ...(told ?? { seconds: 0, toldAt: null }), playId };
    saveHeard(this.options.db, caller.id, caller.deviceId, saved.active, now.itemId, heard);
    this.options.positions.resend(caller);

    const after = this.nextAfter(valueOf(saved), covered);
    const later = after.waiting
      ? running.then(() => this.pickAfter(caller, playId, covered))
      : undefined;
    return { next: after.next, position, ...(later === undefined ? {} : { later }) };
  }

  /**
   * `after` with what autoplay plays there begun where the person's run left it, as `placeLeft` says; as it
   * is when `after` came to anything else, or to a digest's, which no such run is on.
   */
  private whereLeft(
    reads: Reads,
    before: SessionValue,
    after: SessionValue,
    at: number,
  ): SessionValue {
    const { spoken } = after.queues;
    const { current, position } = spoken;
    const was = before.queues.spoken;
    const isPick =
      current !== null &&
      position === null &&
      current.replayOf === undefined &&
      current.list === undefined &&
      ![was.current, ...queued(was)].some((item) => item?.itemId === current.itemId);
    const place = isPick ? placeLeft(reads, before, current, at) : null;
    if (place === null) return after;
    return { ...after, queues: { ...after.queues, spoken: { ...spoken, position: place } } };
  }

  /** The chapter of a book `ms` from its start is in; null for a book of none. */
  private chapterAt(ref: MediaRef, ms: number): number | null {
    const { lookup } = this.options;
    return (lookup.chapters(ref)?.length ?? 0) === 0 ? null : lookup.at(ref, ms).index;
  }

  /**
   * What plays after the covered refs, as the session now has it, while `playId` is still the
   * device's play and its current entry is still one the play covers; otherwise nothing. A session
   * that cannot be read says nothing (logged).
   */
  private pickAfter(caller: Caller, playId: string, covered: Set<string>): MediaRef | undefined {
    try {
      if (this.plays.get(this.device(caller))?.playId !== playId) return undefined;
      const s = valueOf(this.open(caller));
      const now = currentOf(s);
      if (now === null || !covered.has(key(now.ref))) return undefined;
      return this.nextAfter(s, covered).next;
    } catch (err) {
      this.options.log.warn({ err }, 'the listening session could not say what plays next');
      return undefined;
    }
  }

  /**
   * `s`, on a chapter of the book `ref`, gone on to the one the person is in, so that no report of the play
   * goes through those between. One they have no place in yet stays, but for a book just stepped on to
   * with `stepped`, and so does a mix's turn. So does one a player told of by commands: it plays on from its
   * own place, naming that entry.
   */
  private onTo(
    deps: PlayDeps,
    s: SessionValue,
    ref: MediaRef,
    { stepped }: { stepped: boolean },
  ): SessionValue {
    const { current, position } = s.queues.spoken;
    if (ref.source !== 'abs' || current?.chapter === undefined) return s;
    if (isAlone(s) || (position === null && !stepped)) return s;
    if (current.heard != null && current.heard.toldAt !== null) return s;
    const place = deps.place(s, ref);
    if (place === null) return s;
    const { index, ms } = deps.at(ref, place === 'finished' ? 0 : place.ms);
    const to = seekTo(s, deps.expand(ref)?.entries ?? [], index, deps);
    if (to === null) return s;
    const { spoken } = to.queues;
    if (stepped && to.history.length > s.history.length) {
      // Nothing was heard of the chapter it was stepped to.
      const { after } = to.history.pop()!;
      delete spoken.current!.after;
      if (after !== undefined) spoken.current!.after = after;
    }
    spoken.position = { ms, takenAt: place === 'finished' ? deps.now() : place.takenAt };
    return to;
  }

  /**
   * Where a plan for `ref` starts, from the start of the plan: in the queue's current entry, where the
   * person is in it; from its start once finished, wherever that was. A chapter that came by itself, a mix's
   * turn or autoplay's, or that nothing was heard of yet, starts at its own start unless they are in it.
   * Null when the session says of no place.
   */
  private startIn(
    deps: PlayDeps,
    s: SessionValue,
    ref: MediaRef,
    entries: readonly PlanEntry[],
  ): QueuePosition | null {
    const now = this.options.now();
    const queue = QUEUES.find((q) => {
      const c = s.queues[q].current;
      return c !== null && key(c.ref) === key(ref);
    });
    if (queue !== undefined) {
      const { position: kept } = s.queues[queue];
      const current = s.queues[queue].current!;
      const at = entries.findIndex((e) => sameEntry(e.entry, current));
      // Rounded up, so the plan never starts in the entry before it.
      const itsStart = { ms: Math.ceil((entries[at]?.start ?? 0) * 1000), takenAt: now };
      // Decision (M1.sessions): Back, or a Next within the item, lands at the start of the
      // entry it reached; the kept and upstream positions resume the same entry only.
      if (kept === null && this.stepTo(s, current)) return itsStart;
      if (queue === 'music') {
        return kept !== null && this.isAtEnd(ref, kept) ? { ms: 0, takenAt: now } : kept;
      }
      const place = deps.place(s, ref);
      if (current.chapter !== undefined && at !== -1 && (kept === null || isAlone(s))) {
        const isIn = place !== null && place !== 'finished' && deps.at(ref, place.ms).index === at;
        return isIn ? place : itsStart;
      }
      if (place === 'finished') return { ms: 0, takenAt: now };
      return place && { ms: deps.at(ref, place.ms).ms, takenAt: place.takenAt };
    }
    // An album: the track its queue is on, at the device's position in that track.
    for (const q of QUEUES) {
      const current = s.queues[q].current;
      const placed =
        current === null ? undefined : entries.find((e) => sameEntry(e.entry, current));
      if (placed === undefined) continue;
      const kept = s.queues[q].position;
      return {
        ms: Math.round(placed.start * 1000) + (kept?.ms ?? 0),
        takenAt: kept?.takenAt ?? now,
      };
    }
    return null;
  }

  /** Whether `place` is where `ref` ends. */
  private isAtEnd(ref: MediaRef, { ms }: QueuePosition): boolean {
    const end = this.options.lookup.endOf({ ref });
    return end !== null && ms >= (end - ENDED_WITHIN_S) * 1000;
  }

  /**
   * The tracks a play of `ref` plays on through, in order: when `ref` is the track one of this
   * device's queues is on, it and each queued entry stepping next reaches after it (autoplay's
   * picks are not queued), while that is the next track of its album; `album` names the album.
   * Otherwise `ref` alone, with no album.
   */
  albumRun(caller: Caller, ref: MediaRef): { album: string | null; refs: MediaRef[] } {
    const lone = { album: null, refs: [ref] };
    if (ref.source !== 'jellyfin') return lone;
    const { db } = this.options;
    const row = indexedRow(db, ref.source, ref.id);
    if (row?.kind !== 'track' || row.parentId === null) return lone;
    const order = albumTracks(db, row.parentId).map((t) => t.id);
    const s = valueOf(this.open(caller));
    const queue = QUEUES.find((q) => {
      const c = s.queues[q].current;
      return c !== null && c.chapter === undefined && key(c.ref) === key(ref);
    });
    if (queue === undefined) return lone;
    // Decision (M1.shell): a Next or Back inside an album plans the rest of the album the queue
    // holds in order, so it stays gapless; the session's progress follows a plan of many tracks.
    const queued: EngineDeps = { ...this.deps, autoplay: () => null };
    let t = switchTo(s, queue, queued);
    const refs = [ref];
    for (let at = order.indexOf(ref.id) + 1; at > 0 && at < order.length; at += 1) {
      t = step(t, 'next', queued);
      const c = currentOf(t);
      if (
        c === null ||
        c.chapter !== undefined ||
        key(c.ref) !== key({ source: 'jellyfin', id: order[at]! })
      )
        break;
      refs.push(c.ref);
    }
    return refs.length > 1 ? { album: row.parentId, refs } : lone;
  }

  /** True when a step reached `current`: a Back to it, or a Next to it from the same item. */
  private stepTo(s: SessionValue, current: SessionItem): boolean {
    if (current.replayOf !== undefined) return true;
    const followed = s.history.find((h) => h.seq === current.after);
    return followed !== undefined && key(followed.ref) === key(current.ref);
  }

  /**
   * The session stepped on to `ref`, when stepping next reaches it past only what the device's
   * last plan already played (all of an album's tracks, or the same item); null when it does not.
   */
  private advancedTo(
    s: SessionValue,
    ref: MediaRef,
    heldBefore: string | null,
  ): SessionValue | null {
    const current = currentOf(s);
    if (current === null) return null;
    const before = new Set([key(current.ref)]);
    if (heldBefore !== null) {
      const [source, ...id] = heldBefore.split(':');
      const held = { source, id: id.join(':') } as MediaRef;
      for (const k of this.options.lookup.covered(held)) before.add(k);
    }
    const t = structuredClone(s);
    for (const c of this.steps(t)) {
      if (c === null) return null;
      if (key(c.ref) === key(ref)) return t;
      if (!before.has(key(c.ref))) return null;
    }
    return null;
  }

  /**
   * What `s` itself plays as a Next steps it on, entry by entry: null once nothing follows, and no more
   * once one comes round again, as it all does while music repeats.
   */
  private *steps(s: SessionValue, deps: EngineDeps = this.deps): Generator<SessionItem | null> {
    const seen = new Set<string>();
    for (let left = lineLength(s); left > 0; left -= 1) {
      goNext(s, deps);
      const current = currentOf(s);
      if (current !== null && seen.has(current.itemId)) return;
      if (current !== null) seen.add(current.itemId);
      yield current;
    }
  }

  /**
   * `from` with the saved spoken queue the play resumes brought back: the one whose current item is
   * the plan's, else one whose current finished (or that has none) and whose next entry is the
   * plan's, stepped on to it. Null when no saved queue holds the plan's item that way.
   */
  private resumed(reads: Reads, from: SessionValue, covered: Set<string>): SessionValue | null {
    const s = this.withSavedTurns(reads, from);
    const held = s.saved.find(
      (q) => q.queue.current !== null && covered.has(key(q.queue.current.ref)),
    );
    if (held !== undefined) return resumeSaved(s, held.owner, this.deps);
    const next = s.saved.find((q) => {
      // A mix or a radio plays on whatever the switch says.
      const goesOn = s.autoplayOn.spoken || goesByItself(q.queue.going);
      const following = this.savedNext(q, goesOn);
      return following !== null && covered.has(key(following.ref));
    });
    return next === undefined
      ? null
      : step(resumeSaved(s, next.owner, this.deps), 'next', this.deps);
  }

  /**
   * What a saved queue plays next, when its current item finished (its position is within
   * `FINISHED_WITHIN_S` of the entry's end) or it has none: its next entry, else the first autoplay
   * pick it kept for that item while the spoken queue autoplays. Null when its current has not
   * finished, or nothing follows.
   */
  private savedNext(saved: SavedQueue, autoplays: boolean): QueueEntry | null {
    const { current, position } = saved.queue;
    if (current !== null) {
      // A chapter's position runs from the start of its book, so it is measured to the chapter's
      // end in the book.
      const end = this.options.lookup.endOf(current);
      if (end === null || position === null) return null;
      if (position.ms < (end - FINISHED_WITHIN_S) * 1000) return null;
    }
    const [next] = queued(saved.queue);
    if (next !== undefined) return next;
    const kept = saved.autoplay;
    if (!autoplays || kept === null || current === null || !sameEntry(kept.after, current))
      return null;
    return kept.picks[0] ?? null;
  }

  /**
   * What plays once a plan for the covered refs ends: the first entry stepping next reaches past
   * them. `waiting` when stepping reaches the queue's end with no autoplay pick kept for it yet.
   */
  private nextAfter(
    s: SessionValue,
    covered: Set<string>,
  ): { next: MediaRef | undefined; waiting: boolean } {
    const asked = this.askedReady();
    for (const c of this.steps(structuredClone(s), asked.deps)) {
      if (c === null) return { next: undefined, waiting: !asked.ready() };
      if (!covered.has(key(c.ref))) return { next: c.ref, waiting: false };
    }
    return { next: undefined, waiting: false };
  }

  /**
   * False when a Next from `s` would ask autoplay for a pick it keeps none of yet: its queue ends
   * there and the play ending is not the one the kept pick was worked out for.
   */
  private autoplayReady(s: SessionValue): boolean {
    const asked = this.askedReady();
    step(s, 'next', asked.deps);
    return asked.ready();
  }

  /** `deps`, with whether autoplay had worked out what it was asked for last. */
  private askedReady(): { deps: EngineDeps; ready: () => boolean } {
    let ready = true;
    const deps: EngineDeps = {
      ...this.deps,
      autoplay: (queue, session, ended) => {
        ready = autoplayKept(queue, session, ended);
        return this.deps.autoplay(queue, session, ended);
      },
    };
    return { deps, ready: () => ready };
  }

  /**
   * Before a Next: when it reaches the queue's end while autoplay is being worked out for this
   * device, waits for that run (up to the wait) so the Next plays its pick.
   */
  async beforeNext(caller: Caller): Promise<void> {
    if (!this.preparing.has(this.device(caller))) return;
    if (this.autoplayReady(valueOf(this.open(caller)))) return;
    await this.within(Promise.all(this.preparing.get(this.device(caller)) ?? []));
  }

  /**
   * Keeps where this device is in the plan it holds, from a report `seconds` into the plan, when
   * the plan is the device's current play; a report from any other play changes nothing. When
   * the position falls in a later entry of the plan than the queue's current one, the active
   * queue steps on to it, each entry passed recorded as played unless this play recorded it
   * already (after a seek back); an entry outside the plan in
   * between (an item put next) stops it, but not a seek in a mix or after Clear (`soughtOn`), which `sought` or a
   * place well past the entry's end tells. When it falls in an earlier one, a seek back, the active
   * queue moves back to it, history untouched. The person's run of it is there too, `listened`
   * seconds on. Then works autoplay out again when the last run is over two minutes old.
   */
  progress(caller: Caller, plan: HeldPlan, seconds: number, listened = 0, sought = false): void {
    // Decision (M1.sessions): a report applies only when it belongs to the device's current play;
    // a late one from a play a Back, Next or Play now left behind would undo that step.
    const playing = this.plays.get(this.device(caller));
    if (playing?.playId !== plan.playId) return;
    const s = this.open(caller);
    const now = this.options.now();
    const at = entryAt(plan.entries, seconds);
    const target = plan.entries[at];
    const position = (entry: QueueEntry | undefined, start: number) => ({
      ms: Math.round(
        (seconds - (entry === undefined || key(entry.ref) === plan.ref ? 0 : start)) * 1000,
      ),
      takenAt: now,
    });
    const reported: Heard = { seconds: 0, toldAt: null, playId: plan.playId };
    const spoken = s.queues.spoken.current;
    let reworks = false;
    if (target !== undefined && spoken !== null && isOwnEntry(spoken)) {
      if (key(spoken.ref) === key(target.entry.ref)) {
        const ms = Math.round(seconds * 1000);
        const since = [s.queues.spoken.position?.takenAt];
        const heard = { entry: target.entry, ms, listened, at: now, since };
        reworks = hearRun(this.options.db, caller, heard, now);
      }
    }
    let moved = false;
    for (const queue of QUEUES) {
      const current = s.queues[queue].current;
      if (current === null) continue;
      const placed = plan.entries.findIndex((e) => sameEntry(e.entry, current));
      if (placed === -1) {
        // The plan's own item, queued as one entry: the position is in that item.
        if (key(current.ref) === plan.ref) {
          savePosition(this.options.db, caller.id, caller.deviceId, queue, current.itemId, {
            ms: Math.round(seconds * 1000),
            takenAt: now,
          });
        }
        continue;
      }
      if (placed === at) {
        savePosition(
          this.options.db,
          caller.id,
          caller.deviceId,
          queue,
          current.itemId,
          position(target?.entry, target?.start ?? 0),
        );
      } else if (placed < at && queue === s.active) {
        const isSeek = sought || seconds > plan.entries[placed + 1]!.start + RUNS_OVER_S;
        const stepped =
          this.steppedThrough(
            valueOf(s),
            plan.entries.slice(placed + 1, at + 1),
            playing.recorded,
          ) ?? (isSeek ? this.soughtOn(valueOf(s), plan, at, playing.recorded) : null);
        if (stepped !== null) {
          stepped.queues[queue].position = position(target?.entry, target?.start ?? 0);
          stepped.queues[queue].current!.heard = reported;
          const { db } = this.options;
          db.transaction(() => {
            this.save(caller, s, stepped);
            followTurns(new Reads(db, caller.id), valueOf(s), stepped, now, this.went(true));
          })();
          moved = true;
        }
      } else if (placed > at && queue === s.active) {
        // Decision (M1.sessions): a seek is not a play. The session moves back to the entry the
        // position falls in and keeps the position there; nothing is recorded or removed.
        const entries = plan.entries.map(({ entry }) => entry);
        const back = movedBack(valueOf(s), queue, entries, at, placed, this.deps);
        back.queues[queue].position = position(target?.entry, target?.start ?? 0);
        back.queues[queue].current!.heard = reported;
        this.save(caller, s, back);
        moved = true;
      }
    }
    if (reworks) this.reworkAutoplay(caller);
    else if (moved || (autoplayStale(s, now) && !this.preparing.has(this.device(caller)))) {
      this.refreshAutoplay(caller);
    }
  }

  /**
   * `s` gone back, as a `position` with `backTo` says, to the chapter `ms` into the book of `place`,
   * under the id `backTo` unless another entry has it, and the current entry there; null when `place` is
   * no chapter its queue is on, `ms` is past it, or the book's chapters cannot be read.
   */
  private wentBack(
    s: SessionValue,
    { queue, item }: Placed,
    ms: number,
    backTo: string,
  ): { session: SessionValue; queue: QueueType; item: SessionItem } | null {
    const { chapter, ref, itemId } = item;
    const { lookup } = this.options;
    if (chapter === undefined || s.queues[queue].current?.itemId !== itemId) return null;
    // Chapters that cannot be read say nothing of where `ms` is.
    if (lookup.chapters(ref) === null) return null;
    const { index } = lookup.at(ref, ms);
    if (index > chapter) return null;
    const chapters = lookup.expand(ref)?.entries ?? [];
    const session =
      index === chapter
        ? structuredClone(s)
        : movedBack(s, queue, chapters, index, chapter, this.deps, { beforeWalk: true });
    const { current } = session.queues[queue];
    const [id] = idsFor(session, [backTo], this.deps);
    const now = { ...current!, itemId: id! };
    session.queues[queue].current = now;
    return { session, queue, item: now };
  }

  /**
   * `s` stepped next through exactly `path`, in order; null when a step lands anywhere else. An
   * entry the play recorded already (`recorded`, its play by entry) is not recorded again: the
   * entry stepped to follows that play instead. Each entry recorded joins `recorded`.
   */
  private steppedThrough(
    s: SessionValue,
    path: readonly PlanEntry[],
    recorded: Map<string, number>,
  ): SessionValue | null {
    let t = s;
    const added = new Map<string, number>();
    for (const { entry } of path) {
      const length = t.history.length;
      const ended = currentOf(t);
      t = step(t, 'next', this.deps);
      const c = currentOf(t);
      if (c === null || !sameEntry(c, entry)) return null;
      const played = t.history.length > length ? t.history.at(-1)! : undefined;
      if (played === undefined) continue;
      const earlier = recorded.get(entryKey(played)) ?? added.get(entryKey(played));
      if (earlier === undefined) added.set(entryKey(played), played.seq);
      else {
        t.history.pop();
        // Its first play put it at the end of a queue that repeats already.
        const again = queued(t.queues.music).findLast((i) => i.again && i.itemId === ended?.itemId);
        for (const list of listsOf(t.queues.music)) {
          if (again !== undefined && list.includes(again)) list.splice(list.indexOf(again), 1);
        }
        if (c.after === played.seq) c.after = earlier;
      }
    }
    for (const [k, seq] of added) recorded.set(k, seq);
    return t;
  }

  /**
   * `s` gone on to the chapter of `plan` at `at`, where a seek in a mix, or after Clear, went: it plays, as
   * its book's turn still, and what comes next stays. The chapter left joins `recorded`. Null for anything else.
   */
  private soughtOn(
    s: SessionValue,
    { entries }: HeldPlan,
    at: number,
    recorded: Map<string, number>,
  ): SessionValue | null {
    const { going, cleared } = s.queues.spoken;
    if (going?.kind !== 'list' && !cleared) return null;
    const chapters = entries.map(({ entry }) => entry);
    const to = seekTo(s, chapters, at, this.deps);
    const left = to?.history.at(-1);
    if (left !== undefined && to!.history.length > s.history.length) {
      recorded.set(entryKey(left), left.seq);
    }
    return to;
  }

  /**
   * This device's session as a player reads it: both queues as the queue page shows them, what is
   * current in each and what plays next, ready to play. Autoplay's picks are those kept for what each queue follows now, never
   * worked out here. With `kept`, as a change's answer has it, where the person is upstream may be a
   * minute old, so a tap waits on no upstream read that the one before it made.
   */
  async view(caller: Caller, { kept = false } = {}): Promise<SessionView> {
    const { db, lookup, log } = this.options;
    const s = this.open(caller);
    const ahead = upcoming(valueOf(s), this.deps);
    const played = s.history
      .slice(-PLAYED_SHOWN)
      .map(({ after: _after, group: _group, ...play }) => play);
    const queues = { music: this.queueOf(s, 'music'), spoken: this.queueOf(s, 'spoken') };
    const on = { music: onOf(s, 'music'), spoken: onOf(s, 'spoken') };
    const entries = [
      ...QUEUES.flatMap((type) => {
        const { user, context, line } = queues[type];
        return [
          ...(on[type] === null ? [] : [on[type].item]),
          ...[...user, ...(context?.items ?? []), ...line],
          ...pendingPicks(type, s).slice(0, 1),
        ];
      }),
      ...ahead.map(({ item }) => item),
      ...played,
    ];
    await this.load(
      caller,
      entries.map((e) => e.ref),
    );
    const { abs } = this.options.clients(caller);
    const jellyfin = { getPlayable: (id: string) => this.playable(caller, id) };
    const [label, next, music, spoken] = await Promise.all([
      labelled({ db, lookup, jellyfin, abs, log }, entries),
      this.ready(caller, valueOf(s), ahead),
      this.onIn(caller, s, 'music', on.music, kept),
      this.onIn(caller, s, 'spoken', on.spoken, kept),
    ]);
    const named = (entry: Unlabelled): UpcomingEntry => ({ ...entry, ...label(entry) });
    const { rev, active, switchAfterCurrent, repeat, queueStyle } = s;
    const view = (type: QueueType, position: QueuePosition | null) =>
      labelledQueue({ ...queues[type], position }, pendingPicks(type, s)[0], played, label);
    return {
      person: caller.id,
      rev,
      style: queueStyle,
      active,
      switchAfterCurrent,
      switchAtEnd: switchAtEnd(s),
      shuffle: isShuffled(s),
      repeat,
      queues: {
        music: view('music', music?.position ?? null),
        spoken: view('spoken', spoken?.position ?? null),
      },
      currents: {
        music: music === null ? null : named(music.entry),
        spoken: spoken === null ? null : named(spoken.entry),
      },
      upcoming: next.map(named),
    };
  }

  /**
   * What a queue is `on`, ready to play, and where it is in that item: the newer of this device's position
   * and the upstream's. The entry starts there; with no position kept here, a step
   * to it starts it anew, and so does having finished it, which puts it at 0 as of then. The position is
   * null for one that waits, as the queue is not on it yet. Null on no entry.
   */
  private async onIn(
    caller: Caller,
    s: StoredSession,
    queue: QueueType,
    on: On | null,
    kept: boolean,
  ): Promise<{ entry: Unlabelled; position: QueuePosition | null } | null> {
    if (on === null) return null;
    const { item, position: own } = on;
    const standings = await this.standingsIn(caller, item.ref, kept);
    const newest = newer(...standings);
    // Only for a device that keeps no place of its own in it. One that does goes by the newer of the two,
    // so by the finish itself, unless Auralis alone knows of that.
    const over =
      own === null && newest?.finished === true ? { ms: 0, takenAt: newest.takenAt } : null;
    const position = over ?? newer(own, positionOf(standings));
    const anew = over !== null || (own === null && this.stepTo(s, item));
    const reached = { queue, item, autoplay: false };
    return {
      entry: await this.entryReady(caller, reached, anew ? null : position),
      position: item.paused ? null : position,
    };
  }

  /** What plays next with how to play it, short of its labels. */
  private async ready(
    caller: Caller,
    s: SessionValue,
    ahead: readonly Reached[],
  ): Promise<Unlabelled[]> {
    const reads = new Reads(this.options.db, caller.id);
    // Asked only when something ahead may be part heard.
    const resumes = ahead.some(({ item, anew }) => item.ref.source === 'abs' && !anew);
    const stands = resumes ? await this.standsOf(caller) : new Map<string, QueuePosition>();
    return Promise.all(
      ahead.map((reached) => {
        const { item, autoplay, anew } = reached;
        const upstream = anew ? null : (stands.get(item.ref.id) ?? null);
        // A digest's goes by no run of the person's.
        const isRun = autoplay && !anew && s.spokenDigest === null;
        const left = isRun ? placeLeft(reads, s, item, this.options.now()) : null;
        return this.entryReady(caller, reached, newer(reached.position ?? left, upstream));
      }),
    );
  }

  /** An entry with how to play it from `position`, short of its label. */
  private async entryReady(
    caller: Caller,
    { queue, item, autoplay }: Pick<Reached, 'queue' | 'item' | 'autoplay'>,
    position: QueuePosition | null,
  ): Promise<Unlabelled> {
    const { db, lookup } = this.options;
    const played = await tracksOf(item, {
      db,
      lookup,
      playable: (id: string) => this.playable(caller, id).catch(() => null),
      streamed: (id: string) => this.options.streamed?.(id) ?? null,
    });
    const speed = speedOf(db, caller.id, item.ref);
    return {
      ...shownItem(item),
      queue,
      art: artOf(db, item.ref),
      autoplay,
      startAt: startAt(played, position),
      ...(speed === undefined ? {} : { speed }),
      ...(played.end === undefined ? {} : { endAt: played.end }),
      tracks: played.tracks,
    };
  }

  /** A Jellyfin track as the person reaches it, or Auralis when the index holds it; read once. */
  private playable(caller: Caller, id: string): Promise<PlayableItem> {
    const row = indexedRow(this.options.db, 'jellyfin', id);
    return this.playables.get(`${caller.id} ${id} ${row?.version ?? ''}`, async () => {
      const own = this.options.clients(caller).jellyfin;
      const household = row === undefined ? null : (this.options.householdJellyfin ?? null);
      if (own === null && household === null) throw new Error('no Jellyfin account is linked');
      try {
        return await (own ?? household!).getPlayable(id);
      } catch (err) {
        if (own === null || household === null) throw err;
        return household.getPlayable(id);
      }
    });
  }

  /**
   * Where the person is in each book and episode they are part way through, by its id: the newer of
   * Audiobookshelf's, at most a minute old, and what Auralis holds. A failed read (logged) leaves
   * what Auralis holds.
   */
  private async standsOf(caller: Caller): Promise<Map<string, QueuePosition>> {
    const { db, log, positions } = this.options;
    const abs = this.options.clients(caller).abs;
    const own =
      abs === null
        ? new Map<string, QueuePosition>()
        : await this.standings
            .get(caller.id, async () => {
              const { mediaProgress } = await abs.getMe();
              return new Map(
                mediaProgress.flatMap((p): [string, QueuePosition][] => {
                  if (p.lastUpdate === undefined) return [];
                  const id = p.episodeId ?? p.libraryItemId;
                  // Finished, it starts over.
                  const ms = p.isFinished ? 0 : Math.round(p.currentTime * 1000);
                  const takenAt = positions.madeAt(caller, { source: 'abs', id }, p.lastUpdate);
                  return [[id, { ms, takenAt }]];
                }),
              );
            })
            .catch((err: unknown) => {
              log.warn(
                { err },
                'where the person is could not be read; what plays next starts over',
              );
              return new Map<string, QueuePosition>();
            });
    const stands = new Map(own);
    for (const [id, held] of heldProgressOf(db, caller.id, 'abs')) {
      const ms = held.finished ? 0 : Math.round(held.position * 1000);
      stands.set(id, newer({ ms, takenAt: held.updatedAt }, own.get(id) ?? null)!);
    }
    return stands;
  }

  /**
   * Where the plan this device holds must stop instead of playing on, in seconds from its start:
   * the end of the entry its active queue is on, when the plan's next entry is not what plays
   * after it (an item put next mid-album or mid-book, or the rest taken out). Undefined when the
   * plan plays on, when the active queue is on its last entry or on none of its entries, or when
   * the plan is not the device's current play. A `position` already at or past that cut is the
   * answer itself: the plan stops now.
   */
  endAt(caller: Caller, plan: HeldPlan, position?: number): number | undefined {
    if (this.plays.get(this.device(caller))?.playId !== plan.playId) return undefined;
    const s = valueOf(this.open(caller));
    const current = currentOf(s);
    if (current === null) return undefined;
    const placed = plan.entries.findIndex((e) => sameEntry(e.entry, current));
    const following = placed === -1 ? undefined : plan.entries[placed + 1];
    if (following === undefined) return undefined;
    const after = currentOf(step(s, 'next', this.deps));
    if (after !== null && sameEntry(after, following.entry)) return undefined;
    return position !== undefined && position >= following.start ? position : following.start;
  }

  /** A queue of `s` as a client sees it, short of its titles. */
  queueOf(s: StoredSession, type: QueueType): Queue {
    const { db } = this.options;
    return shownQueue(s, type, s.rev, (from) => titleOf(db, s.userId, from));
  }

  /**
   * Where the person is in `ref` beyond this device, and when that was: what Auralis holds, then what
   * Audiobookshelf says of a book or an episode. Jellyfin keeps no resume point for music. Null where there
   * is none; a failed read (logged) counts for nothing. With `kept`, Audiobookshelf's may be a minute old.
   */
  private async standingsIn(caller: Caller, ref: MediaRef, kept: boolean): Promise<Standings> {
    if (ref.source !== 'abs') return [null, null];
    const held = heldStand(new Reads(this.options.db, caller.id), ref);
    try {
      return [held, await this.ownPosition(caller, ref, kept)];
    } catch (err) {
      this.options.log.warn({ err, ref }, 'upstream progress could not be read; the device’s wins');
      return [held, null];
    }
  }

  /** Where the person is in `ref` on their own Audiobookshelf account; null when it says nothing. */
  private async ownPosition(caller: Caller, ref: MediaRef, kept: boolean): Promise<Stand | null> {
    const abs: AbsClient | null = this.options.clients(caller).abs;
    if (ref.source !== 'abs' || abs === null || isAuralisOwn(ref)) return null;
    const read = async (): Promise<Stand | null> => {
      const row = indexedRow(this.options.db, ref.source, ref.id);
      const progress =
        row?.kind === 'episode' && row.parentId !== null
          ? await abs.findMyEpisodeProgress(row.parentId, ref.id)
          : await abs.findMyProgress(ref.id);
      return progress?.lastUpdate === undefined
        ? null
        : {
            ms: Math.round(progress.currentTime * 1000),
            takenAt: progress.lastUpdate,
            finished: progress.isFinished,
          };
    };
    const asked = `${caller.id} ${key(ref)}`;
    const own = await (kept ? this.places.get(asked, read) : this.places.anew(asked, read));
    return own && { ...own, takenAt: this.options.positions.madeAt(caller, ref, own.takenAt) };
  }

  /**
   * Works autoplay's picks out again for this device, in the background, as the person, for each
   * queue due for it or named in `moved`: those that follow another entry since a change, whose
   * picks the engine carried over but which are now fewer. Keeps them unless the session changed
   * meanwhile. Then it works them out once more on the newer
   * session; a second miss is logged and leaves the picks to the next run. Answers when the run
   * is over, never failing (a failure is logged).
   */
  refreshAutoplay(caller: Caller, moved: readonly QueueType[] = []): Promise<void> {
    const device = this.device(caller);
    const runs = this.preparing.get(device) ?? new Set<Promise<void>>();
    this.preparing.set(device, runs);
    const run: Promise<void> = this.prepare(caller, moved)
      .catch((err: unknown) => this.options.log.warn({ err }, 'autoplay could not be worked out'))
      .finally(() => {
        runs.delete(run);
        if (runs.size === 0 && this.preparing.get(device) === runs) this.preparing.delete(device);
      });
    runs.add(run);
    return run;
  }

  private device(caller: Caller): string {
    return `${caller.id} ${caller.deviceId}`;
  }

  /** Waits for `work`, or for the wait to run out, whichever is first. */
  private async within(work: Promise<unknown>): Promise<void> {
    let timer: NodeJS.Timeout | undefined;
    const waited = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, this.options.autoplayWaitMs ?? AUTOPLAY_WAIT_MS);
    });
    try {
      await Promise.race([work, waited]);
    } finally {
      clearTimeout(timer);
    }
  }

  /** Has a spoken radio that found some of what comes next, but not all, look on for the rest. */
  private radioOn(caller: Caller, before: SessionValue, { queues, autoplay }: SessionValue): void {
    const found = autoplay.spoken?.picks ?? [];
    const had = before.autoplay.spoken?.picks ?? [];
    const isFuller = found.some(({ itemId }) => !had.some((pick) => pick.itemId === itemId));
    if (queues.spoken.going?.kind === 'radio' && isFuller && found.length < UPCOMING_PICKS) {
      void this.refreshAutoplay(caller, ['spoken']);
    }
  }

  private async prepare(caller: Caller, moved: readonly QueueType[]): Promise<void> {
    const { db, lookup, log } = this.options;
    for (let tries = 0; tries < 2; tries += 1) {
      const s = this.open(caller);
      const due = new Set([...autoplayDue(s, this.options.now()), ...moved]);
      if (due.size === 0) return;
      const clients = this.options.clients(caller);
      await lookup.load(lookup.autoplayBooks(s), this.chapterSource(caller));
      const household = this.options.householdJellyfin ?? null;
      const unlinked = (service: string) => () =>
        Promise.reject(new Error(`no ${service} account is linked`));
      const done = await prepareAutoplay(
        valueOf(s),
        {
          db,
          userId: caller.id,
          expand: (ref) => lookup.expand(ref),
          titles: (mix) => this.titlesNow(caller, mix),
          read: (books) => lookup.load(books, this.chapterSource(caller)),
          books: lookup,
          madeAt: (ref, lastUpdate) => this.options.positions.madeAt(caller, ref, lastUpdate),
          household: this.options.householdAbs != null,
          // Someone with no account of their own has finished what Auralis holds, and nothing there.
          abs: clients.abs ?? {
            getMe:
              this.options.householdAbs == null
                ? unlinked('Audiobookshelf')
                : () => Promise.resolve({ id: '', username: '', mediaProgress: [], bookmarks: [] }),
          },
          jellyfin:
            clients.jellyfin ??
            (household === null
              ? { getInstantMix: unlinked('Jellyfin') }
              : indexedMix(household, db)),
          log,
          now: this.options.now,
          newId: randomUUID,
          ...(this.options.ytmusic === undefined ? {} : { ytmusic: this.options.ytmusic }),
          ...(this.options.spokenRadio === undefined
            ? {}
            : { spokenRadio: this.options.spokenRadio }),
        },
        [...due],
      );
      // A session that moved on meanwhile is read again and its picks worked out once more.
      if (saveAutoplay(db, caller.id, caller.deviceId, s.rev, done)) {
        this.radioOn(caller, s, done);
        return;
      }
    }
    log.warn({ deviceId: caller.deviceId }, AUTOPLAY_MISSED);
  }
}
