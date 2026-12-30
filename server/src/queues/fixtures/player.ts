/**
 * One device's queues for the engine's tests, driven as a person drives them: things are named, whole
 * ones by a capital, and each step answers with what plays.
 */
import type { MediaRef, QueueItem, QueueType, RepeatMode } from '@auralis/schema';
import { emptyQueue, type GroupFrom, type SessionValue } from '../../store/listeningSessions.js';
import {
  type AddDeps,
  addEntries,
  type Block,
  clear,
  type EngineDeps,
  isShuffled,
  jump,
  move,
  remove,
  setRepeat,
  shuffle,
  shuffleKeptWith,
  started,
  step,
  switchTo,
} from '../engine.js';
import { followList, forgetList } from '../followList.js';
import { upcoming } from '../upcoming.js';
import { type Expansion, queued } from '../../store/queueEntries.js';

export const STYLES = ['youtube', 'spotify', 'auralis'] as const;

export const empty = (queueStyle: SessionValue['queueStyle'] = 'youtube'): SessionValue => ({
  active: 'music',
  switchAfterCurrent: null,
  queueStyle,
  autoplayOn: { music: true, spoken: true },
  queues: {
    music: emptyQueue(),
    spoken: emptyQueue(),
  },
  history: [],
  shuffle: false,
  repeat: 'off',
  musicFrom: 0,
  autoplay: { music: null, spoken: null },
  radio: null,
  autoplayAt: null,
  spokenRadio: null,
});

/** Whole things by their capital: albums A to D, playlist P of six, books K and M; anything else is single. */
const lengths: Record<string, number> = { A: 10, B: 3, C: 2, D: 1, K: 5, M: 3 };
const isBook = (id: string) => /^[KM]$/.test(id);
const songs = (id: string, n: number) =>
  Array.from({ length: n }, (_, at) => ({ ref: ref(`${id}${at + 1}`) }));
export const ref = (id: string): MediaRef => ({
  source: /^([KM]|e\d)/.test(id) ? 'abs' : 'jellyfin',
  id,
});
export const playlist = (n: number): Expansion => ({
  kind: 'track',
  entries: songs('P', n),
  from: { kind: 'list', list: 'P' },
});
/** Several loose songs or episodes added as one, as an artist's songs are: `s t`. */
export const several = (ids: string): Expansion => {
  const parts = ids.split(' ').map(what);
  return {
    kind: parts[0]!.kind,
    entries: parts.flatMap(({ entries }) => entries),
    from: null,
    parts,
  };
};
export function what(id: string): Expansion {
  if (id === 'P') return playlist(6);
  const n = lengths[id];
  if (n === undefined) {
    return ref(id).source === 'abs'
      ? {
          kind: 'episode',
          entries: [{ ref: ref(id) }],
          from: { kind: 'podcast', ref: ref('podcast') },
        }
      : { kind: 'track', entries: [{ ref: ref(id) }], from: null };
  }
  if (!isBook(id))
    return { kind: 'album', entries: songs(id, n), from: { kind: 'album', ref: ref(id) } };
  const entries = Array.from({ length: n }, (_, chapter) => ({ ref: ref(id), chapter }));
  return { kind: 'book', entries, from: { kind: 'book', ref: ref(id) } };
}
export const name = (item: QueueItem | null) =>
  item === null ? null : `${item.ref.id}${item.chapter === undefined ? '' : item.chapter + 1}`;

