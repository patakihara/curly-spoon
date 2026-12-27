/**
 * The web's player store: what is loaded, where it is, whether it plays, its speed and its sleep
 * timer, kept outside React and read through `useSyncExternalStore`. Playing an item plans it
 * (`POST /api/play`) and hands the plan to the engine (`playback.ts`). While it plays it reports
 * every 10 s, and on playing again, pause, seek and close, numbered from 0 on each play, with the time
 * the audio went on since the last report the server took, on a monotonic clock. A cut the server
 * answers (`endAt`) goes to the engine; a cut at or before where it is stops it at once and steps on.
 *
 * It holds this device's session as the server last answered it, and plays on from it by itself: at
 * an item's end, at a Next or a jump, the entry of `upcoming` starts at once from its own tracks,
 * loaded ahead of the end, and the server is told `started`. Only then is the entry planned, so its
 * reports go to a play of its own, and what is heard goes on in that plan without a break. An entry
 * with no tracks, and a Back, go through the server: the session steps and what it plays now is
 * planned. Every change is made to the session held first (`line.ts`), then logged as a command
 * (`log.ts`) and sent; the server's answer takes its place.
 *
 * Out of the server's reach, the player goes on down that list as far as its audio loads, and pauses
 * and says so where it does not. What it does stays in the log, sent in order once the server is
 * reached again, always before anything is planned, and never interrupting what plays. Listening is
 * told once: to the play while there is one, else by the `position` that goes before the command
 * leaving an entry.
 *
 * Playing, pausing, seeking and the sleep timer act on the audio at once and wait for no request;
 * what asks the server runs one at a time, in order. A server that fails, or that something else
 * answers for, counts as out of reach, and is tried again after waits that grow. Nothing leaves the log
 * until the server has settled it: when it refuses a batch, or keeps breaking on one while it answers
 * everything else, the commands go one by one, and only the one at fault is given up. The log and the
 * session belong to one person, whom the server names; the sign-in passing to another lets go of both.
 *
 * Closing a play is best-effort: a failed close is logged and never keeps the player from what comes
 * next. A play the server no longer holds (404) is planned again without a break, or, after a pause,
 * from where the server says to start when that is somewhere else, since another device may have gone
 * on. After a reload, `restore` plans what this device's session plays, paused where it stopped, once
 * the server can be reached; as the page is hidden, a last report goes out that the browser keeps
 * sending while it unloads. A request refused for want of a sign-in (401) stops everything and says
 * so. Music is named by the playing track's own title, and its place is within that track. Putting an
 * item next first says where it is, so the server cuts the play after the part playing, not one it
 * left. An item that cannot be planned leaves the player on what it had, or idle; the shell binds no
 * status to show it, so it is logged. A song a step or an end lands on that cannot play is stepped
 * over, saying which, and so is a streamed song whose audio fails for good; `MOST_SKIPPED` in a row
 * stop the player and say that. A song heard ends the run. A music queue that runs out with nothing for
 * autoplay stops the player and says that too, but not after Clear. Repeating one song is the player's own: it plays the
 * song's part of the plan over.
 */
import {
  COMMANDS_MAX,
  type Command,
  type CommandsAnswer,
  ErrorResponse,
  type MediaRef,
  PlaybackPlan,
  ProgressAnswer,
  Queue,
  type QueueViewItem,
  type RepeatMode,
  SessionView,
  UPCOMING_QUEUED,
  type UpcomingEntry,
} from '@auralis/schema';
import { type ApiClient, createApiClient } from '../api/client';
import {
  createPlayer,
  type Player,
  type PlayerOptions,
  PRELOAD_LEAD_S,
  type ProgressReport,
} from '../playback';
import { answers, ANSWER_WITHIN_MS, made, newId, sendCommands, type Told } from './commands';
import { type Known, knownItem } from './known';
import {
  addedNext,
  atSpeed,
  cleared,
  currentOf,
  isSpeedOf,
  itemOf,
  moved,
  movedBack,
  movedTo,
  once,
  removed,
  renamed,
  repeated,
  restOf,
  shuffled,
  soughtOn,
} from './line';
import { type CommandLog, createCommandLog, pageLog } from './log';
import { browserMediaControls, type MediaControls, type Transport } from './media-session';
import { browserPeople, type People } from './people';
import { isReady, lengthOf, type Part, partAt, partsOf, planOf, type Ready } from './parts';

/** The speed steps, slowest first; after the fastest comes the slowest again. */
export const SPEED_STEPS = [0.8, 1, 1.25, 1.5, 1.75, 2] as const;

/** The sleep timer's steps: off, minutes, the end of the chapter, then off again. */
export const SLEEP_STEPS = ['off', 15, 30, 45, 60, 'chapter'] as const;

/** How often a playing item reports where it is. */
export const REPORT_EVERY_MS = 10_000;

const MINUTE_MS = 60_000;

/** How many songs in a row may be stepped over before the player stops and says so. */
export const MOST_SKIPPED = 5;

/** How near a stop counts as at it: the engine moves back onto a stop, so this is only rounding. */
const AT_STOP_S = 0.01;

