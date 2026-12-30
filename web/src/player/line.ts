/**
 * The session a player holds, changed as its own commands will change it: what plays next is taken
 * in order, and a list is edited simply. The server's answer to those commands then stands in its
 * place, so nothing here knows a queue style, autoplay or a digest, and `currents`, which the player
 * does not read, stays as the last answer gave it. Pure: each answers a new session.
 */
import {
  mediaRefKey,
  PLAYED_SHOWN,
  type QueueItem,
  type QueueType,
  type QueueView,
  type QueueViewItem,
  type QueueViewPlayed,
  type RepeatMode,
  type SessionView,
  type Speed,
  type UpcomingEntry,
} from '@auralis/schema';

const QUEUES: readonly QueueType[] = ['music', 'spoken'];

/** The current item of the queue the controls drive. */
export const currentOf = (s: SessionView): QueueViewItem | null => s.queues[s.active].current;

/** What a queue shows after its current item: your queue, what is left of playing-from, what is lined up. */
export const restOf = (q: QueueView): QueueViewItem[] => [
  ...q.user,
  ...(q.context?.items ?? []),
  ...q.line,
];

/** How many entries a queue holds after those it shows. */
export const unshown = ({ more }: QueueView): number => more.user + more.context + more.line;

/** The entry alone, as a command or a row names it. */
export const itemOf = ({ itemId, ref, chapter, again }: QueueItem): QueueItem => ({
  itemId,
  ref,
  ...(chapter === undefined ? {} : { chapter }),
  ...(again === undefined ? {} : { again }),
});

/** The entry as it is put back at the end of a queue that repeats: a round further on. */
const roundOn = <T extends QueueItem>(entry: T): T => ({ ...entry, again: (entry.again ?? 0) + 1 });

/** The entry on its own account, no longer there only by repeat. */
export const once = <T extends QueueItem>({ again: _again, ...entry }: T) => entry as T;

const sameItem = (a: QueueItem, b: QueueItem) =>
  mediaRefKey(a.ref) === mediaRefKey(b.ref) && a.chapter === b.chapter;

const viewOf = (entry: UpcomingEntry): QueueViewItem => ({
  ...itemOf(entry),
  kind: entry.kind,
  title: entry.title,
  sub: entry.sub,
  duration: entry.duration,
  art: entry.art,
  parent: entry.parent,
  ...(entry.youtube === undefined ? {} : { youtube: entry.youtube }),
});

const eachQueue = (s: SessionView, change: (q: QueueView) => QueueView): SessionView => ({
  ...s,
  queues: { music: change(s.queues.music), spoken: change(s.queues.spoken) },
});

/** `q` with each of its lists changed alike. */
const eachList = (
  q: QueueView,
  change: (items: QueueViewItem[]) => QueueViewItem[],
): QueueView => ({
  ...q,
  user: change(q.user),
  context: q.context === null ? null : { ...q.context, items: change(q.context.items) },
  line: change(q.line),
});

const without = (q: QueueView, ids: ReadonlySet<string>) =>
  eachList(q, (items) => items.filter(({ itemId }) => !ids.has(itemId)));

/** Whether the queue that plays is music repeating whole; after Clear there is none to repeat. */
const goesRound = (s: SessionView) =>
  s.repeat === 'queue' && s.active === 'music' && !s.queues.music.cleared;

const lists = (s: SessionView, itemId: string | undefined) =>
  s.upcoming.some((entry) => entry.itemId === itemId);

/** Whether `upcoming` lists all the music that waits, so that what comes round follows its end. */
const listsAll = (s: SessionView) =>
  unshown(s.queues.music) === 0 && restOf(s.queues.music).every(({ itemId }) => lists(s, itemId));

/** Whether repeat has put the same song back already, as when a Back plays it once more. */
const isBack = (s: SessionView, item: QueueItem) =>
  restOf(s.queues.music).some((i) => i.again !== undefined && sameItem(i, item));

