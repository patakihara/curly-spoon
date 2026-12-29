/**
 * What a command does to a session, live or sent once a player is back from offline: each is one of
 * the engine's changes, made as of when it happened. Pure like the engine, and one command at a time;
 * whoever applies a batch hands each the session the last one left, and knows which it has applied
 * before. A `position` or a `speed` is no change to what is queued, so neither is among them.
 */
import {
  type AddedOf,
  type AddedRef,
  type Command,
  type CommandReason,
  entryIds,
  groupId,
  type MediaRef,
  mediaRefKey,
  type QueueItem,
  type QueuePosition,
  type ShowSort,
} from '@auralis/schema';
import { type Tapped, tappedIn } from '../lists/play.js';
import type { QueueEntry, SessionItem, SessionValue } from '../store/listening.js';
import { bookPicked } from './autoplay.js';
import type { Came, Picked } from './bookmarks.js';
import {
  actionOf,
  addEntries,
  type AddDeps,
  clear,
  endGoing,
  enterDigest,
  type Expansion,
  goOnWith,
  idsFor,
  isTurn,
  jump,
  leaveDigest,
  move,
  playedOn,
  queued,
  queueFor,
  remove,
  renamed,
  sameEntry,
  seekTo,
  setRepeat,
  shuffle,
  started,
  step,
  switchTo,
} from './engine.js';

/** A command that changes what is queued or what plays. */
export type QueueCommand = Exclude<Command, { type: 'position' | 'speed' }>;

/** What a Play of one book or episode asks. */
export interface PlayDeps extends AddDeps {
  /** The session with the queue put aside that a Play now of `ref` brings back; null for none. */
  resume(session: SessionValue, ref: MediaRef): SessionValue | null;
  /** Where the person is in a book or an episode; null when nothing says, or its queue was stepped to it. */
  place(session: SessionValue, ref: MediaRef): QueuePosition | 'finished' | null;
  /** Which of the item's entries a place in it falls in, and the place kept within the item. */
  at(ref: MediaRef, ms: number): { index: number; ms: number };
}

export interface CommandDeps extends PlayDeps {
  /** The episode Play on a show plays, its page being as `page` says; null for one with none, or anything else. */
  episodeOf(session: SessionValue, ref: MediaRef, page: ShowPage): MediaRef | null;
  /** What a listen of the title `ref` plays, by its id or `new`; null for none. */
  listen(session: SessionValue, ref: MediaRef, listen: string): Picked | null;
  /**
   * What a list of the person's puts in a queue, from the one `tapped` when there is one, or the turn a mix
   * or a digest begins with; null for a list not theirs, one with nothing left to play, or one that no
   * longer holds what was tapped and nothing says where it was.
   */
  list(list: string, tapped: Tapped | undefined, session: SessionValue): Whole | Turn | null;
  /** Whether a radio of an episode or a show can be played. */
  hasSpokenRadio: boolean;
}

/** In which order the page of a show has its episodes. */
export type ShowPage = {
  sort?: ShowSort | undefined;
  /** What a random `sort` is made of; undefined from a player that does not say. */
  seed?: number | undefined;
};

/** A whole thing going in, which of its entries was tapped, and whether that was played before. */
export interface Whole {
  expansion: Expansion;
  start?: number | undefined;
  again?: boolean;
}