/** One device in a style; things are added by name, each step answering for what plays. */
export function player(
  style: SessionValue['queueStyle'],
  autoplay: EngineDeps['autoplay'] = () => null,
  // Shuffled so, a list goes on one place: its first entry last.
  random = () => 0,
) {
  let made = 0;
  let clock = 1000;
  // What playlist P holds now.
  let list = playlist(6).entries.map((entry) => entry.ref);
  // What the person keeps shuffled, as the server notes it when they turn shuffle on or off.
  const kept = new Map<string, boolean>();
  const d: AddDeps = {
    expand: ({ id }) => what(id),
    autoplay,
    newId: () => `00000000-0000-4000-8000-${String(++made).padStart(12, '0')}`,
    now: () => (clock += 1000),
    random,
    shuffled: (from) => kept.get(JSON.stringify(from)) ?? false,
    listed: (of, { id }) => of !== 'P' || list.some((song) => song.id === id),
  };
  let s = empty(style);
  const id = (entry: string) =>
    (['music', 'spoken'] as const)
      .flatMap((q) => queued(s.queues[q]))
      .find((item) => name(item) === entry)!.itemId;
  const put = (thing: string | Expansion, how: 'now' | 'next' | 'end', block?: Block) => {
    const expansion =
      thing === 'P'
        ? { ...playlist(0), entries: list.map((song) => ({ ref: song })) }
        : typeof thing === 'string'
          ? what(thing)
          : thing;
    s = addEntries(s, expansion, how, d, block)!;
  };
  return {
    play: (thing: string | Expansion, at?: number) =>
      put(thing, 'now', at === undefined ? {} : { start: at - 1, within: true }),
    next: (thing: string | Expansion) => put(thing, 'next'),
    last: (thing: string | Expansion) => put(thing, 'end'),
    jump: (entry: string) => (s = jump(s, id(entry), d)!),
    remove: (...entries: string[]) => (s = remove(s, entries.map(id), d)!),
    move: (entry: string, before: string | null) =>
      (s = move(s, id(entry), before === null ? null : id(before))!),
    removeId: (itemId: string) => (s = remove(s, [itemId], d)!),
    /** Moves one entry before another, unless its queue does not hold both. */
    moveId: (itemId: string, before: string) => (s = move(s, itemId, before) ?? s),
    /** A player that was offline went on to `song` by itself. */
    start: (song: string, itemId: string) => (s = started(s, { itemId, ref: ref(song) }, d)!),
    clear: (queue: QueueType = s.active) => (s = clear(s, queue, d)),
    repeat: (mode: RepeatMode) => (s = setRepeat(s, mode, d)),
    switchTo: (queue: QueueType) => (s = switchTo(s, queue, d)),
    shuffle: (on: boolean) => {
      s = shuffle(s, on, d);
      const from = shuffleKeptWith(s);
      if (from !== null) kept.set(JSON.stringify(from), on);
    },
    /** The person's other device kept it shuffled, or not. */
    keep: (from: GroupFrom, on: boolean) => kept.set(JSON.stringify(from), on),
    shuffled: () => isShuffled(s),
    /** Playlist P holds `songs` from now on, those named `finished` played already; false when no queue changed. */
    edit: (songs: string, finished: readonly string[] = []) => {
      const before = list;
      list = songs.split(' ').flatMap((song) => (song === '' ? [] : [ref(song)]));
      const plays = ({ id }: MediaRef) => !finished.includes(id);
      const followed = followList(s, { list: 'P', before, after: list }, { ...d, plays });
      s = followed ?? s;
      return followed !== null;
    },
    /** Playlist P is deleted. */
    forget: () => (s = forgetList(s, 'P') ?? s),
    change: (make: (s: SessionValue, d: EngineDeps) => SessionValue) => (s = make(s, d)),
    id,
    deps: d,
    get session() {
      return s;
    },
    get queue() {
      return s.queues[s.active];
    },
    playing: () => name(s.queues[s.active].current),
    /** The queue that plays, or `queue`, list by list. */
    lists: (queue = s.active) => {
      const { user, context, line } = s.queues[queue];
      return [user, context?.items ?? [], line].map((list) => list.map(name).join(' '));
    },
    steps: (n: number, way: 'next' | 'back' = 'next') =>
      Array.from({ length: n }, () => name((s = step(s, way, d)).queues[s.active].current)),
    /** What is shown as playing next, `>` before one in the other queue than the entry before it. */
    upcoming: () => {
      let on = s.active;
      return upcoming(s, d).map(({ queue, item }) => {
        const over = queue !== on;
        on = queue;
        return `${over ? '> ' : ''}${name(item)}`;
      });
    },
    history: () =>
      s.history.map((h) => `${name({ ...h, itemId: '' })}${h.skipped ? ' skipped' : ''}`),
  };
}
