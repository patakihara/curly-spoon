/**
 * What a command does to a session, live or sent once a player is back from offline: each is one of
 * the engine's changes, made as of when it happened. Pure like the engine, and one command at a time;
 * whoever applies a batch hands each the session the last one left, and knows which it has applied
 * before. A `position` is no change to what is queued, so it is not among them.
 */
import {
  type AddedRef,
  type Command,
  type CommandReason,
  entryIds,
  type MediaRef,
  mediaRefKey,
  type QueueItem,
  type QueuePosition,
} from '@auralis/schema';
import type { SessionItem, SessionValue } from '../store/listening.js';
import { bookPicked } from './autoplay.js';
import type { Came } from './bookmarks.js';
import {
  actionOf,
  addEntries,
  type AddDeps,
  clear,
  type Expansion,
  goOnWith,
  idsFor,
  jump,
  move,
  queued,
  queueFor,
  remove,
  renamed,
  setRepeat,
  shuffle,
  started,
  step,
  switchTo,
} from './engine.js';

/** A command that changes what is queued or what plays. */
export type QueueCommand = Exclude<Command, { type: 'position' }>;

export interface CommandDeps extends AddDeps {
  /** The session with the queue put aside that a Play now of `ref` brings back; null for none. */
  resume(session: SessionValue, ref: MediaRef): SessionValue | null;
  /** Where the person is in a book or an episode; null when nothing says, or its queue was stepped to it. */
  place(session: SessionValue, ref: MediaRef): QueuePosition | 'finished' | null;
  /** The episode Play on a show plays; null for one with none, or anything else. */
  episodeOf(session: SessionValue, ref: MediaRef): MediaRef | null;
  /** Which of the item's entries a place in it falls in, and the place kept within the item. */
  at(ref: MediaRef, ms: number): { index: number; ms: number };
}

/**
 * The session after a command, and what became of it. Dropped, the session is as it was; applied
 * with a `reason`, what the reason names was left out. `entries` are those an `add` put there.
 */
export interface Applied {
  session: SessionValue;
  outcome: 'applied' | 'dropped';
  reason?: CommandReason;
  entries?: QueueItem[];
  /** How what plays now came to, when an `add` plays something now. */
  came?: Came;
}

/** Applies `command` to `session`, as of when it happened; a time still to come counts as now. */
export function applyCommand(
  session: SessionValue,
  command: QueueCommand,
  deps: CommandDeps,
): Applied {
  const then: CommandDeps = { ...deps, now: () => Math.min(command.at, deps.now()) };
  const dropped = (reason: CommandReason): Applied => ({ session, outcome: 'dropped', reason });
  const applied = (s: SessionValue | null, otherwise: CommandReason = 'gone'): Applied =>
    s === null ? dropped(otherwise) : { session: s, outcome: 'applied' };

  switch (command.type) {
    case 'add':
      return addAll(session, command, then);
    case 'next':
    case 'back':
      return applied(step(session, command.type, then));
    case 'jump':
      return applied(jump(session, command.itemId, then, command.again));
    case 'started': {
      const { itemId, ref, chapter, again } = command;
      const entry = {
        itemId,
        ref,
        ...(chapter === undefined ? {} : { chapter }),
        ...(again === undefined ? {} : { again }),
      };
      return applied(
        started(session, entry, then, (s) => bookPicked(s, entry, then) ?? then.resume(s, ref)),
        'not_found',
      );
    }
    case 'remove': {
      const there = new Set(
        [session.queues.music, session.queues.spoken].flatMap(queued).map((item) => item.itemId),
      );
      const result = applied(remove(session, command.itemIds, then));
      const some = result.outcome === 'applied' && !command.itemIds.every((id) => there.has(id));
      return some ? { ...result, reason: 'gone' } : result;
    }
    case 'move':
      return applied(move(session, command.itemId, command.before));
    case 'clear':
      return applied(clear(session, command.queue, then));
    case 'switch':
      return applied(switchTo(session, command.queue, then));
    case 'shuffle':
      return applied(shuffle(session, command.on, then, command.order));
    case 'repeat':
      return applied(setRepeat(session, command.mode, then));
  }
}

/** An entry as the answer names it. */
const named = ({ itemId, ref, chapter }: QueueItem): QueueItem => ({
  itemId,
  ref,
  ...(chapter === undefined ? {} : { chapter }),
});

/**
 * A lone book or episode played now, as its command says: from `from`, else where the person is in it.
 * One whose Play now brings back a queue put aside plays there. The entry its queue is on already plays
 * on, under the id it came with; else its chapters queued before give way to those played now. The show
 * of an episode keeps the queue going, as one Play was pressed on its `page` or elsewhere does.
 */
