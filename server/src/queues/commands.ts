/**
 * What a command does to a session, live or sent once a player is back from offline: each is one of
 * the engine's changes, made as of when it happened. Pure like the engine, and one command at a time;
 * whoever applies a batch hands each the session the last one left, and knows which it has applied
 * before. A `position` is no change to what is queued, so it is not among them.
 */
import {
  type Command,
  type CommandReason,
  type MediaRef,
  mediaRefKey,
  type QueueItem,
} from '@auralis/schema';
import type { SessionItem, SessionValue } from '../store/listening.js';
import { bookPicked } from './autoplay.js';
import {
  addEntries,
  clear,
  type EngineDeps,
  type Expansion,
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

export interface CommandDeps extends EngineDeps {
  /** The session with the queue put aside that a Play now of `ref` brings back; null for none. */
  resume(session: SessionValue, ref: MediaRef): SessionValue | null;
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
 * Puts the items an `add` names in their queue as one block, leaving out any the index lacks. One
 * whose Play now brings back a queue put aside plays there, under the id it came with.
 */
function addAll(
  session: SessionValue,
  { refs, how, start }: Extract<Command, { type: 'add' }>,
  deps: CommandDeps,
): Applied {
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
  const resumed = how === 'now' && refs.length === 1 ? deps.resume(session, first.ref) : null;
  if (resumed !== null) {
    const wanted = first.expansion.entries.length === 1 ? first.itemId : undefined;
    const back = wanted === undefined ? resumed : renamed(resumed, { itemId: wanted });
    const { current, ...queue } = back.queues[back.active];
    const entries = [current, ...queued({ current, ...queue })]
      .filter((item): item is SessionItem => item !== null)
      .filter((item) => mediaRefKey(item.ref) === mediaRefKey(first.ref))
      .map(named);
    return { session: back, outcome: 'applied', entries };
  }

  // The one to start on, or the next one there is after it.
  const from = found.find(({ at }) => at >= (start ?? 0)) ?? found.at(-1)!;
  const before = found.slice(0, found.indexOf(from));
  const block = blockOf(found.map((f) => f.expansion));
  const ids = idsFor(
    session,
    found.flatMap(({ itemId, expansion: { entries } }) =>
      entries.map(() => (entries.length === 1 ? itemId : undefined)),
    ),
    deps,
  );
  const added = addEntries(session, block, how, deps, {
    ...(start === undefined
      ? {}
      : { start: before.reduce((sum, { expansion }) => sum + expansion.entries.length, 0) }),
    ids,
  });
  if (added === null) throw new Error('invariant: a block has entries');
  const entries = block.entries.map((entry, n) => named({ ...entry, itemId: ids[n]! }));
  return { session: added, outcome: 'applied', ...part, entries };
}

/**
 * Several items as one: songs together are still songs to their button, and anything with an album
 * among them is an album to it. Only a lone item is something to play from.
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
  };
}