/** `q` with `items` at its end: in playing-from while that has entries left, else in your queue. */
const joined = (q: QueueView, items: QueueViewItem[]): QueueView =>
  q.context !== null && q.context.items.length > 0
    ? { ...q, context: { ...q.context, items: [...q.context.items, ...items] } }
    : { ...q, user: [...q.user, ...items] };

/**
 * `upcoming` in the order the queues now hold, as far as the entries listed there are known, then
 * the picks when every queued entry is.
 */
function relisted(s: SessionView): SessionView {
  const known = new Map(s.upcoming.map((entry) => [entry.itemId, entry]));
  const then = s.switchAfterCurrent === null ? null : s.queues[s.switchAfterCurrent];
  const line =
    then === null
      ? restOf(s.queues[s.active])
      : [...(then.current === null ? [] : [then.current]), ...restOf(then)];
  const stop = line.findIndex(({ itemId }) => !known.has(itemId));
  const listed = (stop === -1 ? line : line.slice(0, stop)).map(({ itemId }) => known.get(itemId)!);
  // A round ends with what plays.
  const now = currentOf(s)?.itemId;
  const tail = s.upcoming.filter((e) => (goesRound(s) ? e.itemId === now : e.autoplay));
  return { ...s, upcoming: stop === -1 ? [...listed, ...tail] : listed };
}

/**
 * The session moved on to `upcoming[at]`: what it leaves has played, and those between are skipped.
 * While music's whole queue repeats, each joins its end again, a round further on.
 */
export function movedTo(s: SessionView, at: number, now: number): SessionView {
  const entry = s.upcoming[at]!;
  const passed = s.upcoming.slice(0, at);
  const left = currentOf(s);
  const round = goesRound(s);
  const whole = round && listsAll(s);
  const comesBack = round && left !== null && (whole ? lists(s, left.itemId) : !isBack(s, left));
  const newest = Math.max(-1, ...QUEUES.flatMap((q) => s.queues[q].played.map((p) => p.seq)));
  const plays: QueueViewPlayed[] = [
    ...(left === null ? [] : [{ ...left, queue: s.active }]),
    ...passed.map((e) => ({ ...viewOf(e), queue: e.queue, skipped: true })),
  ].map(({ itemId: _itemId, again: _again, ...play }, n) => ({
    ...play,
    seq: newest + 1 + n,
    playedAt: now,
  }));
  const gone = new Set([entry, ...passed].map(({ itemId }) => itemId));
  const songs = round ? passed.filter((e) => e.queue === 'music') : [];
  const again = [
    ...(comesBack && left.itemId !== entry.itemId ? [left] : []),
    ...songs.map(viewOf),
  ].map(roundOn);
  const moved = eachQueue(s, (q) => {
    const kept = without(q, gone);
    const isLeft = q.type === s.active || (q.current !== null && gone.has(q.current.itemId));
    return {
      ...(q.type === 'music' ? joined(kept, again) : kept),
      current: q.type === entry.queue ? viewOf(entry) : isLeft ? null : q.current,
      position: q.type === entry.queue || isLeft ? null : q.position,
      played: [...q.played, ...plays].slice(-PLAYED_SHOWN),
    };
  });
  return {
    ...moved,
    active: entry.queue,
    switchAfterCurrent: entry.queue === s.active ? s.switchAfterCurrent : null,
    upcoming: [
      ...s.upcoming.slice(at + 1),
      ...(whole ? [...songs, ...(entry.queue === 'music' ? [entry] : [])].map(roundOn) : []),
    ],
  };
}

/**
 * The session once a seek went on to `entry`, a later chapter of the book that plays: the one left has
 * played, and what follows stays, without the chapters the seek went to or past.
 */
