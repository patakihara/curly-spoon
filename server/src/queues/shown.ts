/**
 * A session's queues as a client sees them (`QueueView` in the schema): each list's first
 * entries with how many follow, what each entry came with, and the titles of whole things. What only the
 * engine needs stays here: a walk's places, where shuffle found an entry, what a person took out of a
 * thing by hand and what they moved in it.
 */
import {
  QUEUE_SHOWN,
  type QueuedItem,
  type QueueFrom,
  type QueueGoing,
  type QueueItem,
  type QueuePosition,
  type QueueType,
  type QueueView,
} from '@auralis/schema';
import { indexedRow } from '../libraryIndex/store.js';
import type { Db } from '../store/connection.js';
import type {
  Going,
  GroupFrom,
  QueueEntry,
  SessionItem,
  SessionPlay,
  SessionValue,
} from '../store/listeningSessions.js';
import { feedEpisode } from '../store/feedEpisodes.js';
import { listName } from '../store/lists.js';
import { streamedTrack } from '../store/streamedTracks.js';
import { isWalked } from './engine.js';
import type { EntryLabel } from './labels.js';
import { queued } from '../store/queueEntries.js';

/** A queue as a client sees it, each entry short of what its row shows of it. */
export type ShownQueue = Omit<
  QueueView,
  'current' | 'user' | 'context' | 'line' | 'autoplay' | 'played'
> & {
  current: QueuedItem | null;
  user: QueuedItem[];
  context: (Omit<NonNullable<QueueView['context']>, 'items'> & { items: QueuedItem[] }) | null;
  line: QueuedItem[];
};

/**
 * The title of what a group came from, or of what keeps a queue going, a radio's being that of what it started from; null for
 * one the index, or the person, no longer has.
 */
export function titleOf(db: Db, userId: string, from: GroupFrom | Going): string | null {
  if (from.kind === 'list') return listName(db, userId, from.list);
  const { source, id } = from.ref;
  const held =
    source === 'ytmusic'
      ? streamedTrack(db, id)
      : (feedEpisode(db, from.ref) ?? indexedRow(db, source, id));
  return held?.title ?? null;
}

/** An entry as a client sees it. */
export const shownItem = (item: SessionItem): QueuedItem => ({
  itemId: item.itemId,
  ref: item.ref,
  ...(item.chapter === undefined ? {} : { chapter: item.chapter }),
  ...(item.again === undefined ? {} : { again: item.again }),
  ...(item.group === undefined ? {} : { group: item.group }),
  ...(item.asked === undefined ? {} : { asked: item.asked }),
  ...(item.called ? { called: true } : {}),
  ...(item.paused ? { paused: true } : {}),
  ...(isWalked(item) ? { back: true } : {}),
});

/** The queue `type` of `s`, each list's first `most` entries shown. */
export function shownQueue(
  s: SessionValue,
  type: QueueType,
  rev: number,
  title: (from: GroupFrom | Going) => string | null,
  most = QUEUE_SHOWN,
): ShownQueue {
  const { current, position, user, context, line, going, groups, cleared } = s.queues[type];
  const listed = (from: { kind: 'list'; list: string }) =>
    ({ kind: 'playlist', list: from.list, title: title(from) }) as const;
  const named = (from: GroupFrom): QueueFrom =>
    from.kind === 'list' ? listed(from) : { kind: from.kind, ref: from.ref, title: title(from) };
  const goesBy = (from: Going): QueueGoing =>
    from.kind === 'list' ? listed(from) : { kind: from.kind, ref: from.ref, title: title(from) };
  const shown = (list: readonly SessionItem[]) => list.slice(0, most).map(shownItem);
  const after = (list: readonly SessionItem[]) => Math.max(0, list.length - most);
  return {
    type,
    current: current === null ? null : shownItem(current),
    position,
    user: shown(user),
    context:
      context === null
        ? null
        : {
            group: context.group,
            from: context.from && named(context.from),
            items: shown(context.items),
          },
    line: shown(line),
    going: going === null || cleared ? null : goesBy(going),
    ...(cleared ? { cleared } : {}),
    groups: groups.map(({ id, from, shuffled }) => ({ id, from: from && named(from), shuffled })),
    more: { user: after(user), context: after(context?.items ?? []), line: after(line) },
    digest: type === 'spoken' ? s.spokenDigest : null,
    rev,
  };
}

/** A queue with every entry labelled, autoplay's next `pick` and the newest plays. */
export function labelledQueue(
  { current, user, context, line, ...rest }: ShownQueue,
  pick: QueueEntry | undefined,
  played: readonly Omit<SessionPlay, 'after'>[],
  label: (entry: QueueEntry) => EntryLabel,
): QueueView {
  const view = <T extends QueueItem>(item: T) => ({ ...item, ...label(item) });
  return {
    ...rest,
    current: current === null ? null : view(current),
    user: user.map(view),
    context: context === null ? null : { ...context, items: context.items.map(view) },
    line: line.map(view),
    autoplay:
      pick === undefined
        ? null
        : {
            ref: pick.ref,
            ...(pick.chapter === undefined ? {} : { chapter: pick.chapter }),
            ...label(pick),
          },
    played: played.map((play) => ({ ...play, ...label(play) })),
  };
}

/** What a queue is on, and the device's position in it. */
export interface On {
  item: SessionItem;
  position: QueuePosition | null;
}

/** A queue's current item, else the one paused behind what was put ahead of it; null for neither. */
export function onOf(s: SessionValue, type: QueueType): On | null {
  const queue = s.queues[type];
  if (queue.current !== null) return { item: queue.current, position: queue.position };
  const item = queued(queue).find(({ paused }) => paused);
  return item === undefined ? null : { item, position: item.position ?? null };
}

/** The queue that is not active while it holds entries waiting to be called over; else null. */
export function switchAtEnd(s: SessionValue): QueueType | null {
  const other = s.active === 'music' ? 'spoken' : 'music';
  return queued(s.queues[other]).some(({ called }) => called) ? other : null;
}