/** Time, and timers on it: the browser's own by default, a test's by hand. */
export interface Clock {
  /** Milliseconds on a clock that never goes back. */
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

const browserClock: Clock = {
  // Decision (M1.shell): listening is timed on the monotonic clock; the wall clock can be set back.
  now: () => performance.now(),
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export interface PlayerStoreOptions {
  /** The API; same origin by default. */
  api?: ApiClient;
  /** Makes the engine for a plan; `playback.ts`'s by default. */
  createPlayer?: (plan: PlaybackPlan, options: PlayerOptions) => Player;
  clock?: Clock;
  /** The system's media controls; the browser's media session by default. */
  controls?: MediaControls;
  /** Calls `send` as the page is hidden, for good or into the back cache: `pagehide`. */
  onPageHide?: (send: () => void) => void;
  /** What the server has yet to be told of a person; kept in the browser's own storage by default. */
  log?: (person: string) => CommandLog;
  /** What the browser's other tabs say of who is signed in, and are told. */
  people?: People;
  /** What the pages have read of an item, for its row in the queue. */
  known?: (ref: MediaRef) => Known | null;
  /** Calls `back` as the browser finds a network again: `online`. */
  onOnline?: (back: () => void) => void;
  /** The server refused a request for want of a sign-in; the player has stopped. */
  onSignedOut?: () => void;
}

const browserPageHide = (send: () => void) => {
  if (typeof window !== 'undefined') window.addEventListener('pagehide', send);
};

const browserOnline = (back: () => void) => {
  if (typeof window !== 'undefined') window.addEventListener('online', back);
};

/** What the store holds, one unchanging object per change. */
export interface PlayerState {
  /** What is loaded, by its ref, and its plan; both null while nothing is. */
  ref: MediaRef | null;
  plan: PlaybackPlan | null;
  /** Seconds from the item's start. */
  position: number;
  /** The whole item's length in seconds. */
  duration: number;
  playing: boolean;
  /** How fast it plays: what the person chose for this book or show, 1 for music. */
  speed: number;
  /** The sleep timer as the player names it: "Off", "23 min", "End of chapter". */
  sleep: string;
  /**
   * Whether what a reload left has been looked for, found or not: until then, nothing loaded may
   * only mean not yet.
   */
  restored: boolean;
  /** The streamed song last refused a plan, and the server's word for why, until the next change. */
  refused: Refused | null;
  /**
   * This device's session, as the server last answered it with what was done here since; null until
   * it is read, as while nothing has been loaded.
   */
  session: SessionView | null;
}

/**
 * A song the server would not plan; no word when no answer came. One met in a queue was stepped
 * over: `skipped` says so, and `stoppedAfter` that so many in a row stopped the player. `ranOut`
 * says the music queue ran out after this song with nothing for autoplay to play, so the music
 * stopped. `unreachable` says the server cannot be reached and no more audio is loaded.
 */
export interface Refused {
  ref: MediaRef;
  error: string | null;
  skipped?: { title: string | null };
  stoppedAfter?: number;
  ranOut?: true;
  unreachable?: true;
}

export interface PlayerStore {
  subscribe(listener: () => void): () => void;
  getState(): PlayerState;
  /** Plans `ref` and plays it. */
  play(ref: MediaRef): Promise<void>;
  /** Goes on with the listen `listen` of the book or show `title`, by its id, or starts a `new` one of a book. */
  playListen(title: MediaRef, listen: string): Promise<void>;
  /**
   * Plays list `id` in its order, from `start`, one of its entries, when given: the list's route
   * makes the spoken queue, and its current item is planned and played.
   */
  playList(id: string, start?: MediaRef): Promise<void>;
  /**
   * Plans what this device's session plays, paused where it stopped, unless something is loaded
   * already: what a reload left. Once only, however often it is asked; nothing where no one is
   * signed in.
   */
  restore(): Promise<void>;
  /** Puts `ref` next in its queue; with nothing loaded, plays it. */
  queueNext(ref: MediaRef): Promise<void>;
  resume(): Promise<void>;
  pause(): Promise<void>;
  /** Moves to `position` seconds from the item's start. */
  seek(position: number): Promise<void>;
  /** Moves `seconds` on, or back when negative. */
  skip(seconds: number): Promise<void>;
  step(direction: 'next' | 'back'): Promise<void>;
  /** Plays the queued entry or autoplay's pick `itemId` now, passing over those before it. */
  jump(itemId: string): Promise<void>;
  /** Takes entries out of their queues. */
  remove(itemIds: string[]): Promise<void>;
  /** Puts an entry right before another of its queue, or last with null. */
  move(itemId: string, before: string | null): Promise<void>;
  /** Leaves the queue the controls drive its current item alone: nothing follows it by itself either. */
  clear(): Promise<void>;
  /** Music's shuffle, turned on or off. */
  toggleShuffle(): Promise<void>;
  /** Music's repeat: off, the queue, one song, and off again. */
  cycleRepeat(): Promise<void>;
  cycleSpeed(): void;
  cycleSleep(): void;
  /** No page now says why a song was refused. */
  forgetRefused(): void;
}

type Sleep = { kind: 'off' } | { kind: 'timer'; endsAt: number } | { kind: 'chapter'; at: number };

const logClose = (error: unknown) => console.warn('closing a play failed', error);

/** Logs an item that could not be planned: the shell binds no status to show it in. */
const logPlay = (ref: MediaRef | string) => console.warn('playing failed', ref);

/** What is heard at a place in a plan: its name, and the span of the plan it is the place in. */
export interface Heard {
  title: string;
  sub: string | null;
  /** Where the span starts in the plan, and how long it is, in seconds. */
  offset: number;
  duration: number;
  /** The plan's track it is, for music; null for a spoken item, heard whole. */
  track: number | null;
}

/**
 * What is heard at `position` in `plan`: for music, the track playing there, by its own title and
 * artists, falling back to the plan's; for a book or an episode, the whole item.
 */
export function heardAt(plan: PlaybackPlan, position: number): Heard {
  const { meta, tracks } = plan;
  if (meta.variant !== 'music') {
    return { title: meta.title, sub: meta.sub, offset: 0, duration: lengthOf(plan), track: null };
  }
  let index = 0;
  for (let i = 0; i < tracks.length; i++) if (tracks[i]!.offset <= position) index = i;
  const track = tracks[index]!;
  return {
    title: track.title ?? meta.title,
    sub: track.sub ?? meta.sub,
    offset: track.offset,
    duration: track.duration,
    track: index,
  };
}

/** Where the chapter holding `position` ends; with none, the file's end, else the item's. */
const chapterEnd = (plan: PlaybackPlan, position: number) => {
  const chapter = plan.chapters.find((c) => c.start <= position && position < c.end);
  if (chapter !== undefined) return chapter.end;
  const track = plan.tracks.find((t) => t.offset <= position && position < t.offset + t.duration);
  return track === undefined ? lengthOf(plan) : track.offset + track.duration;
};

/** What is loaded: enough to load it again where it was. */
interface Loaded {
  ref: MediaRef;
  plan: PlaybackPlan;
}

/** Repeat's steps, in the order its one control goes. */
const REPEATS: readonly RepeatMode[] = ['off', 'queue', 'one'];

/** How long an entry may take to be heard out of the server's reach before it counts as not loaded. */
const HEARD_WITHIN_MS = 5_000;

/** How long after a mix, a digest or a radio began with no coming turns the session is read again for them. */
const TURNS_WITHIN_MS = 5_000;

/** The longest wait between two tries at a server that takes nothing; each is twice the last. */
export const MOST_WAIT_MS = 60_000;

/**
 * How long, and how often, the server must fail on one command, answering everything else, before the
 * command is set aside for what waits behind it.
 */
export const FAILING_FOR_MS = 10 * MINUTE_MS;
const FAILING_TRIES = 5;

/** How long the server has to plan an item, which may ask an upstream. */
const PLAN_WITHIN_MS = 30_000;

/** How far, in seconds, a play may start from where this player left it and still be the same place. */
const SAME_PLACE_S = 2;

/** More listening than this is told by a `position`: a play just opened counts none before it. */
const UNTOLD_MS = 2_000;

export function createPlayerStore(options: PlayerStoreOptions = {}): PlayerStore {
  const api = options.api ?? createApiClient();
  const clock = options.clock ?? browserClock;
  const controls = options.controls ?? browserMediaControls();
  const makePlayer = options.createPlayer ?? createPlayer;
  const onPageHide = options.onPageHide ?? browserPageHide;
  const onOnline = options.onOnline ?? browserOnline;
  const openLog = options.log ?? ((who: string) => createCommandLog(who));
  const people = options.people ?? browserPeople();
  const known = options.known ?? knownItem;

  /** Whose session this is, by the server's own word; null until it has answered with one. */
  let person: string | null = null;
  /** What `person` did that the server has yet to answer for. */
  let log = pageLog();

  let ref: MediaRef | null = null;
  let plan: PlaybackPlan | null = null;
  let engine: Player | null = null;
  let position = 0;
  let playing = false;
  let sleepStep = 0;
  let sleep: Sleep = { kind: 'off' };
  /** The play on the server that reports go to; null for an entry not planned yet. */
  let playId: string | null = null;
  /** The next report's number on this play. */
  let seq = 0;
  /** Milliseconds played since the last report the server took. */
  let listenedMs = 0;
  /** When playing last started or was last counted; null while paused. */
  let since: number | null = null;
  /** How much the engine had played by then, in milliseconds. */
  let heardBy = 0;
  /** Whether what is being asked for plays once it is there; a tap meanwhile says otherwise. */
  let wanted = false;
  /** The server's cut, and the stop the engine holds: the nearest of it, the list's and the sleep's. */
  let endAt: number | null = null;
  let stop: number | null = null;
  let reportTimer: unknown = null;
  let sleepTimer: unknown = null;
  /** The track the system's controls name: null for a spoken item, undefined before any. */
  let named: number | null | undefined;
  let restoring: Promise<void> | null = null;
  let restored = false;
  let refused: Refused | null = null;
  /** The songs stepped over in a row, and the way the run goes, until a song is heard. */
  let steppedOver = 0;
  let heading: 'next' | 'back' = 'next';

  /** This device's session, with every change made here since the server answered it. */
  let session: SessionView | null = null;
  /** Counts those changes, so an answer to a question asked before one is not taken. */
  let changes = 0;
  /** What the plan plays, entry by entry, and the one heard. */
  let parts: Part[] = [];
  let part = 0;
  /** Whether that is the session's current item, so its list says what the plan runs on into. */
  let aligned = false;
  /** What plays next, loaded ahead of the end; and the entry whose audio would not load so. */
  let ready: { itemId: string; plan: PlaybackPlan; parts: Part[]; engine: Player } | null = null;
  let notLoaded: string | null = null;
  /** What played before, newest last, for a Back out of the server's reach. */
  let behind: UpcomingEntry[] = [];
  /** The entries the plan ran on into that no report has told of yet. */
  let unsaid: { entry: UpcomingEntry; at: number; sought?: boolean }[] = [];
  /** The engine that began from an entry's own tracks and has not been heard yet. */
  let fresh: Player | null = null;
  /** The engine whose item the server would not plan: it plays on without a play. */
  let unplanned: Player | null = null;
  /** It played to its end, and what follows could not be played. */
  let atEnd = false;
  /** Paused since the last report taken while playing. */
  let rested = false;
  /** The last report on this play was lost, so the server does not know where it is. */
  let untold = false;
  /** Where the server last heard this play is, in seconds. */
  let toldAt = 0;
  /** The server could not be reached when last asked. */
  let offline = false;
  let retryTimer: unknown = null;
  /** The tries that failed in a row, and whether the server answered but took no command. */
  let tries = 0;
  let turnedAway = false;
  /** How many commands to send one at a time, to find the one at fault. */
  let singly = 0;
  /** The command first in line while the server fails on it, since when, and how often it has. */
  let fault: { id: string; since: number; times: number } | null = null;
  /** What this device's session plays is still to be loaded, once the server is reached. */
  let restoreDue = false;
  /** Where the last report found it, to tell audio that has run dry. */
  let lastAt: number | null = null;
  /** The entry a mix or a digest was on when its coming turns were asked for again. */
  let turnsAsked: string | null = null;
  /** The entries' order before this player shuffled them. */
  let unshuffled: string[] = [];

  const rate = () => plan?.speed?.rate ?? 1;

  const listeners = new Set<() => void>();
  const sleepLabel = () =>
    sleep.kind === 'off'
      ? 'Off'
      : sleep.kind === 'chapter'
        ? 'End of chapter'
        : `${Math.max(1, Math.ceil((sleep.endsAt - clock.now()) / MINUTE_MS))} min`;
  const snapshot = (): PlayerState => ({
    ref,
    plan,
    position,
    duration: lengthOf(plan),
    playing,
    speed: rate(),
    sleep: sleepLabel(),
    restored,
    refused,
    session,
  });
  let state = snapshot();
  const emit = () => {
    state = snapshot();
    listeners.forEach((listener) => listener());
  };

  /** One question to the server at a time, in the order asked; a failed one leaves the next. */
  let chain: Promise<void> = Promise.resolve();
  const run = (op: () => Promise<void>): Promise<void> => {
    const next = chain.then(op).catch(() => undefined);
    chain = next;
    return next;
  };

  /** What moves within the audio, one after another, waiting for no request. */
  let moves: Promise<void> = Promise.resolve();
  const onAudio = (move: () => Promise<void>): Promise<void> =>
    (moves = moves.then(move).catch(() => undefined));

  /** What the engine has played, in milliseconds. */
  const played = () => (engine?.listened ?? 0) * 1000;

  /** Counts the listening since it last did: the time passed, as far as the audio went on in it. */
  const count = () => {
    if (since === null) return;
    const now = clock.now();
    const heard = played();
    // Decision (M1.shell): a clock that went back counts nothing, never negative listening.
    listenedMs += Math.max(0, Math.min(now - since, heard - heardBy));
    since = now;
    heardBy = heard;
  };

  const stopReports = () => {
    if (reportTimer !== null) clock.clearTimeout(reportTimer);
    reportTimer = null;
  };
  const armReports = () => {
    stopReports();
    reportTimer = clock.setTimeout(() => {
      reportTimer = null;
      if (playing) armReports();
      const at = engine?.position ?? null;
      const dry = offline && playing && at === lastAt;
      lastAt = at;
      if (dry) {
        ranDry();
        return;
      }
      void report();
      // Autoplay's picks are worked out after the change that called for them.
      if (!aligned || session?.upcoming.length === 0) void run(look);
    }, REPORT_EVERY_MS);
  };

  const setPlaying = (now: boolean) => {
    count();
    since = now ? clock.now() : null;
    heardBy = played();
    playing = now;
    if (now) armReports();
    else stopReports();
    controls.playing(now);
  };

  /** Whether the song heard plays over and over. */
  const loops = () =>
    aligned && session?.repeat === 'one' && session.active === 'music' && parts.length > 0;

  /**
   * How far the plan plays what the session plays next: where it must stop, null for its own end,
   * and whether what follows then is no longer the plan's. Null while the two are not in step.
   */
  const ahead = (): { cut: number | null; last: boolean } | null => {
    if (!aligned || session === null) return null;
    let to = part;
    if (!loops()) {
      const { upcoming } = session;
      let n = 0;
      while (n < upcoming.length && parts[to + 1]?.plays(upcoming[n]!) === true) {
        to += 1;
        n += 1;
      }
      // The list goes on past what is listed.
      if (n === upcoming.length && n >= UPCOMING_QUEUED) return { cut: null, last: false };
    }
    const { end } = parts[to]!;
    return { cut: end < lengthOf(plan) - AT_STOP_S ? end : null, last: to === part };
  };

  /** Hands the engine the nearest of the server's cut, the list's and the sleep's, when it changed. */
  const applyStop = () => {
    const sleepAt = sleep.kind === 'chapter' ? sleep.at : null;
    const stops = [endAt, sleepAt, ahead()?.cut ?? null].filter((at) => at !== null);
    const next = stops.length === 0 ? null : Math.min(...stops);
    if (next === stop) return;
    stop = next;
    engine?.stopAt(next);
  };

  const dropReady = () => {
    ready?.engine.drop();
    ready = null;
  };

  /** Loads what plays next once what is heard nears its end. */
  const prepare = () => {
    const next = session?.upcoming[0];
    const now = ahead();
    if (engine === null || !playing || now === null || !now.last || loops() || !isReady(next)) {
      return;
    }
    if (ready !== null || notLoaded === next.itemId) return;
    const end = now.cut ?? lengthOf(plan);
    const lead = Math.min(PRELOAD_LEAD_S, (end - parts[part]!.start) / 2);
    if (end - position > lead) return;
    const planned = planOf(session!.upcoming);
    ready = { itemId: next.itemId, ...planned, engine: build(planned.plan, next.ref) };
    ready.engine.preload();
  };

  /** What plays next changed: the engine's stop and what is loaded ahead follow it. */
  const follow = () => {
    if (ready !== null && ready.itemId !== session?.upcoming[0]?.itemId) dropReady();
    applyStop();
    prepare();
    emit();
  };

  /** Finds what is heard in the session, by its current item. */
  const align = () => {
    aligned = false;
    const now = session === null ? null : currentOf(session);
    if (plan === null || ref === null || now === null) return;
    // An entry playing from its own tracks brought its parts with it.
    if (plan.progressTarget.playId !== '') parts = partsOf(plan, ref, now);
    const at = partAt(parts, position);
    if (parts[at]?.plays(now) !== true) return;
    part = at;
    aligned = true;
  };

  /** The session as changed here. */
  const hold = (to: SessionView) => {
    session = to;
    changes += 1;
  };

  /** The session as the server answered it: what plays goes on, whatever it says. */
  const take = (view: SessionView) => {
    session = view;
    align();
    follow();
    askTurns();
  };

  /**
   * Right after Play the server may still be working out what a mix, a digest or a radio plays next: with
   * nothing coming, the session is read once more a little later. One with nothing left stays as it is.
   */
  const askTurns = () => {
    if (session === null || session.upcoming.length > 0) return;
    const on = currentOf(session);
    const { going } = session.queues[session.active];
    if (on === null || going === null || going.kind === 'show' || on.itemId === turnsAsked) return;
    turnsAsked = on.itemId;
    clock.setTimeout(() => {
      if (session !== null && currentOf(session)?.itemId === on.itemId) void run(look);
    }, TURNS_WITHIN_MS);
  };

  /** Names what is heard at `at` to the system, again only when a song changes, and where it is. */
  const tellControls = (at: number) => {
    if (plan === null) return;
    const heard = heardAt(plan, at);
    if (heard.track !== named) {
      named = heard.track;
      controls.show(
        plan.meta,
        transport,
        heard.track === null ? undefined : plan.tracks[heard.track],
      );
    }
    controls.position(at - heard.offset, heard.duration, rate());
  };

  /**
   * The server cannot be reached, or takes nothing: it is asked again after a wait that grows with each
   * try, and as the network comes back.
   */
  const lost = () => {
    offline = true;
    if (unsaid.length > 0) sayCrossed();
    if (retryTimer !== null || (engine === null && log.empty() && !restoreDue)) return;
    retryTimer = clock.setTimeout(
      () => {
        retryTimer = null;
        void sync();
      },
      Math.min(REPORT_EVERY_MS * 2 ** tries, MOST_WAIT_MS),
    );
    tries += 1;
  };

  const stopWaiting = () => {
    if (retryTimer !== null) clock.clearTimeout(retryTimer);
    retryTimer = null;
    tries = 0;
  };

  /** The server answered. */
  const found = () => {
    if (!turnedAway) stopWaiting();
    if (!offline) return;
    offline = false;
    notLoaded = null;
    if (refused?.unreachable === true) {
      refused = null;
      emit();
    }
  };

  /** Everything held here goes: what was heard and not told waits in its person's own log. */
  const leave = () => {
    const last = engine;
    if (last !== null) {
      count();
      if (unsaid.length > 0) sayCrossed();
      sayPosition(last.position, true);
    }
    engine = null;
    stopReports();
    last?.pause();
    unload();
    person = null;
    log = pageLog();
    return last;
  };

  /** Loads what plays for whoever is signed in now, another person than before. */
  const startOver = () => {
    leave()?.drop();
    void run(restoreOnce);
  };

  /**
   * The server says whose session this is. Decision (M1.queue): a person's id comes with their session,
   * so a page that has not reached the server yet holds no one's session, and has nothing to log.
   */
  const meet = (who: string) => {
    if (who === person) return;
    if (person !== null) startOver();
    const early = log.first(Infinity);
    person = who;
    log = openLog(who);
    if (early.length > 0) log.add(...early);
    people.tell(who);
  };

  /** Reads the session, and whose it is; `status` is null when the server had no answer. */
  const read = async (): Promise<{ status: number | null; view: SessionView | null }> => {
    const answered = await api
      .GET('/api/sessions/this', { signal: AbortSignal.timeout(ANSWER_WITHIN_MS) })
      .catch(() => null);
    if (!answers(answered)) {
      lost();
      return { status: null, view: null };
    }
    found();
    const view = SessionView.safeParse(answered.data);
    if (view.success) meet(view.data.person);
    return { status: answered.response.status, view: view.success ? view.data : null };
  };

  /** Whether the person signed in is still the one whose session this is, asked now. */
  const stillTheirs = async () => {
    const was = person;
    const { view } = await read();
    return view !== null && (was === null || view.person === was);
  };

  /** Sends `commands` as this person's, noting how the server is; a lost sign-in stops all. */
  const send = async (commands: Command[]) => {
    const sent = await sendCommands(api, person, commands);
    turnedAway = ['failing', 'conflict', 'busy'].includes(sent.verdict);
    if (sent.verdict === 'taken' || sent.verdict === 'refused') found();
    else if (sent.verdict === 'signedOut') await signOut();
    else if (sent.verdict === 'conflict') await read();
    return sent;
  };

  /** Whether the server answers what is asked of it other than these commands. */
  const answersOthers = async () => {
    const answered = await api
      .GET('/api/sessions', { signal: AbortSignal.timeout(ANSWER_WITHIN_MS) })
      .catch(() => null);
    return answered?.response.ok === true;
  };

  /** Gives up `command`, which the server will not take, for what waits behind it. */
  const setAside = ({ id, type }: Command) => {
    console.warn('the server would not take what was played', type);
    log.drop([id]);
    singly = 0;
    fault = null;
    turnedAway = false;
  };

  /** The entries an answer names go by the ids it gives them, here and in what is still to be sent. */
  const nameEntries = (sent: Command[], { results }: CommandsAnswer) => {
    const ids = new Map<string, string>();
    for (const command of sent) {
      if (command.type !== 'add') continue;
      const entries = results.find(({ id }) => id === command.id)?.entries ?? [];
      if (entries.length !== command.refs.length) continue;
      command.refs.forEach(({ itemId }, n) => {
        const given = entries[n]!.itemId;
        if (itemId !== undefined && itemId !== given) ids.set(itemId, given);
      });
    }
    if (ids.size === 0) return;
    log.rename(ids);
    if (session !== null) session = renamed(session, ids);
    if (ready !== null) ready.itemId = ids.get(ready.itemId) ?? ready.itemId;
    emit();
  };

  /**
   * Moves what is paused to where the person has been in it since, on another device, when that is
   * newer than where this one said it was; what plays is never moved.
   */
  const goWhereElse = (sent: Command[], { session: view, results }: CommandsAnswer) => {
    const there = view.queues[view.active];
    const said = sent.findLast((c) => c.type === 'position' && c.itemId === there.current?.itemId);
    const beaten = results.some(({ id, reason }) => id === said?.id && reason === 'superseded');
    if (!beaten || playing || !aligned || plan === null || there.position === null) return;
    const from = plan.meta.variant === 'music' ? parts[part]!.start : 0;
    const to = from + there.position.ms / 1000;
    if (Math.abs(to - toldAt) <= SAME_PLACE_S) return;
    void onAudio(async () => {
      if (engine === null || playing) return;
      await engine.seek(to);
      ({ position } = engine);
      emit();
    });
  };

  /**
   * Whether the server's failing on `batch` is one command's doing, which is then sent alone, or given
   * up once it alone has failed for long enough. False when it is to be tried again later as it is.
   */
  const findFault = async (batch: Command[]) => {
    const [first] = batch as [Command];
    if (fault?.id !== first.id) fault = { id: first.id, since: clock.now(), times: 0 };
    fault.times += 1;
    const alone = batch.length === 1;
    const long = fault.times >= FAILING_TRIES && clock.now() - fault.since >= FAILING_FOR_MS;
    if (alone ? !long : fault.times < 2) return false;
    if (!(await answersOthers())) {
      // The server is unwell, and no command is to blame.
      fault = null;
      return false;
    }
    if (alone) setAside(first);
    else singly = batch.length;
    return true;
  };

  /**
   * Sends what the log holds, in order, and takes the session answered once nothing is left. Nothing
   * leaves the log until the server has settled it: a batch it refuses is sent one command at a time,
   * so that only the one at fault is set aside.
   */
  const flush = async (): Promise<'sent' | 'offline' | 'signedOut'> => {
    await telling;
    if (person === null) {
      const { status, view } = await read();
      if (status === 401) {
        await signOut();
        return 'signedOut';
      }
      if (view === null) return status === null ? 'offline' : 'sent';
    }
    const whose = person;
    for (;;) {
      const batch = log.first(singly > 0 ? 1 : COMMANDS_MAX);
      if (batch.length === 0) return 'sent';
      const before = changes;
      const { verdict, answer } = await send(batch);
      if (verdict === 'signedOut') return 'signedOut';
      // Another person signed in meanwhile: what was sent stays in the log of whose it is.
      if (person !== whose) return 'offline';
      if (answer !== null) {
        log.drop(batch.map(({ id }) => id));
        nameEntries(batch, answer);
        singly = Math.max(0, singly - 1);
        fault = null;
        if (changes === before && log.empty()) {
          take(answer.session);
          goWhereElse(batch, answer);
        }
      } else if (verdict === 'refused') {
        if (batch.length === 1) setAside(batch[0]!);
        else singly = batch.length;
      } else if (verdict !== 'failing' || !(await findFault(batch))) {
        lost();
        return 'offline';
      }
    }
  };

  /**
   * Asks the server for a step it alone can make, once it has everything before it. `status` is null
   * when it could not be asked; `applied`, whether the session took it.
   */
  const ask = async (
    told: Told,
  ): Promise<{ status: number | null; session: SessionView | null; applied: boolean }> => {
    const without = (status: number | null) => ({ status, session: null, applied: false });
    const flushed = await flush();
    if (flushed !== 'sent') return without(flushed === 'offline' ? null : 401);
    const { verdict, answer } = await send([made(told)]);
    if (answer !== null) {
      const applied = answer.results[0]?.outcome !== 'dropped';
      return { status: 200, session: answer.session, applied };
    }
    if (verdict === 'signedOut') return without(401);
    if (verdict === 'refused') return without(400);
    lost();
    return without(null);
  };

  /** Reads the session again, unless it changes here meanwhile. */
  const look = async () => {
    if (person !== null && !log.empty()) return;
    const before = changes;
    const { status, view } = await read();
    if (status === 401) await signOut();
    else if (view !== null && changes === before && log.empty()) take(view);
  };

  /** Whether the server can be reached, asked now. */
  const probe = async () => {
    if ((await flush()) === 'sent') await look();
    return !offline;
  };

  /**
   * Tells the server what it has not heard, in order, then gives what plays a play of its own where
   * it has none, and reads the session again; once a wait for the server is over, if one is on.
   */
  const sync = () =>
    run(async () => {
      if (retryTimer !== null) return;
      count();
      if (engine !== null && playId === null && listenedMs > UNTOLD_MS) {
        sayPosition(engine.position, !playing);
      }
      if ((await flush()) !== 'sent') return;
      if (restoreDue) await restoreOnce();
      await adopt();
      if (untold && playId !== null) await report();
      await look();
    });

  /** Says where it was in the current entry, with the listening not told yet. */
  const sayPosition = (at: number, paused: boolean) => {
    const now = session === null ? null : currentOf(session);
    if (!aligned || now === null || plan === null) return;
    // An album's song is told from its own start; a chapter from its book's.
    const from = plan.meta.variant === 'music' ? parts[part]!.start : 0;
    log.add(
      made({
        type: 'position',
        itemId: now.itemId,
        ms: Math.max(0, Math.round((at - from) * 1000)),
        listened: listenedMs / 1000,
        paused,
      }),
    );
    listenedMs = 0;
  };

  /** Says which entries the plan ran on into; its play, which a report would have moved, is let go. */
  const sayCrossed = () => {
    log.add(...unsaid.map(({ entry, at }) => made({ type: 'started', ...itemOf(entry) }, at)));
    unsaid = [];
    playId = null;
    unplanned = null;
  };

  /** Marks a report as of a seek that went on to a chapter the server does not know of yet. */
  const ofSeek = () => (unsaid.some(({ sought }) => sought) ? { sought: true } : {});

  /** What is heard now, as an entry that could play again from its own tracks. */
  const entryNow = (): UpcomingEntry | null => entryOn((now) => now, part);

  /** The chapter `n` of the book that plays, as an entry of its own; null when its plan names none. */
  const chapterOn = (n: number): UpcomingEntry | null => {
    const chapter = plan?.chapters[n];
    if (chapter === undefined) return null;
    const { title, start, end } = chapter;
    const its = { itemId: newId(), chapter: n, title, duration: end - start };
    return entryOn((now) => (now.chapter === undefined ? null : { ...now, ...its }), n);
  };

  /** What `of` makes of the current entry, as one that plays the plan's part `n`. */
  const entryOn = (
    of: (now: QueueViewItem) => QueueViewItem | null,
    n: number,
  ): UpcomingEntry | null => {
    const current: QueueViewItem | null = session === null ? null : currentOf(session);
    const now = current === null ? null : of(current);
    if (!aligned || now === null || session === null || plan === null) return null;
    const { start, end } = parts[n]!;
    const own = plan.tracks.filter((t) => t.offset < end && t.offset + t.duration > start);
    const music = plan.meta.variant === 'music';
    // A transcode lives in its play, and ends with it.
    const lasting = own.length > 0 && own.every(({ url }) => !url.includes('/hls/'));
    return {
      ...now,
      queue: session.active,
      art: plan.meta.art,
      autoplay: false,
      startAt: music ? 0 : start,
      ...(plan.speed === undefined ? {} : { speed: plan.speed }),
      ...(music || end >= lengthOf(plan) ? {} : { endAt: end }),
      tracks: !lasting ? null : music ? own.map((t) => ({ ...t, offset: 0 })) : own,
    };
  };

  const remember = () => {
    const now = entryNow();
    if (now !== null) behind = [...behind, now].slice(-UPCOMING_QUEUED);
  };

  /** Goes back in the session to the entry played before, under an id of this player's own. */
  const backTo = (before: UpcomingEntry): UpcomingEntry => {
    const entry = { ...once(before), itemId: newId() };
    const left = entryNow()!;
    behind = behind.slice(0, -1);
    // The server's Back gives the entry an id of its own; `started` names it.
    log.add(made({ type: 'back' }), made({ type: 'started', ...itemOf(entry) }));
    hold(movedBack(session!, entry, left));
    return entry;
  };

  /**
   * A seek in a mix, or after Clear, went on to the plan's part `to`, a chapter that is not what plays next: it
   * plays, as its book's turn still, and what comes next after it. The engine's stop moves to its end, so this comes
   * before the engine goes there. False for anything else.
   */
  const seekOn = (to: number): boolean => {
    if (!aligned || session === null || engine === null || to <= part) return false;
    const { upcoming, queues, active } = session;
    if (queues[active].going?.list === undefined && !queues[active].cleared) return false;
    const runsOn = parts
      .slice(part + 1, to + 1)
      .every((p, n) => upcoming[n] !== undefined && p.plays(upcoming[n]));
    const entry = runsOn ? null : chapterOn(to);
    if (entry === null) return false;
    const alone = offline || playId === null;
    if (alone) {
      count();
      sayPosition(engine.position, !playing);
    }
    remember();
    hold(soughtOn(session, entry, Date.now()));
    part = to;
    unsaid.push({ entry, at: Date.now(), sought: true });
    if (alone) sayCrossed();
    endAt = null;
    if (sleep.kind === 'chapter') setSleep({ kind: 'chapter', at: parts[to]!.end }, sleepStep);
    follow();
    return true;
  };

  /**
   * A seek went back, with no play to report it to, to the plan's part `to`, a chapter this player has not
   * played on from: those gone back over play after it again, up to the one left. After Clear none does,
   * wherever it played on from. False for anything else.
   */
  const seekBack = (to: number): boolean => {
    const over = parts.slice(to, part);
    const isPlayed = over.every((p, n) => {
      const before = behind.at(n - over.length);
      return before !== undefined && p.plays(before);
    });
    const left = entryNow();
    const isCleared = session!.queues[session!.active].cleared === true;
    if ((isPlayed && !isCleared) || left === null) return false;
    const back = over.flatMap((_, n) => chapterOn(to + n) ?? []);
    if (back.length < over.length) return false;
    count();
    log.add(
      made({
        type: 'position',
        itemId: left.itemId,
        ms: Math.round(position * 1000),
        listened: listenedMs / 1000,
        paused: !playing,
        backTo: back[0]!.itemId,
      }),
    );
    listenedMs = 0;
    let from = left;
    for (const entry of back.reverse()) {
      hold(movedBack(session!, entry, from));
      from = entry;
    }
    if (isCleared) {
      const gone = [left, ...back].map(({ itemId }) => itemId);
      hold(removed(session!, gone));
    }
    part = to;
    return true;
  };

  /** The plan ran on, or a seek went, into another of its parts: the session goes there with it. */
  const cross = () => {
    if (!aligned || session === null || engine === null) return;
    // At its stop it is where the next part would start, and goes no further.
    if (stop !== null && position >= stop - AT_STOP_S) return;
    const to = partAt(parts, position);
    if (to === part) return;
    const alone = offline || playId === null;
    if (to < part && alone && seekBack(to)) playId = null;
    else if (to < part && alone) {
      count();
      sayPosition(position, !playing);
      while (aligned && to < part) {
        const before = behind.at(-1);
        if (before === undefined || !parts[part - 1]!.plays(before)) aligned = false;
        else {
          backTo(before);
          part -= 1;
        }
      }
      playId = null;
    } else if (to < part) aligned = false;
    while (aligned && to > part) {
      const next: UpcomingEntry | undefined = session.upcoming[0];
      if (next === undefined || !parts[part + 1]!.plays(next)) {
        aligned = false;
        break;
      }
      if (alone) {
        count();
        sayPosition(parts[part]!.end, !playing);
      }
      remember();
      hold(movedTo(session, 0, Date.now()));
      part += 1;
      unsaid.push({ entry: next, at: Date.now() });
      if (alone) sayCrossed();
    }
    if (alone) void sync();
    else {
      void run(async () => {
        await report();
        await look();
      });
    }
    follow();
  };

  /** A request was refused for want of a sign-in: everything stops, and the app is told. */
  const signOut = async () => {
    void leave()?.destroy().catch(logClose);
    options.onSignedOut?.();
  };

  /** Reports where it is; `keepalive` keeps it going out while the page unloads. */
  const tell = async (keepalive = false) => {
    if (engine === null || plan === null) return;
    count();
    if (playId === null) {
      sayPosition(engine.position, !playing);
      void sync();
      return;
    }
    const to = playId;
    const crossed = unsaid.length;
    const sentMs = listenedMs;
    const body = {
      playId: to,
      seq: seq++,
      position: engine.position,
      listened: sentMs / 1000,
      paused: !playing,
      ...ofSeek(),
    };
    const answered = await api
      .POST('/api/progress', {
        body,
        keepalive,
        ...(keepalive ? {} : { signal: AbortSignal.timeout(ANSWER_WITHIN_MS) }),
      })
      .catch(() => null);
    if (playId !== to) return;
    untold = !answers(answered);
    if (!answers(answered)) {
      lost();
      return;
    }
    if (offline) {
      found();
      void sync();
    }
    if (answered.response.status === 401) {
      void run(signOut);
      return;
    }
    if (answered.response.status === 404) {
      void run(() => replan(to));
      return;
    }
    const answer = ProgressAnswer.safeParse(answered.data);
    if (!answer.success) return;
    if (answer.data.taken) {
      listenedMs = Math.max(0, listenedMs - sentMs);
      unsaid.splice(0, crossed);
      toldAt = body.position;
      if (!body.paused) rested = false;
    }
    seq = Math.max(seq, answer.data.lastSeq + 1);
    // An answer from before it went on to another part says where that one ends, not this.
    endAt = unsaid.length > 0 ? null : (answer.data.endAt ?? null);
    applyStop();
  };

  /**
   * Reports one at a time, so none counts what another on its way does; one waiting its turn says where
   * it is by then, and stands for any asked for meanwhile.
   */
  let telling: Promise<void> = Promise.resolve();
  let nextReport: Promise<void> | null = null;
  const report = (): Promise<void> => {
    if (nextReport !== null) return nextReport;
    nextReport = telling
      .then(() => {
        nextReport = null;
        return tell();
      })
      .catch(() => undefined);
    telling = nextReport;
    return nextReport;
  };

  const setSleep = (to: Sleep, step: number) => {
    sleep = to;
    sleepStep = step;
    if (sleepTimer !== null) clock.clearTimeout(sleepTimer);
    sleepTimer = null;
    if (to.kind === 'timer') tickSleep();
    applyStop();
  };

  /** Counts the timer down by the minute, so its label follows, and pauses when it runs out. */
  const tickSleep = () => {
    if (sleep.kind !== 'timer') return;
    const left = sleep.endsAt - clock.now();
    if (left <= 0) {
      setSleep({ kind: 'off' }, 0);
      void halt();
      return;
    }
    sleepTimer = clock.setTimeout(
      () => {
        sleepTimer = null;
        tickSleep();
        emit();
      },
      left % MINUTE_MS || MINUTE_MS,
    );
  };

  /** Pauses at once, then reports it. */
  const halt = async () => {
    wanted = false;
    if (!playing) {
      emit();
      return;
    }
    engine?.pause();
    setPlaying(false);
    emit();
    await report();
    rested = !playing;
  };

  /** Ends the play: its last report goes with the close, or as a position when that fails. */
  const closeCurrent = async () => {
    const last = engine;
    if (last === null) return;
    count();
    since = null;
    stopReports();
    dropReady();
    engine = null;
    last.pause();
    // A report on its way counts some of the same listening.
    await telling;
    const at = last.position;
    const final: ProgressReport = {
      seq: seq++,
      position: at,
      listened: listenedMs / 1000,
      paused: true,
      ...ofSeek(),
    };
    if (playId === null) sayPosition(at, true);
    // Decision (M1.shell): closing is best-effort. A failed close is logged and never keeps the
    // player from what comes next.
    await last.destroy(playId === null ? undefined : final).catch((error: unknown) => {
      logClose(error);
      lost();
      sayPosition(at, true);
    });
    playId = null;
    listenedMs = 0;
  };

  const endRun = () => {
    steppedOver = 0;
    heading = 'next';
  };

  /** A step of its own, begun by an end or by a person: a new run of songs stepped over. */
  const newRun = (direction: 'next' | 'back') => {
    refused = null;
    endRun();
    heading = direction;
  };

  const unload = () => {
    endRun();
    dropReady();
    ref = null;
    plan = null;
    playId = null;
    position = 0;
    endAt = null;
    stop = null;
    session = null;
    changes += 1;
    aligned = false;
    parts = [];
    behind = [];
    unsaid = [];
    atEnd = false;
    setPlaying(false);
    if (sleep.kind === 'chapter') setSleep({ kind: 'off' }, 0);
    controls.clear();
    emit();
  };

  const transport: Transport = {
    play: () => void store.resume(),
    pause: () => void store.pause(),
    seekTo: (to) => void store.seek(to),
    skip: (seconds) => void store.skip(seconds),
    step: (direction) => void store.step(direction),
  };

  /** An engine for `its` plan of `to`, which says what happens only while it is what plays. */
  const build = (its: PlaybackPlan, to: MediaRef): Player => {
    let mine: Player | null = null;
    const ours = () => mine !== null && engine === mine;
    mine = makePlayer(its, {
      api,
      onPosition: (at) => {
        if (!ours()) return;
        position = at;
        cross();
        tellControls(at);
        prepare();
        emit();
      },
      onEnded: () => {
        if (ours()) finished();
      },
      onStop: () => stoppedAt(mine),
      onPlaying: () => {
        if (!ours()) return;
        fresh = null;
        endRun();
      },
      onFailed: () => {
        const failed = mine;
        if (ours()) void run(() => audioFailed(failed, to));
        else if (ready !== null && ready.engine === mine) {
          notLoaded = ready.itemId;
          dropReady();
        }
      },
    });
    return mine;
  };

  /** Puts `its` plan of `to` in the player, in `loaded` when it was loaded ahead. */
  const begin = async (
    to: MediaRef,
    its: { plan: PlaybackPlan; parts: Part[] },
    autoplay: boolean,
    loaded?: Player,
  ) => {
    ref = to;
    ({ plan, parts } = its);
    position = plan.startAt;
    part = partAt(parts, position);
    playId = plan.progressTarget.playId === '' ? null : plan.progressTarget.playId;
    seq = 0;
    endAt = null;
    stop = null;
    atEnd = false;
    rested = false;
    toldAt = position;
    untold = false;
    lastAt = null;
    unsaid = [];
    // The end of a chapter belongs to the item it was set on.
    if (sleep.kind === 'chapter') setSleep({ kind: 'off' }, 0);
    const mine = loaded ?? build(plan, to);
    engine = mine;
    fresh = playId === null ? mine : null;
    mine.setRate(rate());
    named = undefined;
    tellControls(position);
    setPlaying(autoplay);
    follow();
    // A browser takes long to give up on audio it cannot reach.
    clock.setTimeout(() => {
      if (offline && playing && fresh === mine && engine === mine) ranDry();
    }, HEARD_WITHIN_MS);
    // Audio that cannot play says so through `onFailed`.
    if (autoplay && engine === mine) await mine.play().catch(() => undefined);
  };

  /** Asks the server to plan `to`; null when it could not be reached. */
  const askPlan = (to: MediaRef) =>
    api
      .POST('/api/play', { body: { ref: to }, signal: AbortSignal.timeout(PLAN_WITHIN_MS) })
      .catch(() => null);

  /**
   * Plans `to` and loads its plan, playing it when `autoplay`, unless a pause or a play meanwhile says
   * otherwise: false when it could not be planned, leaving the player as it was. A refusal for want
   * of a sign-in stops everything.
   */
  const start = async (to: MediaRef, autoplay: boolean): Promise<boolean> => {
    wanted = autoplay;
    const flushed = await flush();
    if (flushed !== 'sent') return flushed === 'signedOut';
    const answered = await askPlan(to);
    if (!answers(answered)) {
      lost();
      return false;
    }
    found();
    if (answered.response.status === 401) {
      await signOut();
      return true;
    }
    const parsed = PlaybackPlan.safeParse(answered.data);
    if (!parsed.success) {
      if (to.source === 'ytmusic') {
        refused = { ref: to, error: whyOf(answered.error) };
        emit();
      }
      return false;
    }
    aligned = false;
    await begin(to, { plan: parsed.data, parts: partsOf(parsed.data, to, null) }, wanted);
    void sync();
    return true;
  };

  /** The server's word for a refusal, when it gives one. */
  const whyOf = (error: unknown) => {
    const said = ErrorResponse.safeParse(error);
    return said.success ? said.data.error : null;
  };

  /** Goes on in `its` plan, which plays what `mine` does, without a break. */
  const goOnIn = async (mine: Player, its: PlaybackPlan) => {
    ({ playId } = its.progressTarget);
    seq = 0;
    toldAt = its.startAt;
    // It plays on at the speed heard, one chosen since the plan was asked for included.
    const speed = plan?.speed ?? its.speed;
    plan = mine.adopt(its)
      ? { ...its, ...(speed === undefined ? {} : { speed }) }
      : { ...plan!, chapters: its.chapters, progressTarget: its.progressTarget };
    position = mine.position;
    align();
    named = undefined;
    tellControls(position);
    follow();
    await report();
  };

  /** Gives what plays a play on the server where it has none, and goes on in its plan. */
  const adopt = async () => {
    const mine = engine;
    const to = ref;
    if (mine === null || to === null || playId !== null || unplanned === mine) return;
    const answered = await askPlan(to);
    if (!answers(answered)) {
      lost();
      return;
    }
    if (answered.response.status === 401) {
      await signOut();
      return;
    }
    if (engine !== mine || plan === null) return;
    const parsed = PlaybackPlan.safeParse(answered.data);
    if (parsed.success) {
      await goOnIn(mine, parsed.data);
      return;
    }
    unplanned = mine;
    if (to.source === 'ytmusic' && fresh === mine) await skipSong(to, whyOf(answered.error));
  };

  /** Plans `to` and loads it, or holds nothing when it cannot be planned. */
  const load = async (to: MediaRef, autoplay: boolean) => {
    if (!(await start(to, autoplay))) unload();
  };

  /** What is loaded, to load again where it is. */
  const loadedNow = (): Loaded | null =>
    ref === null || plan === null
      ? null
      : { ref, plan: { ...plan, startAt: engine?.position ?? position } };

  /** Loads `had` afresh, where it was, asking the server for nothing until it plays. */
  const loadAgain = (had: Loaded, autoplay: boolean) => {
    const again = build(had.plan, had.ref);
    const wasFresh = fresh !== null;
    ({ ref, plan } = had);
    position = plan.startAt;
    stop = null;
    engine = again;
    fresh = wasFresh ? again : null;
    again.setRate(rate());
    setPlaying(autoplay);
    follow();
    if (autoplay && engine === again) void again.play().catch(() => undefined);
  };

  /** Whether Clear left nothing to play after this. */
  const endsHere = () =>
    session !== null &&
    session.queues[session.active].cleared === true &&
    session.upcoming.length === 0;

  /** Says the server cannot be reached and there is nothing more to play without it. */
  const sayUnreachable = () => {
    if (ref !== null) refused = { ref, error: null, unreachable: true };
    emit();
  };

  /** The audio ran out with the server out of reach: it pauses there, to load again when it plays. */
  const ranDry = () => {
    const had = loadedNow();
    count();
    engine?.drop();
    dropReady();
    if (had !== null) loadAgain(had, false);
    sayUnreachable();
  };

  /** Whether what plays next can start at once, from its own tracks. */
  const canMove = (at = 0) => engine !== null && aligned && isReady(session?.upcoming[at]);

  /**
   * Moves on by itself to the entry `upcoming[at]`, which starts at once. Where it was in the one it
   * leaves goes to the server before the word that it left.
   */
  const moveTo = (at: number, autoplay: boolean) => {
    const line = session!.upcoming.slice(at);
    const entry = line[0] as Ready;
    const loaded = ready?.itemId === entry.itemId ? ready : null;
    if (loaded === null) dropReady();
    ready = null;
    if (unsaid.length > 0) sayCrossed();
    remember();
    count();
    sayPosition(engine!.position, true);
    engine!.drop();
    log.add(made({ type: 'started', ...itemOf(entry) }));
    hold(movedTo(session!, at, Date.now()));
    listenedMs = 0;
    since = null;
    void begin(entry.ref, loaded ?? planOf(line), autoplay, loaded?.engine);
    void sync();
  };

  /** Whether a Back can be made from what this player remembers. */
  const canGoBack = () => engine !== null && aligned && isReady(behind.at(-1));

  /** Goes back to what played before, out of the server's reach. */
  const moveBack = (autoplay: boolean) => {
    dropReady();
    if (unsaid.length > 0) sayCrossed();
    count();
    sayPosition(engine!.position, true);
    engine!.drop();
    const entry = backTo(behind.at(-1)!);
    listenedMs = 0;
    since = null;
    void begin(entry.ref, planOf([entry, ...session!.upcoming]), autoplay);
    void sync();
  };

  /** What plays is at its end, or where something else plays next. */
  const finished = () => {
    if (engine === null) return;
    ({ position } = engine);
    if (loops()) {
      const mine = engine;
      void mine
        .seek(parts[part]!.start)
        .then(() => (engine === mine && playing ? mine.play() : undefined))
        .catch(() => undefined);
      return;
    }
    newRun('next');
    if (canMove()) moveTo(0, playing);
    else {
      atEnd = true;
      void run(() => advance('next'));
    }
  };

  /** The engine stopped at its stop: the sleep's pauses, any other steps on. */
  const stoppedAt = (stopped: Player | null) => {
    if (stopped === null || engine !== stopped) return;
    const at = stopped.position;
    position = at;
    if (sleep.kind === 'chapter' && at >= sleep.at - AT_STOP_S) {
      setSleep({ kind: 'off' }, 0);
      void halt();
      return;
    }
    if (stop !== null && at >= stop - AT_STOP_S) finished();
  };

  /** Says `song` was stepped over, with so many in a row, and whether that many stop the player. */
  const stepOver = (song: MediaRef, error: string | null) => {
    steppedOver += 1;
    const stops = steppedOver >= MOST_SKIPPED;
    refused = {
      ref: song,
      error,
      skipped: { title: session?.queues.music.current?.title ?? null },
      ...(stops ? { stoppedAfter: steppedOver } : {}),
    };
    return stops;
  };

  /**
   * Closes what plays, steps the session the way the run goes, and plays what it plays now, playing
   * on if it played. A song that cannot be planned is stepped over the same way, until
   * `MOST_SKIPPED` in a row stop it; a book or an episode that cannot leaves nothing loaded. Out of
   * the server's reach, it stays where it was, paused.
   */
  const walkOn = async () => {
    const had = loadedNow();
    const ended = atEnd;
    const left = entryNow();
    await closeCurrent();
    const stay = () => {
      if (had === null) return unload();
      const playOn = playing;
      loadAgain({ ...had, plan: { ...had.plan, progressTarget: { playId: '' } } }, false);
      atEnd = ended;
      if (heading === 'back' && canGoBack()) moveBack(playOn);
      else if (ended && endsHere()) emit();
      else sayUnreachable();
    };
    for (;;) {
      const { status, session: answered } = await ask({ type: heading });
      if (status === 401) return;
      if (status === null) return stay();
      const now = answered === null ? null : currentOf(answered);
      if (answered === null || now === null) {
        // The music queue ran out and autoplay had nothing: say so, unless a skip already says why.
        const isCleared = answered?.queues.music.cleared === true;
        const ranOut = answered?.active === 'music' && heading === 'next' && !isCleared;
        if (ranOut && refused === null && had !== null && had.ref.source !== 'abs') {
          refused = { ref: had.ref, error: null, ranOut: true };
        }
        break;
      }
      hold(answered);
      if (await start(now.ref, playing)) {
        if (heading === 'back') behind = behind.slice(0, -1);
        else if (left !== null) behind = [...behind, left].slice(-UPCOMING_QUEUED);
        return;
      }
      if (offline) return stay();
      if (answered.active !== 'music') break;
      const said = store.getState().refused;
      if (stepOver(now.ref, said?.ref === now.ref ? said.error : null)) break;
    }
    unload();
  };

  /** Steps through the server, or says it is out of reach. */
  const advance = async (direction: 'next' | 'back') => {
    if (engine === null) return;
    newRun(direction);
    if (offline && !(await probe())) {
      if (atEnd) setPlaying(false);
      // After Clear it was to stop here.
      if (atEnd && endsHere()) emit();
      else sayUnreachable();
      return;
    }
    await walkOn();
  };

  /** Steps over the song that plays, which cannot, and goes on the way the run goes. */
  const skipSong = async (song: MediaRef, error: string | null) => {
    if (stepOver(song, error)) {
      await closeCurrent();
      unload();
    } else if (heading === 'next' && canMove()) moveTo(0, playing);
    else await walkOn();
  };

  /** The audio `failed` plays failed for good. */
  const audioFailed = async (failed: Player | null, to: MediaRef) => {
    if (failed === null || engine !== failed || plan === null) return;
    const reachable = await probe();
    if (engine !== failed) return;
    if (!reachable) {
      ranDry();
      return;
    }
    const own = fresh === failed;
    // Decision (M3.ytmusic): only a streamed song is stepped over when its audio fails. An item the
    // household holds stays where it is, as it did. Decision (M1.queue): one begun from its own
    // tracks and never heard counts as one that could not be planned.
    if (to.source === 'ytmusic' || (own && plan.meta.variant === 'music')) await skipSong(to, null);
    else if (own) {
      await closeCurrent();
      await load(to, playing);
    }
  };

  /**
   * The server no longer holds `was`: what plays is planned again under what is heard. Decision
   * (M1.queue): a play lost during a pause goes on from where the server says when the person has been
   * somewhere else in it since, as on another device; else nothing breaks off.
   */
  const replan = async (was: string) => {
    const mine = engine;
    const to = ref;
    if (mine === null || to === null || playId !== was) return;
    // Another person's sign-in knows none of this one's plays either.
    if (!(await stillTheirs()) || engine !== mine || playId !== was) return;
    if (!rested) {
      playId = null;
      void sync();
      return;
    }
    if ((await flush()) !== 'sent') return;
    const answered = await askPlan(to);
    if (!answers(answered)) {
      lost();
      return;
    }
    if (engine !== mine || playId !== was) return;
    rested = false;
    playId = null;
    const parsed = PlaybackPlan.safeParse(answered.data);
    if (!parsed.success) {
      unplanned = mine;
      return;
    }
    if (Math.abs(parsed.data.startAt - toldAt) <= SAME_PLACE_S) {
      await goOnIn(mine, parsed.data);
      return;
    }
    count();
    stopReports();
    dropReady();
    mine.drop();
    aligned = false;
    await begin(to, { plan: parsed.data, parts: partsOf(parsed.data, to, null) }, playing);
    void sync();
  };

  /** Moves to where `at` says, at once unless a chapter that plays alone is still to be planned, then reports it. */
  const seekTo = async (at: () => number) => {
    let moved = false;
    let went = false;
    const from = engine;
    // A chapter playing from its own tracks knows no other of its book until it is planned.
    const isUnplanned = !offline && playId === null && parts.length > 0;
    const on = session?.queues[session.active];
    const goesOn = on?.going?.list !== undefined || on?.cleared === true;
    if (isUnplanned && goesOn && at() > parts.at(-1)!.end) {
      await sync();
      if (engine !== from) return;
    }
    await onAudio(async () => {
      if (engine === null || plan === null) return;
      const mine = engine;
      const wasPlaying = playing;
      atEnd = false;
      const to = Math.min(Math.max(at(), 0), lengthOf(plan));
      went = seekOn(partAt(parts, to));
      await mine.seek(to);
      if (engine !== mine || plan === null) return;
      // A seek into another file plays it once it is there.
      if (wasPlaying && !playing) mine.pause();
      ({ position } = mine);
      cross();
      if (sleep.kind === 'chapter')
        setSleep({ kind: 'chapter', at: chapterEnd(plan, position) }, sleepStep);
      emit();
      moved = true;
    });
    if (went) {
      void run(async () => {
        await report();
        await look();
      });
    }
    if (moved) await report();
  };

  /**
   * Closes what plays, then plays `pick`'s answer, the item to plan, and whether picking it moved
   * the server's queue. An item that cannot be planned leaves the player on what it had, planned
   * again where the close left it, or idle; but once the queue moved, as a list's play moves it,
   * the player goes idle, since planning what it had would put that back on the new queue. A pick
   * refused for want of a sign-in has stopped everything already. Out of the server's reach, what
   * played plays on.
   */
  const playInstead = async (
    pick: () => Promise<{ to: MediaRef | null; moved: boolean } | 'signedOut'>,
    failed: MediaRef | string,
  ): Promise<void> => {
    refused = null;
    endRun();
    if (offline && engine !== null && !(await probe())) {
      sayUnreachable();
      return;
    }
    const had = loadedNow();
    const left = entryNow();
    await closeCurrent();
    const picked = await pick();
    if (picked === 'signedOut') return;
    const { to, moved: queueMoved } = picked;
    if (to !== null && (await start(to, true))) {
      if (left !== null) behind = [...behind, left].slice(-UPCOMING_QUEUED);
      return;
    }
    logPlay(to ?? failed);
    if (offline && had !== null) {
      loadAgain({ ...had, plan: { ...had.plan, progressTarget: { playId: '' } } }, playing);
      sayUnreachable();
      return;
    }
    // Decision (M1.shell): an item that cannot be planned leaves the player on what it had,
    // planned again where the close left it, or idle. The play it had is closed first, so its
    // last place and listening reach the server before anything else plans.
    // Decision (M2.lists): after a list's play moved the queue, the player goes idle instead, so
    // the queue stays as the list made it.
    if (had === null || queueMoved) unload();
    else await load(had.ref, playing);
  };

  /**
   * The item list `id`'s play makes current, from `start` when given, and whether the play moved
   * the queue: it did when the route answered with the queue, whatever its current.
   */
  const listCurrent = async (
    id: string,
    start: MediaRef | undefined,
  ): Promise<{ to: MediaRef | null; moved: boolean } | 'signedOut'> => {
    const flushed = await flush();
    if (flushed !== 'sent') return flushed === 'offline' ? { to: null, moved: false } : 'signedOut';
    const answered = await api
      .POST('/api/lists/{id}/play', {
        params: { path: { id } },
        body: start === undefined ? {} : { start },
      })
      .catch(() => null);
    if (!answers(answered)) {
      lost();
      return { to: null, moved: false };
    }
    if (answered.response.status === 401) {
      await signOut();
      return 'signedOut';
    }
    const queue = Queue.safeParse(answered.data);
    if (!queue.success) return { to: null, moved: false };
    return { to: queue.data.current?.ref ?? null, moved: true };
  };

  /**
   * The item a play of `to` makes current. After Clear the server hears of it first: a plan alone may be
   * of what is on already, and only a play has anything follow that again.
   */
  const playCurrent = async (
    to: MediaRef,
  ): Promise<{ to: MediaRef | null; moved: boolean } | 'signedOut'> => {
    const isCleared = (s: SessionView | null) =>
      s?.queues[to.source === 'abs' ? 'spoken' : 'music'].cleared === true;
    if (!isCleared(session)) return { to, moved: false };
    const { status, session: answered } = await ask({
      type: 'add',
      refs: [{ ref: to }],
      how: 'now',
    });
    if (status === 401) return 'signedOut';
    // One the server cannot queue is planned by itself.
    if (answered === null || isCleared(answered)) return { to, moved: false };
    hold(answered);
    return { to: currentOf(answered)?.ref ?? null, moved: true };
  };

  /** The item a listen of `title` plays, which only the server knows. */
  const listenCurrent = async (
    title: MediaRef,
    listen: string,
  ): Promise<{ to: MediaRef | null; moved: boolean } | 'signedOut'> => {
    const {
      status,
      session: answered,
      applied,
    } = await ask({ type: 'add', refs: [{ ref: title }], how: 'now', listen });
    if (status === 401) return 'signedOut';
    if (answered === null) return { to: null, moved: false };
    hold(answered);
    return applied
      ? { to: currentOf(answered)?.ref ?? null, moved: true }
      : { to: null, moved: false };
  };

  /** The item a jump the player cannot make by itself lands on. */
  const jumpThroughServer = async (
    itemId: string,
  ): Promise<{ to: MediaRef | null; moved: boolean } | 'signedOut'> => {
    const { status, session: answered } = await ask({ type: 'jump', itemId });
    if (status === 401) return 'signedOut';
    if (answered === null) return { to: null, moved: false };
    hold(answered);
    return { to: currentOf(answered)?.ref ?? null, moved: true };
  };

  /**
   * Plans what this device's session plays, paused where it stopped, unless something is loaded; once
   * the server is reached, when it cannot be yet.
   */
  const restoreOnce = async () => {
    restoreDue = false;
    if (plan !== null) return;
    // Decision (M1.shell): a refusal here restores nothing and sends no one anywhere. Only the
    // sign-in page meets it, as the server signs everyone else in first; a page's own requests
    // send a member whose sign-in lapsed to sign in.
    const { status, view } = await read();
    // What an earlier page could not tell the server goes first: it says what the session plays.
    if (status === null || (view !== null && (await flush()) === 'offline')) {
      restoreDue = true;
      lost();
      return;
    }
    if (view === null || plan !== null || person !== view.person) return;
    if (session === null) take(view);
    const now = currentOf(session!);
    if (now !== null) await load(now.ref, false);
    else {
      session = null;
      emit();
    }
  };

  /** Changes the session here and now, and tells the server; `change` answers null for no change. */
  const edit = async (change: (s: SessionView) => { told: Told; to: SessionView } | null) => {
    if (session === null) await run(look);
    const edited = session === null ? null : change(session);
    if (edited === null) return;
    log.add(made(edited.told));
    hold(edited.to);
    // The server's cut was for the list as it was; the list now says where to stop.
    if (aligned) endAt = null;
    follow();
    await sync();
  };

  const store: PlayerStore = {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getState: () => state,
    forgetRefused: () => {
      if (refused === null) return;
      refused = null;
      emit();
    },
    play: (to) => run(() => playInstead(() => playCurrent(to), to)),
    playListen: (title, listen) =>
      run(() => playInstead(() => listenCurrent(title, listen), title)),
    playList: (id, from) => run(() => playInstead(() => listCurrent(id, from), id)),
    restore: () =>
      (restoring ??= run(async () => {
        try {
          await restoreOnce();
        } finally {
          restored = true;
          emit();
        }
      })),
    queueNext(to) {
      refused = null;
      if (plan === null) {
        return run(async () => {
          // What a reload left may have been loaded meanwhile.
          if (plan === null) await load(to, true);
          else void store.queueNext(to);
        });
      }
      // Decision (M1.shell): the server puts it next after the part it last heard of, and cuts the play
      // there, so it hears where the play is first: what the log holds waits for a report on its way.
      void report();
      const itemId = newId();
      log.add(made({ type: 'add', refs: [{ ref: to, itemId }], how: 'next' }));
      const row = known(to);
      if (row !== null && session !== null) {
        // The server's answer says how it plays.
        hold(addedNext(session, { ...row, itemId, autoplay: false, startAt: 0, tracks: null }));
        if (aligned) endAt = null;
      }
      follow();
      return run(async () => {
        if ((await flush()) !== 'sent') return;
        // Where the play must now stop comes back on the next report: this one.
        await report();
        void run(look);
      });
    },
    async resume() {
      wanted = true;
      if (plan === null || playing) return;
      if (refused?.unreachable === true) refused = null;
      setPlaying(true);
      emit();
      if (atEnd) {
        finished();
        await chain;
        return;
      }
      await engine?.play().catch(() => undefined);
      // The server may have let the play go during the pause, and another device gone on in it.
      if (rested) await report();
    },
    pause: halt,
    seek: (to) => seekTo(() => to),
    skip: (seconds) => seekTo(() => (engine?.position ?? position) + seconds),
    step(direction) {
      if (direction === 'next' && canMove()) {
        newRun('next');
        moveTo(0, playing);
        return chain;
      }
      if (direction === 'back' && offline && canGoBack()) {
        newRun('back');
        moveBack(playing);
        return chain;
      }
      return run(async () => {
        if (plan !== null) await advance(direction);
      });
    },
    jump(itemId) {
      if (engine !== null && aligned && currentOf(session!)?.itemId === itemId) {
        return store.resume();
      }
      const at = session?.upcoming.findIndex((entry) => entry.itemId === itemId) ?? -1;
      if (at !== -1 && canMove(at)) {
        newRun('next');
        moveTo(at, true);
        return chain;
      }
      return run(() => playInstead(() => jumpThroughServer(itemId), itemId));
    },
    remove: (itemIds) =>
      edit((s) => {
        const there = new Set(
          [s.queues.music, s.queues.spoken].flatMap(restOf).map((item) => item.itemId),
        );
        const ids = itemIds.filter((id) => there.has(id));
        if (ids.length === 0) return null;
        return { told: { type: 'remove', itemIds: ids }, to: removed(s, ids) };
      }),
    move: (itemId, before) =>
      edit((s) => {
        const to = moved(s, itemId, before);
        return to === null ? null : { told: { type: 'move', itemId, before }, to };
      }),
    clear: () => edit((s) => ({ told: { type: 'clear', queue: s.active }, to: cleared(s) })),
    toggleShuffle: () =>
      edit((s) => {
        const on = !s.shuffle;
        if (!on) {
          return { told: { type: 'shuffle', on }, to: shuffled(s, on, unshuffled) };
        }
        unshuffled = restOf(s.queues.music).map((item) => item.itemId);
        // Out of reach, only the entries listed ready can play, so they go first.
        const listed = new Set(offline ? s.upcoming.map((entry) => entry.itemId) : []);
        const order = unshuffled
          .map((itemId) => ({ itemId, place: Math.random() + (listed.has(itemId) ? 0 : 1) }))
          .sort((a, b) => a.place - b.place)
          .map(({ itemId }) => itemId);
        return { told: { type: 'shuffle', on, order }, to: shuffled(s, on, order) };
      }),
    cycleRepeat: () =>
      edit((s) => {
        const mode = REPEATS[(REPEATS.indexOf(s.repeat) + 1) % REPEATS.length]!;
        return { told: { type: 'repeat', mode }, to: repeated(s, mode, entryNow()) };
      }),
    cycleSpeed() {
      if (plan?.speed === undefined) return;
      const faster = SPEED_STEPS.find((step) => step > rate());
      const speed = { of: plan.speed.of, rate: faster ?? SPEED_STEPS[0] };
      plan = { ...plan, speed };
      engine?.setRate(rate());
      if (ready !== null && isSpeedOf(ready.plan.speed, speed)) {
        ready.plan = { ...ready.plan, speed };
      }
      log.add(made({ type: 'speed', ...speed }));
      if (session !== null) hold(atSpeed(session, speed));
      emit();
      void sync();
    },
    cycleSleep() {
      const step = (sleepStep + 1) % SLEEP_STEPS.length;
      const kind = SLEEP_STEPS[step]!;
      setSleep(
        kind === 'off'
          ? { kind: 'off' }
          : kind === 'chapter'
            ? {
                kind: 'chapter',
                at: plan === null ? 0 : chapterEnd(plan, engine?.position ?? position),
              }
            : { kind: 'timer', endsAt: clock.now() + kind * MINUTE_MS },
        step,
      );
      emit();
    },
  };
  // Decision (M1.shell): as the page goes, its last place goes with it, kept alive past the unload;
  // out of reach, or with no play to report to, it waits in the log for the next page.
  onPageHide(() => {
    if (engine === null || plan === null) return;
    if (playId !== null && !offline) void tell(true);
    else {
      count();
      sayPosition(engine.position, !playing);
    }
  });
  onOnline(() => {
    if (!offline && retryTimer === null) return;
    stopWaiting();
    void sync();
  });
  people.onTold((who) => {
    if (person !== null && who !== person) startOver();
  });
  return store;
}