export function soughtOn(s: SessionView, entry: UpcomingEntry, now: number): SessionView {
  const left = currentOf(s)?.chapter ?? 0;
  const isPassed = ({ ref, chapter = -1 }: QueueItem) =>
    mediaRefKey(ref) === mediaRefKey(entry.ref) && chapter > left && chapter <= entry.chapter!;
  const passed = new Set(s.upcoming.filter(isPassed).map(({ itemId }) => itemId));
  const upcoming = [entry, ...s.upcoming.filter(({ itemId }) => !passed.has(itemId))];
  const kept = eachQueue({ ...s, upcoming }, (q) => without(q, passed));
  return movedTo(kept, 0, now);
}

/** The session gone back to `entry`, played before; `from`, what it leaves, plays after it. */
export function movedBack(s: SessionView, entry: UpcomingEntry, from: UpcomingEntry): SessionView {
  const left = once(from);
  const comesBack = goesRound(s) && entry.queue === 'music' && listsAll(s) && !isBack(s, entry);
  const back = eachQueue(s, (q) => ({
    ...q,
    ...(q.type === entry.queue ? { current: viewOf(entry), position: null } : {}),
    ...(q.type === left.queue ? { user: [viewOf(left), ...q.user] } : {}),
    ...(q.type === left.queue && left.queue !== entry.queue ? { current: null } : {}),
  }));
  const rest = s.upcoming.filter(({ itemId }) => itemId !== left.itemId);
  const round = comesBack ? [roundOn(entry)] : [];
  return { ...back, active: entry.queue, upcoming: [left, ...rest, ...round] };
}

/** The session without the entries `ids`; a current item stays. */
export const removed = (s: SessionView, ids: readonly string[]): SessionView => {
  const gone = new Set(ids);
  return relisted(eachQueue(s, (q) => without(q, gone)));
};

/** `q` with nothing after its current item, by itself either. */
const emptied = (q: QueueView): QueueView => ({
  ...q,
  user: [],
  context: null,
  line: [],
  more: { user: 0, context: 0, line: 0 },
  going: null,
  autoplay: null,
  cleared: true,
});

/** `q` as it waits: none of it is to be called over, and what it was paused on is its current item again. */
const waiting = (q: QueueView): QueueView => {
  const kept = eachList(q, (items) => items.map(({ called: _called, ...item }) => item));
  const waits = q.current === null ? restOf(kept).find((item) => item.paused) : undefined;
  if (waits === undefined) return kept;
  const { paused: _paused, ...current } = waits;
  return { ...without(kept, new Set([waits.itemId])), current };
};

/** The session with nothing after the current item of the queue that plays; what waits in the other stays there. */
export const cleared = (s: SessionView): SessionView => ({
  ...eachQueue(s, (q) => (q.type === s.active ? emptied(q) : waiting(q))),
  switchAfterCurrent: null,
  switchAtEnd: null,
  upcoming: [],
});

/** The entry `itemId` put right before `before` in its queue, or last with null; null when it cannot be. */
export function moved(s: SessionView, itemId: string, before: string | null): SessionView | null {
  const queue = QUEUES.map((q) => s.queues[q]).find((q) =>
    restOf(q).some((item) => item.itemId === itemId),
  );
  if (queue === undefined || before === itemId) return null;
  const rest = restOf(queue);
  if (before !== null && !rest.some((item) => item.itemId === before)) return null;
  const item = rest.find((i) => i.itemId === itemId)!;
  const put = (q: QueueView): QueueView => {
    const kept = without(q, new Set([itemId]));
    if (before === null) {
      return kept.line.length > 0 ? { ...kept, line: [...kept.line, item] } : joined(kept, [item]);
    }
    return eachList(kept, (items) => items.flatMap((i) => (i.itemId === before ? [item, i] : [i])));
  };
  return relisted(eachQueue(s, (q) => (q.type === queue.type ? put(q) : q)));
}

/**
 * Where the entry `itemId` goes when it is dropped onto `onto`: the entry it then stands right
 * before, or last with null; undefined when `onto` is no entry of its queue it can stand beside. The
 * last one shown of a longer queue is not its end, so there it stands before that one.
 */