/** The entry a `mix` plays now, all that goes in of it: what follows is worked out as it plays. */
export interface Turn {
  mix: string;
  /** It is a digest's, which plays in a queue of its own. */
  isDigest: boolean;
  entry: QueueEntry;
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
  /** The page of the show it was played on. */
  page?: ShowPage;
  /** The digest an `add` plays anew. */
  digest?: string;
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
    case 'add': {
      const { shuffle: mixed } = command;
      return addAll(
        session,
        command,
        mixed === undefined ? then : { ...then, shuffled: () => mixed },
      );
    }
    case 'next':
      return applied(step(session, 'next', then));
    case 'back': {
      // The play it brings back goes under the command's own id, which its player knows.
      const ids = [command.id];
      return applied(step(session, 'back', { ...then, newId: () => ids.pop() ?? deps.newId() }));
    }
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
 * on, under the id it came with, and another chapter of that book is a seek (`seekTo`), unless it starts
 * over; else its chapters queued before give way to those played now. A book whose chapter plays as a mix's
 * turn plays whole from there. The show of an episode keeps the queue going, as one Play was pressed on its
 * `page` or elsewhere does, and a mix it takes the place of ends, but not in a queue brought back. Put next
 * or last, and playing now only as nothing else did, it takes the place of nothing. Played `anew`, it is
 * another play even of what its queue is on. `keeps` is as `addEntries` has it.
 */
function playFrom(
  session: SessionValue,
  { id, from, how }: Pick<Extract<Command, { type: 'add' }>, 'id' | 'from' | 'how'>,
  { ref, itemId }: AddedRef,
  expansion: Expansion,
  deps: PlayDeps,
  {
    page,
    came,
    anew = false,
    keeps = how !== 'now',
  }: { page: boolean; came: Came; anew?: boolean; keeps?: boolean },
): Applied {
  const mine = (item: SessionItem) => mediaRefKey(item.ref) === mediaRefKey(ref);
  const back = deps.resume(session, ref);
  const resumed = back ?? session;
  const mixStays = how !== 'now' || back !== null;
  const place = from === undefined ? deps.place(resumed, ref) : { ms: from, takenAt: deps.now() };
  const { current } = resumed.queues.spoken;
  const plays = current !== null && mine(current) ? indexIn(expansion, current) : -1;
  const isTurnOfMix = isTurn(resumed) && !resumed.queues.spoken.cleared;
  const on = anew || (expansion.kind === 'book' && !mixStays && isTurnOfMix) ? -1 : plays;
  const spot = place === null || place === 'finished' ? null : deps.at(ref, place.ms);
  const index = spot?.index ?? (place === 'finished' ? 0 : Math.max(0, plays));
  const wanted = expansion.entries.length === 1 ? itemId : undefined;

  const ids = idsOf(id, [{ itemId, expansion }]);

  let played: SessionValue;
  if (on !== -1 && place !== 'finished') {
    played = playedOn(switchTo(resumed, 'spoken', deps), expansion.entries, deps, ids);
    if (index !== on) played = seekTo(played, expansion.entries, index, deps, ids)!;
    else if (wanted !== undefined) played = renamed(played, { itemId: wanted });
  } else {
    const chapters = queued(resumed.queues.spoken).filter(
      (item) => mine(item) && item.chapter !== undefined,
    );
    const gone = chapters.map((item) => item.itemId);
    const line = remove(resumed, gone, deps) ?? resumed;
    const added = addEntries(line, expansion, 'now', deps, {
      start: index,
      within: true,
      ids,
      groupIds: (n) => groupId(id, n),
      keeps,
    });
    if (added === null) throw new Error('invariant: an item found has entries');
    played = added;
  }
  if (!mixStays) played = endGoing(played);
  if (expansion.from?.kind === 'show') {
    const show = { kind: 'show', ref: expansion.from.ref } as const;
    played = goOnWith(played, show, { page, keeps, mixStays });
  }
  const { spoken } = played.queues;
  // One a radio picked is the person's own from here on.
  if (how === 'now' && spoken.current?.radio) {
    const { radio: _radio, ...current } = spoken.current;
    spoken.current = current;
  }
  const position =
    spot === null ? spoken.position : { ms: spot.ms, takenAt: (place as QueuePosition).takenAt };
  return {
    session: { ...played, queues: { ...played.queues, spoken: { ...spoken, position } } },
    outcome: 'applied',
    entries: [spoken.current!, ...queued(spoken)]
      .filter((item) => mine(item) && (item === spoken.current || item.chapter !== undefined))
      .map(named),
    came,
  };
}

/**
 * The book or episode `ref` played by a player that names it alone and no command, as Play on its page has
 * it, but for what the queue played from, which stays behind it as nothing says otherwise. Its entries' ids
 * come from `id`. Null when the index does not hold it.
 */
export function playAlone(
  session: SessionValue,
  id: string,
  ref: MediaRef,
  deps: PlayDeps,
): SessionValue | null {
  const expansion = deps.expand(ref);
  if (expansion === null || expansion.entries.length === 0) return null;
  const how = { page: deps.resume(session, ref) === null, came: 'play', keeps: true } as const;
  return playFrom(session, { id, how: 'now' }, { ref }, expansion, deps, how).session;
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

const isSame = (a: MediaRef, b: MediaRef) => mediaRefKey(a) === mediaRefKey(b);

type Add = Extract<Command, { type: 'add' }>;

/**
 * What an `add` puts in: the items it names, or the thing it is `of`, whole or, as Play on one of its
 * entries, from there. An entry it no longer holds plays on its own when nothing says where it was.
 */
function addAll(session: SessionValue, command: Add, deps: CommandDeps): Applied {
  const { of, listen } = command;
  if (listen !== undefined) return addListen(session, command, listen, deps);
  if (of === undefined) return addNamed(session, command, deps);
  if (of.kind === 'radio') return playRadio(session, command, of.ref, deps);
  const [first] = command.refs;
  const tapped = of.ref !== undefined && first && isSame(first.ref, of.ref) ? undefined : first;
  const itself = of.ref === undefined ? [] : [{ ...first, ref: of.ref }];
  const refs = tapped === undefined ? itself : command.refs;
  if (of.kind === 'show') return addNamed(session, { ...command, refs }, deps, of);
  if (of.kind === 'book') return addNamed(session, { ...command, refs }, deps);
  if (tapped !== undefined) {
    const kind = deps.expand(tapped.ref)?.kind ?? 'episode';
    // Put next or last, it is a single thing, wherever it was tapped.
    if (actionOf(session, command.how, kind) !== 'now') return addNamed(session, command, deps);
  }
  const whole = wholeOf(session, of, tapped, deps);
  if (whole !== null && 'mix' in whole) return playMix(session, command, whole, tapped, deps);
  if (whole !== null) return addWhole(session, command, whole, tapped, deps);
  if (tapped === undefined) return { session, outcome: 'dropped', reason: 'not_found' };
  const alone = addNamed(session, command, deps);
  return alone.outcome === 'dropped' ? alone : { ...alone, reason: 'gone' };
}

/** Plays the book or show an `add` names in its listen `listen`, as Play on the title's page does. */
function addListen(
  session: SessionValue,
  command: Add,
  listen: string,
  deps: CommandDeps,
): Applied {
  const { ref, itemId } = command.refs[0]!;
  const picked = deps.listen(session, ref, listen);
  const expansion = picked && deps.expand(picked.ref);
  if (picked === null || expansion === null || expansion.entries.length === 0) {
    return { session, outcome: 'dropped', reason: 'not_found' };
  }
  const from = { ...command, from: picked.ms };
  const added = { ref: picked.ref, itemId };
  const came = { listen };
  return playFrom(session, from, added, expansion, deps, { page: true, came, anew: !picked.isOn });
}

/** The album or list an `add` is `of`, from the entry `tapped`; null for none that can go in so. */
function wholeOf(
  session: SessionValue,
  of: AddedOf,
  tapped: AddedRef | undefined,
  deps: CommandDeps,
): Whole | Turn | null {
  const at = tapped && { ref: tapped.ref, at: of.at };
  if (of.kind === 'list') return deps.list(of.list!, at, session);
  const album = deps.expand(of.ref!);
  if (album === null || album.kind !== 'album' || album.entries.length === 0) return null;
  if (at === undefined) return { expansion: album };
  const found = tappedIn(
    album.entries,
    at,
    (entry) => entry.ref,
    () => ({ ref: at.ref }),
  );
  return found && { expansion: { ...album, entries: [...found.things] }, start: found.index };
}

/**
 * Plays a mix, which keeps the spoken queue going from then on, as Play on a show's page has the show do. It
 * begins with `entry`, which plays on when it plays already, where the person is in it. A mix has no end, so
 * it goes in nowhere behind what plays: put next or last, it is not found. A digest does so in a queue of its
 * own (`enterDigest`).
 */
function playMix(
  session: SessionValue,
  command: Add,
  { mix, isDigest, entry }: Turn,
  tapped: AddedRef | undefined,
  deps: CommandDeps,
): Applied {
  const item = deps.expand(entry.ref);
  if (item === null) return { session, outcome: 'dropped', reason: 'not_found' };
  const { kind } = item;
  if (actionOf(session, command.how, kind) !== 'now') {
    return { session, outcome: 'dropped', reason: 'not_found' };
  }
  const own = isDigest ? enterDigest(session, mix, deps) : leaveDigest(session, deps);
  const keeps = command.how !== 'now';
  const { current } = own.queues.spoken;
  const isOn = current !== null && sameEntry(current, entry);
  const expansion: Expansion = { kind, entries: [entry], from: null };
  const ids = idsOf(command.id, [{ itemId: tapped?.itemId, expansion }]);
  const played = isOn
    ? switchTo(own, 'spoken', deps)
    : addEntries(own, expansion, 'now', deps, { ids, keeps, ofDigest: isDigest })!;
  const { spoken } = played.queues;
  if (spoken.position === null) {
    const place = deps.place(own, entry.ref);
    const spot = place === null || place === 'finished' ? null : deps.at(entry.ref, place.ms);
    // Before its chapter, or past it, that starts at its own start.
    if (spot !== null && spot.index === (entry.chapter ?? 0)) {
      spoken.position = { ms: spot.ms, takenAt: (place as QueuePosition).takenAt };
    }
  }
  const entries = [named(spoken.current!)];
  if (isDigest) {
    spoken.current!.list = mix;
    return { session: played, outcome: 'applied', entries, digest: mix };
  }
  return {
    session: goOnWith(played, { kind: 'list', list: mix }, { page: true, keeps }),
    outcome: 'applied',
    entries,
  };
}

/**
 * Plays the radio of `seed`, a song, an episode or a show: that song or episode, which plays on when its queue
 * is on it already, or what Play on the show plays, then the radio, which keeps that queue going from then
 * on, as `playMix` has a mix do. While music's whole queue repeated, nothing but that would follow, so repeat
 * goes off. An episode begins where the person is in it, in their own queue, never a digest's. Not
 * found for anything else, nor for an episode while the server has no such radio.
 */
function playRadio(
  session: SessionValue,
  command: Add,
  seed: MediaRef | undefined,
  deps: CommandDeps,
): Applied {
  const { id, how, refs } = command;
  const dropped: Applied = { session, outcome: 'dropped', reason: 'not_found' };
  if (seed === undefined || refs.some(({ ref }) => !isSame(ref, seed))) return dropped;
  const ofShow = deps.episodeOf(session, seed, {});
  const item = deps.expand(ofShow ?? seed);
  if (item?.kind === 'episode') return playSpokenRadio(session, command, seed, item, ofShow, deps);
  if (item?.kind !== 'track' || actionOf(session, how, 'track') !== 'now') return dropped;
  const own = session.repeat === 'queue' ? setRepeat(session, 'off', deps) : session;
  const keeps = how !== 'now';
  const { current } = own.queues.music;
  const isOn = current !== null && isSame(current.ref, seed);
  const ids = idsOf(id, [{ itemId: refs[0]?.itemId, expansion: item }]);
  const played = isOn
    ? switchTo(own, 'music', deps)
    : addEntries(own, item, 'now', deps, { ids, keeps })!;
  return {
    session: goOnWith(played, { kind: 'radio', ref: seed }, { page: true, keeps }),
    outcome: 'applied',
    entries: [named(played.queues.music.current!)],
  };
}

/** That of an episode, or of the show whose episode `ofShow` is. The episode is played as Play has it. */
function playSpokenRadio(
  session: SessionValue,
  { id, how, refs }: Add,
  seed: MediaRef,
  item: Expansion,
  ofShow: MediaRef | null,
  deps: CommandDeps,
): Applied {
  if (!deps.hasSpokenRadio || actionOf(session, how, 'episode') !== 'now') {
    return { session, outcome: 'dropped', reason: 'not_found' };
  }
  const own = leaveDigest(session, deps);
  const keeps = how !== 'now';
  const { ref } = item.entries[0]!;
  const { current: on } = own.queues.spoken;
  const isOn = on !== null && isSame(on.ref, ref);
  const ids = idsOf(id, [{ itemId: refs[0]?.itemId, expansion: item }]);
  const played = isOn
    ? switchTo(own, 'spoken', deps)
    : addEntries(own, item, 'now', deps, { ids, keeps })!;
  const { spoken } = played.queues;
  const { radio: _radio, ...current } = spoken.current!;
  const place = spoken.position === null ? deps.place(own, ref) : null;
  const position = place === null || place === 'finished' ? spoken.position : place;
  const queues = { ...played.queues, spoken: { ...spoken, current, position } };
  return {
    session: goOnWith({ ...played, queues }, { kind: 'radio', ref: seed }, { page: true, keeps }),
    outcome: 'applied',
    entries: [named(current)],
    came: ofShow === null ? 'play' : 'show',
  };
}

/** Whether the button `how`, which came out as `action`, is Play: put next or last, a thing only plays as nothing did. */
const isPlay = (how: Add['how'], action: Add['how']): boolean =>
  action === 'now' && how !== 'next' && how !== 'end';

/** Puts in an album or a list whole, or plays it from the entry `tapped`. */
function addWhole(
  session: SessionValue,
  command: Add,
  { expansion, again = false, ...whole }: Whole,
  tapped: AddedRef | undefined,
  deps: CommandDeps,
): Applied {
  const type = queueFor(expansion.kind);
  // A list of songs is to its button what an album is.
  const kind = type === 'music' ? 'album' : expansion.kind;
  const how = tapped === undefined ? actionOf(session, command.how, kind) : 'now';
  const wanted = idsOf(command.id, [{ expansion }]);
  const single = tapped !== undefined && deps.expand(tapped.ref)?.entries.length === 1;
  if (single && tapped.itemId !== undefined) wanted[whole.start!] = tapped.itemId;
  const ids = idsFor(session, wanted, deps);
  let { start } = whole;
  let position = again ? { ms: 0, takenAt: deps.now() } : null;
  const first = expansion.entries[start ?? 0]!;
  if (how === 'now' && first.chapter !== undefined && !again) {
    // A book goes on where the person is in it.
    const place = deps.place(session, first.ref);
    const spot = place === null ? null : deps.at(first.ref, place === 'finished' ? 0 : place.ms);
    if (spot !== null) {
      start = (start ?? 0) + spot.index;
      const takenAt = place === 'finished' ? deps.now() : place!.takenAt;
      position = { ms: spot.ms, takenAt };
    }
  }
  const added = addEntries(session, expansion, how, deps, {
    ...(start === undefined ? {} : { start }),
    within: true,
    ids,
    groupIds: (n) => groupId(command.id, n),
  });
  if (added === null) throw new Error('invariant: a whole thing has entries');
  const queue = added.queues[type];
  if (how === 'now' && position !== null) queue.position = position;
  const playing = how === 'now' ? queue.current!.itemId : null;
  return {
    session: isPlay(command.how, how) ? endGoing(added) : added,
    outcome: 'applied',
    entries: expansion.entries
      .map((entry, n) => named({ ...entry, itemId: ids[n]! }))
      .filter(({ itemId }, n) => itemId === playing || itemId !== wanted[n]),
    ...(how === 'now' ? { came: 'several' } : {}),
  };
}

/**
 * Puts the items an `add` names in their queue as one block, leaving out any the index lacks. A show on
 * its own played now is the episode its run goes on with. `of` is the show whose page it was played on.
 */
function addNamed(
  session: SessionValue,
  command: Add,
  deps: CommandDeps,
  of: AddedOf | null = null,
): Applied {
  const { how, start } = command;
  const [only] = command.refs;
  const page: ShowPage = of === null ? {} : { sort: of.sort, seed: of.seed };
  const plays =
    command.refs.length === 1 && actionOf(session, how, 'episode') === 'now'
      ? deps.episodeOf(session, only!.ref, page)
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
    const { from } = first.expansion;
    const onPage = of?.ref !== undefined && from?.kind === 'show' && isSame(from.ref, of.ref);
    const came = plays !== null ? 'show' : command.from === undefined ? 'play' : 'from';
    const played = playFrom(session, command, first, first.expansion, deps, {
      page: plays !== null || onPage,
      came,
    });
    return plays !== null || onPage ? { ...played, page } : played;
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
    groupIds: (n) => groupId(command.id, n),
  });
  if (added === null) throw new Error('invariant: a block has entries');
  const entries = block.entries.map((entry, n) => named({ ...entry, itemId: ids[n]! }));
  const now = actionOf(session, how, block.kind) === 'now';
  return {
    session: isPlay(how, now ? 'now' : how) ? endGoing(added) : added,
    outcome: 'applied',
    ...part,
    entries,
    ...(now ? { came: 'several' } : {}),
  };
}

/**
 * Several items as one: songs together are still songs to their button, and anything with an album
 * among them is an album to it. Songs together are one thing to play from, which has no name; an album
 * among them is its own, and the songs with it are single ones.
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