function playFrom(
  session: SessionValue,
  { id, from }: Pick<Extract<Command, { type: 'add' }>, 'id' | 'from'>,
  { ref, itemId }: AddedRef,
  expansion: Expansion,
  deps: CommandDeps,
  page: boolean,
): Applied {
  const mine = (item: SessionItem) => mediaRefKey(item.ref) === mediaRefKey(ref);
  const resumed = deps.resume(session, ref) ?? session;
  const place = from === undefined ? deps.place(resumed, ref) : { ms: from, takenAt: deps.now() };
  const { current } = resumed.queues.spoken;
  const on = current === null || !mine(current) ? -1 : indexIn(expansion, current);
  const spot = place === null || place === 'finished' ? null : deps.at(ref, place.ms);
  const index = spot?.index ?? (place === 'finished' ? 0 : Math.max(0, on));
  const wanted = expansion.entries.length === 1 ? itemId : undefined;

  let played: SessionValue;
  if (index === on && place !== 'finished') {
    played = switchTo(resumed, 'spoken', deps);
    if (wanted !== undefined) played = renamed(played, { itemId: wanted });
  } else {
    const chapters = queued(resumed.queues.spoken).filter(
      (item) => mine(item) && item.chapter !== undefined,
    );
    const gone = chapters.map((item) => item.itemId);
    const line = remove(resumed, gone, deps) ?? resumed;
    const added = addEntries(line, expansion, 'now', deps, {
      start: index,
      within: true,
      ids: idsOf(id, [{ itemId, expansion }]),
    });
    if (added === null) throw new Error('invariant: an item found has entries');
    played = added;
  }
  if (expansion.from?.kind === 'show') played = goOnWith(played, expansion.from.ref, { page });
  const { spoken } = played.queues;
  const position =
    spot === null ? spoken.position : { ms: spot.ms, takenAt: (place as QueuePosition).takenAt };
  return {
    session: { ...played, queues: { ...played.queues, spoken: { ...spoken, position } } },
    outcome: 'applied',
    entries: [spoken.current!, ...queued(spoken)]
      .filter((item) => mine(item) && (item === spoken.current || item.chapter !== undefined))
      .map(named),
    came: page ? 'show' : from === undefined ? 'play' : 'from',
  };
}

/** Which of an item's entries `entry` is; -1 for none. */
const indexIn = ({ entries }: Expansion, { chapter }: QueueItem): number =>
  entries.findIndex((e) => e.chapter === chapter);

/**
 * The ids an `add` asks for its entries: the one it came with for an item that is one entry, else each
 * worked out from the command's own.
 */
const idsOf = (
  commandId: string,
  added: readonly { itemId?: string | undefined; expansion: Expansion }[],
): string[] => {
  const ids = entryIds(
    commandId,
    added.flatMap(({ expansion }) => expansion.entries),
  );
  let at = 0;
  return added.flatMap(({ itemId, expansion: { entries } }) => {
    const own = ids.slice(at, (at += entries.length));
    return entries.length === 1 && itemId !== undefined ? [itemId] : own;
  });
};

/**
 * Puts the items an `add` names in their queue as one block, leaving out any the index lacks. A show on
 * its own played now is the episode its run goes on with.
 */
function addAll(
  session: SessionValue,
  command: Extract<Command, { type: 'add' }>,
  deps: CommandDeps,
): Applied {
  const { how, start } = command;
  const [only] = command.refs;
  const plays =
    command.refs.length === 1 && actionOf(session, how, 'episode') === 'now'
      ? deps.episodeOf(session, only!.ref)
      : null;
  const refs = plays === null ? command.refs : [{ ...only!, ref: plays }];
  const found = refs.flatMap(({ ref, itemId }, at) => {
    const expansion = deps.expand(ref);
    return expansion === null || expansion.entries.length === 0
      ? []
      : [{ ref, itemId, at, expansion }];
  });
  const [first] = found;
  if (first === undefined) return { session, outcome: 'dropped', reason: 'not_found' };
  const type = queueFor(first.expansion.kind);
  if (found.some(({ expansion }) => queueFor(expansion.kind) !== type)) {
    return { session, outcome: 'dropped', reason: 'mixed_kinds' };
  }
  const part = found.length < refs.length ? { reason: 'not_found' as const } : {};
  const lone = type === 'spoken' && refs.length === 1;
  if (lone && actionOf(session, how, first.expansion.kind) === 'now') {
    return playFrom(session, command, first, first.expansion, deps, plays !== null);
  }

  // The one to start on, or the next one there is after it.
  const startOn = found.find(({ at }) => at >= (start ?? 0)) ?? found.at(-1)!;
  const before = found.slice(0, found.indexOf(startOn));
  const block = blockOf(found.map((f) => f.expansion));
  const ids = idsFor(session, idsOf(command.id, found), deps);
  const added = addEntries(session, block, how, deps, {
    ...(start === undefined
      ? {}
      : { start: before.reduce((sum, { expansion }) => sum + expansion.entries.length, 0) }),
    ids,
  });
  if (added === null) throw new Error('invariant: a block has entries');
  const entries = block.entries.map((entry, n) => named({ ...entry, itemId: ids[n]! }));
  const now = actionOf(session, how, block.kind) === 'now';
  return {
    session: added,
    outcome: 'applied',
    ...part,
    entries,
    ...(now ? { came: 'several' } : {}),
  };
}

/**
 * Several items as one: songs together are still songs to their button, and anything with an album
 * among them is an album to it. Together they are nothing to play from, though each album among them
 * keeps its own group.
 */
function blockOf(items: readonly Expansion[]): Expansion {
  if (items.length === 1) return items[0]!;
  const kinds = new Set(items.map(({ kind }) => kind));
  const [kind] = kinds;
  const mixed = queueFor(kind!) === 'music' ? 'album' : 'book';
  return {
    kind: kinds.size === 1 ? kind! : mixed,
    entries: items.flatMap(({ entries }) => entries),
    from: null,
    parts: items,
  };
}