export function droppedBefore(
  s: SessionView,
  itemId: string,
  onto: string,
): string | null | undefined {
  for (const queue of QUEUES) {
    const q = s.queues[queue];
    const ids = restOf(q).map((item) => item.itemId);
    const from = ids.indexOf(itemId);
    const to = ids.indexOf(onto);
    if (from === -1) continue;
    if (to === -1 || to === from) return undefined;
    return to < from ? onto : (ids[to + 1] ?? (unshown(q) > 0 ? onto : null));
  }
  return undefined;
}

/** Music's shuffle on or off, its lists each in the order `order` has them, the rest after. */
export function shuffled(s: SessionView, on: boolean, order: readonly string[]): SessionView {
  const places = new Map(order.map((itemId, at) => [itemId, at]));
  const place = ({ itemId }: QueueViewItem) => places.get(itemId) ?? order.length;
  const music = eachList(s.queues.music, (items) => [...items].sort((a, b) => place(a) - place(b)));
  return relisted({ ...s, shuffle: on, queues: { ...s.queues, music } });
}

/**
 * Music's repeat set. A queue that goes round ends with `current`, when known, and plays no picks; one
 * that stops going round loses what waits only by it.
 */
export function repeated(
  s: SessionView,
  mode: RepeatMode,
  current: UpcomingEntry | null,
): SessionView {
  if (mode !== 'queue') {
    const music = eachList(s.queues.music, (items) => items.filter((i) => i.again === undefined));
    const now = music.current === null ? null : once(music.current);
    return {
      ...s,
      repeat: mode,
      queues: { ...s.queues, music: { ...music, current: now } },
      upcoming: s.upcoming.filter((e) => e.again === undefined),
    };
  }
  const round = goesRound({ ...s, repeat: mode }) && current !== null && listsAll(s);
  return {
    ...s,
    repeat: mode,
    upcoming: round ? [...s.upcoming.filter((e) => !e.autoplay), roundOn(current)] : s.upcoming,
  };
}

/** The entry `entry` put right after what plays, in its own queue, as Play next puts it. */
export function addedNext(s: SessionView, entry: UpcomingEntry): SessionView {
  const over = entry.queue !== s.active;
  const added = eachQueue(s, ({ cleared: isCleared, ...q }) => {
    if (q.type !== entry.queue) return isCleared ? { ...q, cleared: isCleared } : q;
    // The paused queue's current item waits right after it.
    const paused = over && q.current !== null ? [{ ...q.current, paused: true as const }] : [];
    const user = [viewOf(entry), ...paused, ...q.user];
    return { ...q, user, ...(over ? { current: null, position: null } : {}) };
  });
  return relisted({
    ...added,
    switchAfterCurrent: over ? entry.queue : s.switchAfterCurrent,
    upcoming: [entry, ...s.upcoming],
  });
}

/** The session with every entry of the book or podcast `speed` is of playing at it. */
export function atSpeed(s: SessionView, speed: Speed): SessionView {
  const own = (entry: UpcomingEntry): UpcomingEntry =>
    isSpeedOf(entry.speed, speed) ? { ...entry, speed } : entry;
  const { music, spoken } = s.currents;
  return {
    ...s,
    currents: { music, spoken: spoken === null ? null : own(spoken) },
    upcoming: s.upcoming.map(own),
  };
}

/** Whether `a` is kept for the same book or podcast as `b`. */
export const isSpeedOf = (a: Speed | undefined, b: Speed): boolean =>
  a !== undefined && mediaRefKey(a.of) === mediaRefKey(b.of);

/** The session with each entry that `ids` names under the id it has there. */
export function renamed(s: SessionView, ids: ReadonlyMap<string, string>): SessionView {
  const own = <T extends { itemId: string }>(item: T): T => ({
    ...item,
    itemId: ids.get(item.itemId) ?? item.itemId,
  });
  const queues = eachQueue(s, (q) => ({
    ...eachList(q, (items) => items.map(own)),
    current: q.current === null ? null : own(q.current),
  }));
  return { ...queues, upcoming: s.upcoming.map(own) };
}
