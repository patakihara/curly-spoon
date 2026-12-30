/**
 * What an item is as a queue's entries, and the few things everything asks of a stored queue: what is in
 * it, and whether two entries are the same.
 */
import { mediaRefKey } from '@auralis/schema';
import type { GroupFrom, QueueEntry, SessionItem, SessionQueue } from './listeningSessions.js';

/** What the index says an item is: a song, an album, a podcast episode or a book. */
export type ItemKind = 'track' | 'album' | 'episode' | 'book';

/** An item as the index answers it: its kind, the entries it enters a queue as, in play order. */
export interface Expansion {
  kind: ItemKind;
  /** An album's tracks, a book's chapters, or the one track or episode. */
  entries: QueueEntry[];
  /** What it is: its album, its book, its list, an episode's podcast; null for a song, or several items. */
  from: GroupFrom | null;
  /** Several items added as one: each of them, their entries together being `entries`. */
  parts?: readonly Expansion[];
}

/** A queue's lists themselves, in the order they play; what it plays from only while there is one. */
export const listsOf = (queue: SessionQueue): SessionItem[][] => [
  queue.user,
  ...(queue.context === null ? [] : [queue.context.items]),
  queue.line,
];

/** Every entry of a queue after its current item, in queue order. */
export const queued = (queue: SessionQueue): SessionItem[] => listsOf(queue).flat();

/** Whether two entries are the same item, and the same chapter of it. */
export const sameEntry = (a: QueueEntry, b: QueueEntry) =>
  mediaRefKey(a.ref) === mediaRefKey(b.ref) && (a.chapter ?? null) === (b.chapter ?? null);

/** What an item of a queue is, without its place there. */
export const entryOf = (e: QueueEntry): QueueEntry => ({
  ref: e.ref,
  ...(e.chapter === undefined ? {} : { chapter: e.chapter }),
});

/** What marks an entry as the turn of the digest `list`; nothing without one. */
export const ofDigest = (list: string | undefined): Pick<SessionItem, 'list'> =>
  list === undefined ? {} : { list };
