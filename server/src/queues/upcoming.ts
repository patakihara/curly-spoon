/**
 * What plays after a session's current item, as Next reaches it: the queued entries, across both
 * queues, then autoplay's picks for the queue that runs out. Read from the session alone.
 */
import { type QueueType, UPCOMING_QUEUED } from '@auralis/schema';
import type { QueueEntry, SessionItem, SessionValue } from '../store/listeningSessions.js';
import { pendingPicks } from './autoplay.js';
import { type EngineDeps, goNext } from './engine.js';

/** An entry that plays later, with the session as it is once a Next has reached it. */
export interface Reached {
  queue: QueueType;
  item: SessionItem;
  autoplay: boolean;
  /** The device's position kept in it, when it waits part played. */
  position: { ms: number; takenAt: number } | null;
  /** It starts at its own start, whatever the upstream holds, as it was left nowhere and `startsAnew`. */
  anew: boolean;
}

const sameItem = (a: QueueEntry, b: QueueEntry) =>
  a.ref.source === b.ref.source && a.ref.id === b.ref.id;

/**
 * Whether a step to `item`, played after `before`, plays it from its own start when nothing is kept of where
 * it was left: more of the same item does, and what Back brought back, but for an episode, which goes on
 * where the person is in it.
 */
export const startsAnew = (item: SessionItem, before: QueueEntry | null | undefined): boolean =>
  item.replayOf === undefined
    ? before != null && sameItem(before, item)
    : item.ref.source !== 'abs' || item.chapter !== undefined;

/**
 * At most `UPCOMING_QUEUED` queued entries, then the picks. The picks play after the last entry
 * queued, so they follow only a line that is whole. A queue that repeats lists its coming round,
 * which ends where it would begin again, and has no picks.
 */
export function upcoming(session: SessionValue, deps: EngineDeps): Reached[] {
  const reached: Reached[] = [];
  const seen = new Set<string>();
  const queuedOnly: EngineDeps = { ...deps, autoplay: () => null };
  // One copy, gone through step by step: a session may hold thousands of entries.
  const s = structuredClone(session);
  while (reached.length < UPCOMING_QUEUED) {
    const before = s.queues[s.active].current;
    goNext(s, queuedOnly);
    const { current: item, position } = s.queues[s.active];
    if (item === null) {
      return [...reached, ...picksAfter(session, s.active, reached)];
    }
    if (seen.has(item.itemId)) return reached;
    seen.add(item.itemId);
    const anew = position === null && startsAnew(item, before);
    reached.push({ queue: s.active, item: { ...item }, autoplay: false, position, anew });
  }
  goNext(s, queuedOnly);
  return s.queues[s.active].current === null
    ? [...reached, ...picksAfter(session, s.active, reached)]
    : reached;
}

function picksAfter(session: SessionValue, queue: QueueType, ahead: readonly Reached[]): Reached[] {
  let last = ahead.at(-1)?.item ?? session.queues[session.active].current;
  return pendingPicks(queue, session).map((item) => {
    const anew = startsAnew(item, last);
    last = item;
    return { queue, item, autoplay: true, position: null, anew };
  });
}
