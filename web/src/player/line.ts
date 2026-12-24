/**
 * The session a player holds, changed as its own commands will change it: what plays next is taken
 * in order, and a list is edited simply. The server's answer to those commands then stands in its
 * place, so nothing here knows a queue style, autoplay or a digest. Pure: each answers a new session.
 */
import {
  PLAYED_SHOWN,
  type QueueItem,
  type QueueType,
  type QueueView,
  type QueueViewItem,
  type QueueViewPlayed,
  type RepeatMode,
  type SessionView,
  type UpcomingEntry,
} from '@auralis/schema';

const QUEUES: readonly QueueType[] = ['music', 'spoken'];

/** The current item of the queue the controls drive. */
export const currentOf = (s: SessionView): QueueViewItem | null => s.queues[s.active].current;

/** What a queue holds after its current item: your queue, then what is left of playing-from. */
export const restOf = (q: QueueView): QueueViewItem[] => [...q.user, ...(q.context?.items ?? [])];

/** The entry alone, as a command or a row names it. */
export const itemOf = ({ itemId, ref, chapter }: QueueItem): QueueItem => ({
  itemId,
  ref,
  ...(chapter === undefined ? {} : { chapter }),
});

const viewOf = (entry: UpcomingEntry): QueueViewItem => ({
  ...itemOf(entry),
  title: entry.title,
  sub: entry.sub,
  duration: entry.duration,
  ...(entry.youtube === undefined ? {} : { youtube: entry.youtube }),
});

const eachQueue = (s: SessionView, change: (q: QueueView) => QueueView): SessionView => ({
  ...s,
  queues: { music: change(s.queues.music), spoken: change(s.queues.spoken) },
});

/** `q` with each of its two lists changed alike. */
const eachList = (
  q: QueueView,
  change: (items: QueueViewItem[]) => QueueViewItem[],
): QueueView => ({
  ...q,
  user: change(q.user),
  context: q.context === null ? null : { ...q.context, items: change(q.context.items) },
});

const without = (q: QueueView, ids: ReadonlySet<string>) =>
  eachList(q, (items) => items.filter(({ itemId }) => !ids.has(itemId)));

/** Whether the whole music queue repeats and `upcoming` holds its round, the current item last. */
const goesRound = (s: SessionView) =>
  s.repeat === 'queue' &&
  s.upcoming.length > 0 &&
  s.upcoming.at(-1)!.itemId === currentOf(s)?.itemId;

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
  const tail = goesRound(s) ? [s.upcoming.at(-1)!] : s.upcoming.filter((e) => e.autoplay);
  return { ...s, upcoming: stop === -1 ? [...listed, ...tail] : listed };
}

/** The session moved on to `upcoming[at]`: what it leaves has played, and those between are skipped. */
export function movedTo(s: SessionView, at: number, now: number): SessionView {
  const entry = s.upcoming[at]!;
  const passed = s.upcoming.slice(0, at);
  const left = currentOf(s);
  const round = goesRound(s);
  const newest = Math.max(-1, ...QUEUES.flatMap((q) => s.queues[q].played.map((p) => p.seq)));
  const plays: QueueViewPlayed[] = [
    ...(left === null ? [] : [{ ...left, queue: s.active }]),
    ...passed.map((e) => ({ ...viewOf(e), queue: e.queue, skipped: true })),
  ].map(({ itemId: _itemId, ...play }, n) => ({ ...play, seq: newest + 1 + n, playedAt: now }));
  const gone = new Set([entry, ...passed].map(({ itemId }) => itemId));
  const again = round && left !== null ? [left, ...passed.map(viewOf)] : [];
  const moved = eachQueue(s, (q) => {
    const kept = without(q, gone);
    const isLeft = q.type === s.active || (q.current !== null && gone.has(q.current.itemId));
    return {
      ...kept,
      current: q.type === entry.queue ? viewOf(entry) : isLeft ? null : q.current,
      position: q.type === entry.queue || isLeft ? null : q.position,
      user: q.type === 'music' ? [...kept.user, ...again] : kept.user,
      played: [...q.played, ...plays].slice(-PLAYED_SHOWN),
    };
  });
  return {
    ...moved,
    active: entry.queue,
    switchAfterCurrent: entry.queue === s.active ? s.switchAfterCurrent : null,
    upcoming: [...s.upcoming.slice(at + 1), ...(round ? s.upcoming.slice(0, at + 1) : [])],
  };
}

/** The session gone back to `entry`, played before; `left`, what it leaves, plays after it. */
export function movedBack(s: SessionView, entry: UpcomingEntry, left: UpcomingEntry): SessionView {
  const back = eachQueue(s, (q) => ({
    ...q,
    ...(q.type === entry.queue ? { current: viewOf(entry), position: null } : {}),
    ...(q.type === left.queue ? { user: [viewOf(left), ...q.user] } : {}),
    ...(q.type === left.queue && left.queue !== entry.queue ? { current: null } : {}),
  }));
  return { ...back, active: entry.queue, upcoming: [left, ...s.upcoming] };
}

/** The session without the entries `ids`; a current item stays. */
export const removed = (s: SessionView, ids: readonly string[]): SessionView => {
  const gone = new Set(ids);
  return relisted(eachQueue(s, (q) => without(q, gone)));
};

/** The session with nothing after `type`'s current item. */
export const cleared = (s: SessionView, type: QueueType): SessionView =>
  relisted(eachQueue(s, (q) => (q.type === type ? { ...q, user: [], context: null } : q)));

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
      return kept.context === null || kept.context.items.length === 0
        ? { ...kept, user: [...kept.user, item] }
        : { ...kept, context: { ...kept.context, items: [...kept.context.items, item] } };
    }
    return eachList(kept, (items) => items.flatMap((i) => (i.itemId === before ? [item, i] : [i])));
  };
  return relisted(eachQueue(s, (q) => (q.type === queue.type ? put(q) : q)));
}

/**
 * Where the entry `itemId` goes when it is dropped onto `onto`: the entry it then stands right
 * before, or last with null; undefined when `onto` is no entry of its queue it can stand beside.
 */
export function droppedBefore(
  s: SessionView,
  itemId: string,
  onto: string,
): string | null | undefined {
  for (const queue of QUEUES) {
    const ids = restOf(s.queues[queue]).map((item) => item.itemId);
    const from = ids.indexOf(itemId);
    const to = ids.indexOf(onto);
    if (from === -1) continue;
    if (to === -1 || to === from) return undefined;
    return to < from ? onto : (ids[to + 1] ?? null);
  }
  return undefined;
}

/** Music's shuffle on or off, its two lists each in the order `order` has them, the rest after. */
export function shuffled(s: SessionView, on: boolean, order: readonly string[]): SessionView {
  const places = new Map(order.map((itemId, at) => [itemId, at]));
  const place = ({ itemId }: QueueViewItem) => places.get(itemId) ?? order.length;
  const music = eachList(s.queues.music, (items) => [...items].sort((a, b) => place(a) - place(b)));
  return relisted({ ...s, shuffle: on, queues: { ...s.queues, music } });
}

/** Music's repeat set: a queue that goes round ends with `current`, when known, and plays no picks. */
export function repeated(
  s: SessionView,
  mode: RepeatMode,
  current: UpcomingEntry | null,
): SessionView {
  const line = goesRound(s) ? s.upcoming.slice(0, -1) : s.upcoming;
  const round = mode === 'queue' && s.active === 'music' && current !== null;
  return {
    ...s,
    repeat: mode,
    upcoming: round ? [...line.filter((e) => !e.autoplay), current] : line,
  };
}
