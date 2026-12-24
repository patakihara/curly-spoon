import { parseMediaRefKey, type SessionView } from '@auralis/schema';
import { createContext, useContext, useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { useDeps } from '../data/deps';
import { useAccessOf } from '../data/access';
import { queueData } from '../data/queue';
import { placeholder, type Loaded } from '../generated/nav/playing';
import { type QueuePageProps } from '../generated/ui/layouts/QueuePage';
import { droppedBefore } from './line';
import { SKIP_SECONDS } from './media-session';
import {
  createPlayerStore,
  heardAt,
  type PlayerState,
  type PlayerStore,
  type Refused,
} from './store';

/**
 * The web's player, as the generated pages and shell bind it: `usePlaying()` is what is loaded,
 * in the canvas's shape, with its transport; `usePlay()` hands the handler that starts an item.
 * Both read one player store (`store.ts`). A handler left out draws its control disabled, as a
 * Sonora control with no action does: a book or an episode skips and changes speed, music steps
 * to the previous or next track, shuffles and repeats. `useQueued()` is what the queue page does to
 * this device's queues, whether or not anything plays. While nothing is loaded there is nothing to show, so the shell
 * draws no player; only on a server nobody can sign in to, whose pages keep their canvas
 * placeholders, does it show the canvas's picture, with no transport. Music is named by the song
 * playing, and its seek bar spans that song; a book or an episode is named, and spans, whole.
 * Once a member is known, the player restores what this device's session plays; a request the
 * player makes that is refused for want of a sign-in sends them to sign in. A list's page hands its
 * own Play down (`PlayContext`, `listPlayOf`), so the list and its entries play through the list's
 * route, in its order. The full-screen player
 * with nothing to show leaves for the page under it (`useLeaveIdle`), rather than stand empty.
 */

/** The queue an item plays on. */
export type PlayQueue = 'spoken' | 'music';

/** How it plays: now, next in the queue, or a list played on its own. */
export type PlayMode = 'now' | 'next' | 'source';

/**
 * The handler that plays the item `ref` names on `queue`, as `mode` says; none while it cannot.
 * Next puts it into `queue` by name, which the server refuses for an item of the other queue; now
 * and from its source plan it by the ref alone (`POST /api/play`), and the server plays it on the
 * queue its kind belongs to, which is the same queue.
 */
export type Play = (ref: string, queue: PlayQueue, mode: PlayMode) => (() => void) | undefined;

/** What is loaded and its transport, the mini-player's and Now Playing's handlers by name. */
export interface Playing extends Loaded {
  /** Whether it plays, rather than sits paused. */
  playing: boolean;
  /** The playback rate, 1, 1.25, 1.5 … */
  speed: number;
  onTogglePlay?: () => void;
  onPrev?: () => void;
  onNext?: () => void;
  onSkipBack?: () => void;
  onSkipForward?: () => void;
  /** Seeks to `value`, 0-1 of what is loaded. */
  onSeek?: (value: number) => void;
  onShuffle?: () => void;
  /** Repeats the queue, then one song, then neither. */
  onRepeat?: () => void;
  onSpeed?: () => void;
  onSleep?: () => void;
}

/** Nothing loaded on the canvas: its picture, its transport disabled. */
const CANVAS: Playing = { ...placeholder, playing: true, speed: 1 };

/** What is played knows no artist page yet: its about card is empty. */
const NO_ABOUT: Loaded['about'] = { title: '', heading: '', meta: '', image: '', body: '' };

type Transport = Required<
  Pick<
    Playing,
    | 'onTogglePlay'
    | 'onPrev'
    | 'onNext'
    | 'onSkipBack'
    | 'onSkipForward'
    | 'onSeek'
    | 'onShuffle'
    | 'onRepeat'
    | 'onSpeed'
    | 'onSleep'
  >
>;

const transports = new WeakMap<PlayerStore, Transport>();

/** One store's handlers, made once, so a control keeps the same one across renders. */
const transportOf = (store: PlayerStore): Transport => {
  let made = transports.get(store);
  if (made === undefined) {
    made = {
      onTogglePlay: () => void (store.getState().playing ? store.pause() : store.resume()),
      onPrev: () => void store.step('back'),
      onNext: () => void store.step('next'),
      onSkipBack: () => void store.skip(-SKIP_SECONDS),
      onSkipForward: () => void store.skip(SKIP_SECONDS),
      onSeek: (value) => {
        const { plan, position } = store.getState();
        if (plan === null) return;
        const heard = heardAt(plan, position);
        void store.seek(heard.offset + value * heard.duration);
      },
      onShuffle: () => void store.toggleShuffle(),
      onRepeat: () => void store.cycleRepeat(),
      onSpeed: () => store.cycleSpeed(),
      onSleep: () => store.cycleSleep(),
    };
    transports.set(store, made);
  }
  return made;
};

/**
 * What `state` shows, in the canvas's shape, with the controls its variant has: nothing while
 * nothing is loaded, or the canvas's picture where the app draws the canvas.
 */
export function playingOf(state: PlayerState, store: PlayerStore, canvas: boolean): Playing | null {
  const { plan } = state;
  if (plan === null) return canvas ? CANVAS : null;
  const t = transportOf(store);
  const spoken = plan.meta.variant === 'spoken';
  const heard = heardAt(plan, state.position);
  const into = Math.max(0, state.position - heard.offset);
  return {
    title: heard.title,
    artist: heard.sub ?? '',
    image: plan.meta.art ?? '',
    context: '',
    variant: plan.meta.variant,
    favourite: false,
    progress: heard.duration > 0 ? Math.min(into / heard.duration, 1) : 0,
    duration: heard.duration,
    sleep: state.sleep,
    about: NO_ABOUT,
    playing: state.playing,
    speed: state.speed,
    onTogglePlay: t.onTogglePlay,
    onSeek: t.onSeek,
    onSleep: t.onSleep,
    ...(spoken
      ? { onSkipBack: t.onSkipBack, onSkipForward: t.onSkipForward, onSpeed: t.onSpeed }
      : { onPrev: t.onPrev, onNext: t.onNext, onShuffle: t.onShuffle, onRepeat: t.onRepeat }),
  };
}

/** A row of the queue page: what played before says what it was, everything else is an entry. */
type Row = Parameters<NonNullable<QueuePageProps['onPlay']>>[0] & { ref?: string };

/** What the queue page does to this device's queues, by its props' names. */
export interface Queued {
  /** Plays the entry of a row, or again what played before. */
  onPlay?: (row: Row) => void;
  onClear?: () => void;
  onRemove?: (row: Row) => void;
  onRemoveSelected?: (keys: (string | number)[]) => void;
  /** Moves the row at `from` to where the row at `to` stands. */
  onReorder?: (from: number, to: number) => void;
}

/** The queue page's handlers on `store`: none on the canvas, where every control is disabled. */
export function queuedOf(store: PlayerStore, canvas: boolean): Queued {
  if (canvas) return {};
  return {
    onPlay: ({ id, ref }) => {
      const played = ref === undefined ? null : parseMediaRefKey(ref);
      void (played === null ? store.jump(String(id)) : store.play(played));
    },
    onClear: () => void store.clear(),
    onRemove: ({ id }) => void store.remove([String(id)]),
    onRemoveSelected: (keys) => void store.remove(keys.map(String)),
    onReorder: (from, to) => {
      const { session } = store.getState();
      if (session === null) return;
      const { items } = queueData(session);
      const [row, onto] = [items[from]?.id, items[to]?.id];
      if (row === undefined || onto === undefined) return;
      const before = droppedBefore(session, row, onto);
      if (before !== undefined) void store.move(row, before);
    },
  };
}

/** `store`'s Play: a ref that names no playable item gets no handler, so its Play stays disabled. */
export function playOf(store: PlayerStore): Play {
  return (ref, _queue, mode) => {
    const item = parseMediaRefKey(ref);
    if (item === null) return undefined;
    return mode === 'next' ? () => void store.queueNext(item) : () => void store.play(item);
  };
}

/**
 * `store`'s Play on list `id`'s page: the list itself, and an entry played now, play through the
 * list's route, the entry as where it starts; the list has no Play next, and an entry goes next as
 * it does anywhere else.
 */
export function listPlayOf(store: PlayerStore, id: string): Play {
  const elsewhere = playOf(store);
  return (ref, queue, mode) => {
    if (ref === id && ref !== '') {
      return mode === 'next' ? undefined : () => void store.playList(id);
    }
    if (mode === 'next') return elsewhere(ref, queue, mode);
    const item = parseMediaRefKey(ref);
    return item === null ? undefined : () => void store.playList(id, item);
  };
}

/** The Play a page hands the generated page it draws, in place of the player's own. */
export const PlayContext = createContext<Play | null>(null);

let shared: PlayerStore | null = null;

/** Who hears that the player was refused for want of a sign-in. */
const refusals = new Set<() => void>();

/** The page's one player store, made when first read. */
export const playerStore = (): PlayerStore =>
  (shared ??= createPlayerStore({ onSignedOut: () => refusals.forEach((tell) => tell()) }));

/** What is loaded, with its transport. */
export function usePlaying(): Playing | null {
  const store = playerStore();
  const state = useSyncExternalStore(store.subscribe, store.getState, store.getState);
  const { access } = useDeps();
  const who = useAccessOf(access);
  useEffect(() => {
    const tell = () => access.refused();
    refusals.add(tell);
    return () => void refusals.delete(tell);
  }, [access]);
  useEffect(() => {
    if (who === 'member') void store.restore();
    else if (who === 'signedOut') access.signIn();
  }, [who, store, access]);
  const canvas = who === 'canvas';
  return useMemo(() => playingOf(state, store, canvas), [state, store, canvas]);
}

/** What the queue page does to this device's queues. */
export function useQueued(): Queued {
  const store = playerStore();
  const { access } = useDeps();
  const canvas = useAccessOf(access) === 'canvas';
  return useMemo(() => queuedOf(store, canvas), [store, canvas]);
}

const sessionHeld = () => playerStore().getState().session;
const noSession = () => null;

/** This device's session as the player holds it, for a page that is `wanted` to follow it. */
export function usePlayerSession(wanted: boolean): SessionView | null {
  const held = wanted ? sessionHeld : noSession;
  return useSyncExternalStore(playerStore().subscribe, held, noSession);
}

/** What a page drawing songs must know of the player. */
export interface PlayerHeard {
  /** Whether music is what is loaded, so a song's button puts it next. */
  music: boolean;
  /** The streamed song last refused, and why. */
  refused: Refused | null;
}

const musicLoaded = () => playerStore().getState().plan?.meta.variant === 'music';
const refusedOf = () => playerStore().getState().refused;

/** What the player says that a page draws by. */
export function usePlayerHeard(): PlayerHeard {
  const { subscribe } = playerStore();
  const music = useSyncExternalStore(subscribe, musicLoaded, () => false);
  const refused = useSyncExternalStore(subscribe, refusedOf, () => null);
  return useMemo(() => ({ music, refused }), [music, refused]);
}

/** The player's Play, or the one the page drawing it hands down. */
export function usePlay(): Play {
  const store = playerStore();
  const given = useContext(PlayContext);
  const own = useMemo(() => playOf(store), [store]);
  return given ?? own;
}

/** List `id`'s Play, for its page to hand down. */
export function useListPlay(id: string): Play {
  const store = playerStore();
  return useMemo(() => listPlayOf(store, id), [store, id]);
}

const restoredOf = () => playerStore().getState().restored;

/**
 * Leaves the full-screen player once it has nothing to show: nothing is loaded, and no reload's
 * play is still being looked for, as when an item ends with nothing after it or Now Playing is
 * opened with nothing loaded. `leave`, the player's close, runs once each time it falls idle; the
 * panel passes none, as the shell draws no panel while nothing is loaded.
 */
export function useLeaveIdle(playing: Playing | null, leave: (() => void) | undefined): void {
  const restored = useSyncExternalStore(playerStore().subscribe, restoredOf, () => false);
  const idle = playing === null && restored;
  const latest = useRef(leave);
  useEffect(() => {
    latest.current = leave;
  });
  const left = useRef(false);
  useEffect(() => {
    if (!idle) {
      left.current = false;
      return;
    }
    if (left.current || latest.current === undefined) return;
    left.current = true;
    latest.current();
  }, [idle]);
}
