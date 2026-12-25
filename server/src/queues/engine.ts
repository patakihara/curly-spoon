/**
 * The queue engine: what each button does to one device's listening session. Every function is
 * pure: it takes a session value and answers a new one, leaving its input alone. What the index
 * knows of an item, autoplay's picks, new entry ids, chance and the clock are injected.
 *
 * A session has two queues, music and spoken (podcasts and books share it), and `active` names
 * the one the controls drive; starting one pauses the other with its current item kept. History is
 * append-only: Back
 * walks back through what played, Forward walks the queue, and nothing leaves a queue
 * unrecoverably.
 *
 * After its current item a queue plays three lists in turn: `user`, what plays right after; `context`,
 * what it plays from; and `line`, what is lined up. The session's queue style decides only which of
 * them an added item lands in (`placement` in the schema). A whole thing (an album, a list, a book)
 * goes in as a group its entries name; one reached becomes what the queue plays from, so nothing added
 * later lands inside it.
 *
 * What is put next in the paused queue plays when the current item ends, and that queue's paused item
 * right after it (`switchAfterCurrent`). What is put last there waits at that queue's end, `called`:
 * once the active queue has nothing left but autoplay, it comes to the front, the paused item right
 * behind, and the controls switch. A queue brought back before that plays it where it stands. A queue
 * that repeats never runs out, so it calls nothing over.
 *
 * An item enters history exactly once per time it is played, with the play it followed
 * (`after`); a current item carries that play too. Back walks history in play order, where each
 * play sits right after the play it came after, so an item played during a walk sits where it was
 * played: after the replay it followed, ahead of the plays Back had stepped over. History is never
 * rewritten, so a later play cannot move it. Back makes an earlier play current again as a
 * replay (`replayOf`), and the item it leaves joins the walk (`walk`) at the front of its queue.
 * Forward plays the walk before the rest of the queue, in queue order: across the two queues, the
 * one whose next walk entry Back stepped over last goes first. Ending a replay records nothing. A new play ends the walk in the queue it plays in: its
 * plays go back to history, never into the queue, so nothing plays after it that only a Back put
 * there: the item Back first left is recorded after the last play so far, and the new play follows
 * it. The switch, and a queue paused or put aside, end it leaving them queued.
 *
 * A jump is Next pressed until the entry named plays, with what it passes over recorded as `skipped`
 * instead of played. A skipped entry never played: it follows nothing, nothing follows it, and Back
 * and autoplay's place take no notice of it. What a walk holds keeps its own rules: a replay passed is
 * in history already, and the item Back first left did play, so it is recorded as played. An entry
 * Next does not reach (in the paused queue, or in this one while the other is to play next) is jumped
 * to within its own queue, which becomes active, as the switch makes it; so is one the paused queue
 * plays only once this one has run out, which leaves this one's rest queued.
 *
 * Shuffle reorders what follows music's current item, your queue and playing-from each within
 * itself and a walk left in front, and notes each entry's `place`. Off puts those entries back in
 * their order, in the slots they hold, so an entry added or moved meanwhile stays where it was put. While it is on,
 * an item of several entries played now or added at the end goes in shuffled, with places of its own;
 * put next, it keeps its order.
 * While music's whole queue repeats, each entry that ends, or is passed over, joins the end again,
 * under the same id with `again` counting its rounds, and autoplay never runs. A replay that ends joins
 * it too, unless what its first play put back is there still. Turned on late, repeat also puts back
 * what played since music's last Play now (`musicFrom`). Turning it off takes the `again` entries
 * out. Repeating one song is the player's to do and changes nothing here.
 *
 * A digest plays in a queue of its own, which stands in for the spoken queue (`spokenDigest`
 * names its digest): playing it puts the spoken queue aside, saved whole with its position and
 * autoplay picks, and nothing autoplays when it runs out. A saved queue comes back whole when it
 * is played again, and Play now of anything outside a digest's queue goes back to your own first.
 */
import {
  indexAt,
  type MediaRef,
  placement,
  type QueueItem,
  type QueueList,
  type QueueStyle,
  type QueueType,
  type RepeatMode,
} from '@auralis/schema';
import {
  emptyQueue,
  type GroupFrom,
  type QueueEntry,
  type QueueGroup,
  type SavedQueue,
  type SessionItem,
  type SessionQueue,
  type SessionValue,
} from '../store/listening.js';

/** What the index says an item is: a song, an album, a podcast episode or a book. */
export type ItemKind = 'track' | 'album' | 'episode' | 'book';

/** Play it now, put it next, or add it to the end of its queue. */
export type How = 'now' | 'next' | 'end';

/** An item as the index answers it: its kind, the entries it enters a queue as, in play order. */
export interface Expansion {
  kind: ItemKind;
  /** An album's tracks, a book's chapters, or the one track or episode. */
  entries: QueueEntry[];
  /** What playing it plays from: its album, its book, its list, an episode's show; null for none. */
  from: GroupFrom | null;
  /** Several items added as one: each of them, their entries together being `entries`. */
  parts?: readonly Expansion[];
}

/** Whether an item is a whole thing, whose entries go in as a group: an album, a book or a list. */
const isWhole = ({ kind, from }: Expansion): boolean =>
  from !== null && (from.kind === 'list' || kind === 'album' || kind === 'book');

export interface EngineDeps {
  /** The index lookup; null for an item the index does not hold. */
  expand(ref: MediaRef): Expansion | null;
  /**
   * Autoplay: what `queue` plays when it runs out, given the session so far (its history already
   * holds the item that just ended) and the entry that ended there, null when none did. Null stops
   * the queue. A pick with an id plays under it. It answers from what the session holds, so a step
   * never waits on an upstream.
   */
  autoplay(
    queue: QueueType,
    session: SessionValue,
    ended: QueueEntry | null,
  ): (QueueEntry & { itemId?: string }) | null;
  newId(): string;
  /** Chance, from 0 up to but not including 1, as `Math.random` gives it. */
  random(): number;
  /** Milliseconds since the epoch. */
  now(): number;
}

const MUSIC_KINDS: ReadonlySet<ItemKind> = new Set(['track', 'album']);
const QUEUES: readonly QueueType[] = ['music', 'spoken'];

/** The queue an item of this kind plays in. */
export const queueFor = (kind: ItemKind): QueueType => (MUSIC_KINDS.has(kind) ? 'music' : 'spoken');

/** The queue that is playing: the active one, when it has a current item. */
const playing = (s: SessionValue): QueueType | null =>
  s.queues[s.active].current === null ? null : s.active;

/**
 * What an item's button does. When nothing is playing, any item plays now. Otherwise a song
 * plays next and an album goes to the end, or either plays now while a podcast or book is
 * playing; an episode or a book plays next. (Tapping the item itself opens its page; that is not
 * an action here.)
 */
export function defaultAction(session: SessionValue, kind: ItemKind): How {
  const now = playing(session);
  // Sofia's rule: when nothing is playing, a default action starts playback.
  if (now === null) return 'now';
  if (queueFor(kind) === 'spoken') return 'next';
  if (now === 'spoken') return 'now';
  return kind === 'track' ? 'next' : 'end';
}

/** What adding an item comes out as: with nothing playing, any of them plays it now. */
export function actionOf(session: SessionValue, how: How | 'default', kind: ItemKind): How {
  if (playing(session) === null) return 'now';
  return how === 'default' ? defaultAction(session, kind) : how;
}

/**
 * Puts an item into its queue: `now` makes its first entry current and the queue active, with the
 * rest where the queue style plays it from; `next` and `end` put it where the style has Play next and
 * Play last; `default` is its button's action. Put next while the other queue plays, it plays once the
 * current item ends, and playback moves to its queue. Null when the index does not hold the item.
 */
export function add(
  session: SessionValue,
  ref: MediaRef,
  how: How | 'default',
  deps: EngineDeps,
): SessionValue | null {
  const expansion = deps.expand(ref);
  return expansion === null ? null : addEntries(session, expansion, how, deps);
}

/** How entries added at once differ from one item's. */
export interface Block {
  /**
   * Played now, the entry that becomes current, by its index; those before it are passed over, or
   * shuffled in with the rest while music is shuffled. Not given, the first, or shuffled any of them.
   */
  start?: number;
  /**
   * `start` was tapped inside the whole thing, as song 7 on its album's page is: those before it are
   * left out, neither played nor passed over; while music is shuffled they go in with the rest.
   */
  within?: boolean;
  /** The id of each entry, by its index, for those that come with one. */
  ids?: readonly (string | undefined)[];
  /**
   * Played now by a player moving on by itself: music plays on, so its repeat keeps what it played,
   * and nothing queued gives way.
   */
  goesOn?: boolean;
}

/**
 * The ids entries wanting `wanted`, in order, enter `session` under: each its own, unless it wants none
 * or another entry has it.
 */
export function idsFor(
  session: SessionValue,
  wanted: readonly (string | undefined)[],
  deps: EngineDeps,
): string[] {
  const held = heldIds(session);
  return wanted.map((id) => {
    const itemId = freeId(held, id, deps);
    held.add(itemId);
    return itemId;
  });
}

/**
 * Puts entries already expanded into their queue, as `add` does an item's: a list's entries, in
 * order, enter as one item. Null when there are none. An id given that an entry already has is
 * replaced with a new one.
 */
export function addEntries(
  session: SessionValue,
  expansion: Expansion,
  how: How | 'default',
  deps: EngineDeps,
  { start: startAt, within = false, ids = [], goesOn = false }: Block = {},
): SessionValue | null {
  if (expansion.entries.length === 0) return null;
  const s = structuredClone(session);
  const type = queueFor(expansion.kind);
  const queue = s.queues[type];
  const action = actionOf(session, how, expansion.kind);
  // An entry for an episode the digest playing holds, added in its queue, is the digest's too.
  const digest = type === 'spoken' ? s.spokenDigest : null;
  const own = idsFor(
    s,
    expansion.entries.map((_, n) => ids[n]),
    deps,
  );
  const parts = expansion.parts ?? [expansion];
  const groups: QueueGroup[] = [];
  const groupOf = parts.flatMap((part) => {
    const group = isWhole(part) ? { id: deps.newId(), from: part.from!, shuffled: false } : null;
    if (group !== null) groups.push(group);
    return part.entries.map(() => (group === null ? {} : { group: group.id }));
  });
  const asked: Pick<SessionItem, 'asked' | 'called'> =
    action === 'now'
      ? {}
      : action === 'next'
        ? { asked: 'next' }
        : { asked: 'last', ...(type === s.active ? {} : { called: true }) };
  const items = expansion.entries.map((e, n): SessionItem => ({
    ...e,
    itemId: own[n]!,
    ...groupOf[n],
    ...asked,
    ...(digest !== null && digestHolds(queue, e) ? { list: digest } : {}),
  }));

  const mixed = type === 'music' && s.shuffle && items.length > 1;

  if (action !== 'now') {
    queue.groups.push(...groups);
    const to = placement(s.queueStyle, action, parts.some(isWhole));
    if (action === 'next' && (type !== s.active || to.list === 'user')) putNext(s, type, items);
    else if (mixed && action === 'end') mixIn(listIn(queue, to.list), items, 'end', deps);
    else {
      const list = listIn(queue, to.list);
      list.splice(indexAt(list, to.at), 0, ...items);
    }
    return s;
  }

  // Decision (M2.lists): Play now of anything outside a digest's queue leaves the digest first,
  // keeping its queue, and plays in your own queue.
  const wanted = within ? expansion.entries.slice(startAt) : expansion.entries;
  if (type === 'spoken' && s.spokenDigest !== null && !holds(queue, wanted)) {
    const after = followed(s, s.queues[s.active].current);
    endWalk(s, deps, null);
    swapSpoken(s, null, after, deps);
  }
  // What played immediately before it: the item the controls leave, ended or paused.
  const left = s.queues[s.active].current;
  const ended = retire(s, type, deps);
  const after = type === s.active ? ended : followed(s, left);
  // The item Back first left, recorded as the walk ends, is what this play follows.
  const recorded = endWalk(s, deps, type);
  if (type === 'music' && !goesOn) s.musicFrom = nextSeq(s);
  const first = startAt ?? (mixed ? Math.floor(deps.random() * items.length) : 0);
  const at = Math.min(first, items.length - 1);
  const into = s.queues[type];
  const replaced = into.context?.group;
  notePlayingFrom(into, expansion.from, groups, items, goesOn, deps);
  start(into, items[at]!, recorded ?? after);
  const to = placement(s.queueStyle, 'now', isWhole(expansion));
  const list = listIn(into, to.list);
  if (to.replaces && !goesOn) {
    list.length = 0;
    // Its item that was paused, waiting behind what was put next there, goes with it.
    into.user = into.user.filter(({ group }) => group === undefined || group !== replaced);
  }
  if (mixed) mixIn(list, items.toSpliced(at, 1), 'front', deps);
  else list.unshift(...items.slice(at + 1));
  if (!mixed && !within) {
    for (const passed of items.slice(0, at)) record(s, type, passed, deps, { skipped: true });
  }
  s.active = type;
  if (s.switchAfterCurrent === type) s.switchAfterCurrent = null;
  uncall(into);
  return s;
}

/**
 * Notes what a play now plays `from`, and the `groups` its `items` came as. A single thing changes that
 * only once nothing of it is left. A player that moves on by itself to more of what the queue plays
 * from goes on in the same group.
 */
function notePlayingFrom(
  queue: SessionQueue,
  from: GroupFrom | null,
  groups: readonly QueueGroup[],
  items: readonly SessionItem[],
  goesOn: boolean,
  deps: EngineDeps,
): void {
  const { context } = queue;
  const left = context?.items ?? [];
  const [whole] = from === null ? [] : groups;
  if (whole !== undefined && goesOn && context !== null && sameFrom(context.from, whole.from)) {
    for (const item of items) item.group = context.group;
    return;
  }
  queue.groups.push(...groups);
  if (from === null || (whole === undefined && left.length > 0)) return;
  const group = whole ?? { id: deps.newId(), from, shuffled: false };
  if (whole === undefined) queue.groups.push(group);
  queue.context = { group: group.id, from, items: left };
}

const sameFrom = (a: GroupFrom, b: GroupFrom): boolean =>
  a.kind === 'list'
    ? b.kind === 'list' && a.list === b.list
    : b.kind === a.kind && a.ref.source === b.ref.source && a.ref.id === b.ref.id;

/**
 * Puts `items` next in `type`, right after what plays. In Auralis style they follow those put next
 * there before them.
 */
function putNext(s: SessionValue, type: QueueType, items: readonly SessionItem[]): void {
  const queue = s.queues[type];
  const inOrder = s.queueStyle === 'auralis';
  if (lowestWalk(s) !== null) {
    // Put next during a walk, it is a new item: it plays right after the current one, ahead
    // of the rest of the walk, and is recorded when it ends.
    const rest = queue.user.findIndex((i) => i.asked !== 'next' || i.walk === undefined);
    const before = inOrder ? queue.user.splice(0, rest === -1 ? queue.user.length : rest) : [];
    queue.user.unshift(...aheadOfWalk([...before, ...items], lowestWalk(s) ?? 0));
  } else if (type !== s.active) {
    // A block put next on the paused queue stays whole: that queue's paused current item
    // waits right after it, keeping its position.
    if (queue.current !== null) queue.user.unshift(parked(queue));
    const behind = inOrder && s.switchAfterCurrent === type;
    queue.user.splice(behind ? indexAt(queue.user, 'afterNext') : 0, 0, ...items);
    s.switchAfterCurrent = type;
  } else {
    const { at } = placement(s.queueStyle, 'next', false);
    queue.user.splice(indexAt(queue.user, at), 0, ...items);
  }
}

/**
 * Plays `digest` in its own queue: its episodes now, in its order, with `start` current, else
 * the episode its queue was left on while that is still one of them, else its first. That episode
 * keeps the position it was left at; the rest follow it in the digest's order. The spoken queue
 * it stands in for is put aside, saved under its owner, unless it is this digest's already. The
 * spoken queue becomes active; music pauses. Null when the digest has no episodes.
 */
export function enterDigest(
  session: SessionValue,
  digest: string,
  episodes: readonly QueueEntry[],
  startOn: QueueEntry | undefined,
  deps: EngineDeps,
): SessionValue | null {
  const s = structuredClone(session);
  const left: SessionQueue | undefined =
    s.spokenDigest === digest ? s.queues.spoken : s.saved.find((q) => q.owner === digest)?.queue;
  const was = left?.current ?? null;
  const first =
    startOn ?? (was !== null && episodes.some((e) => sameEntry(e, was)) ? was : episodes[0]);
  if (first === undefined) return null;
  const after = followed(s, s.queues[s.active].current);
  endWalk(s, deps, null);
  const same = was !== null && sameEntry(was, first);
  const current: SessionItem = {
    itemId: same ? was.itemId : deps.newId(),
    ref: first.ref,
    ...(first.chapter === undefined ? {} : { chapter: first.chapter }),
    ...(after === undefined ? {} : { after }),
    list: digest,
  };
  const queue: SessionQueue = {
    ...emptyQueue(),
    current,
    position: same ? (left?.position ?? null) : null,
    user: episodes
      .filter((e) => !sameEntry(e, first))
      .map((e): SessionItem => ({ ...entryOf(e), itemId: deps.newId(), list: digest })),
  };
  if (s.spokenDigest !== digest) putAside(s, deps);
  s.saved = s.saved.filter((q) => q.owner !== digest);
  s.queues.spoken = distinct(s, queue, deps);
  s.spokenDigest = digest;
  s.autoplay.spoken = null;
  s.active = 'spoken';
  if (s.switchAfterCurrent === 'spoken') s.switchAfterCurrent = null;
  return s;
}

/**
 * Brings back the spoken queue saved for `owner` (null: your own), whole, with its position and
 * autoplay pick, and makes it active; the spoken queue it replaces is put aside in its turn. A
 * walk Back started ends first. Unchanged when no queue is saved for `owner`.
 */
export function resumeSaved(
  session: SessionValue,
  owner: string | null,
  deps: EngineDeps,
): SessionValue {
  if (!session.saved.some((q) => q.owner === owner)) return session;
  const s = structuredClone(session);
  const after = followed(s, s.queues[s.active].current);
  endWalk(s, deps, null);
  swapSpoken(s, owner, after, deps);
  s.active = 'spoken';
  if (s.switchAfterCurrent === 'spoken') s.switchAfterCurrent = null;
  uncall(s.queues.spoken);
  return s;
}

/**
 * Next: the current item goes to history and the queue's next item plays, or the other queue's
 * when an item was put next there; a queue that runs out goes over to what was put last in the other,
 * else asks autoplay. After Back, next first
 * walks forward again through what Back stepped over, and what was put next meanwhile, in queue
 * order, to the item Back left.
 *
 * Back: the play that played immediately before the current one becomes current again, in its
 * own queue, which becomes active; the item it replaced joins the walk, first in line for
 * Forward. History keeps every play. With no earlier play, Back changes nothing.
 */
export function step(
  session: SessionValue,
  direction: 'next' | 'back',
  deps: EngineDeps,
): SessionValue {
  return direction === 'next' ? stepNext(session, deps) : stepBack(session, deps);
}

function stepNext(session: SessionValue, deps: EngineDeps): SessionValue {
  const s = structuredClone(session);
  const ended = s.queues[s.active].current;
  advance(s, deps, retire(s, s.active, deps), ended);
  return s;
}

/**
 * Plays what follows, once the active queue's current item `ended` and is gone, after play `after`.
 * True when what plays now had begun before: the item Back first left, or a paused current item.
 */
function advance(
  s: SessionValue,
  deps: EngineDeps,
  after: number | undefined,
  ended: QueueEntry | null,
): boolean {
  const walked = takeWalked(s);
  if (walked !== null) {
    land(s, walked.queue, walked.item, after);
    return firstLeft(walked.item);
  }
  const calling = callsOver(s);
  if (calling !== null) callOver(s.queues[calling]);
  const target = s.switchAfterCurrent ?? calling ?? s.active;
  s.switchAfterCurrent = null;
  return play(s, target, deps, after, target === s.active ? ended : null);
}

/** The queue a Next goes over to, once the current item is gone, for what was put last there; else null. */
function callsOver(s: SessionValue): QueueType | null {
  const other = s.active === 'music' ? 'spoken' : 'music';
  const runsOut =
    s.switchAfterCurrent === null &&
    lowestWalk(s) === null &&
    queued(s.queues[s.active]).length === 0 &&
    !repeats(s, s.active);
  return runsOut && queued(s.queues[other]).some(({ called }) => called) ? other : null;
}

/** Brings what waits to be called over to the front of `queue`, its paused item right behind. */
function callOver(queue: SessionQueue): void {
  const waiting = queued(queue).filter(({ called }) => called);
  if (queue.current !== null) queue.user.unshift(parked(queue));
  keepOnly(queue, ({ called }) => !called);
  // It stays where it is put, so shuffle has no place to take it back to.
  queue.user.unshift(...waiting.map(({ called: _called, place: _place, ...item }) => item));
}

/** Nothing in `queue` waits to be called over any more: it plays, each entry where it stands. */
function uncall(queue: SessionQueue): void {
  for (const item of queued(queue)) delete item.called;
}

/**
 * Jump: the entry `itemId` plays, and those a Next would have played on the way are passed over. It
 * may be queued, one of autoplay's picks once the queue has run out, or the paused queue's current
 * item, which resumes. Unchanged when it is what plays, unless its queue repeats and `again` says a
 * later round of it is meant; null when the session holds no such entry.
 */
export function jump(
  session: SessionValue,
  itemId: string,
  deps: EngineDeps,
  again?: number,
): SessionValue | null {
  if (session.queues[session.active].current?.itemId === itemId) {
    return comeRound(session, { itemId, again }, deps) ?? session;
  }
  const ahead = forwardTo(session, itemId, deps);
  if (ahead !== null) return ahead;
  for (const type of QUEUES) {
    if (session.queues[type].current?.itemId === itemId) return switchTo(session, type, deps);
    if (queued(session.queues[type]).some((item) => item.itemId === itemId)) {
      return jumpWithin(session, type, itemId, deps);
    }
  }
  return forwardTo(session, itemId, deps, { over: true });
}

/**
 * The session stepped on to `itemId`, passing over what comes before it; null out of Next's reach.
 * Unless `over`, that ends where this queue runs out with entries passed over and the other is called.
 */
function forwardTo(
  session: SessionValue,
  itemId: string,
  deps: EngineDeps,
  { over = false } = {},
): SessionValue | null {
  const s = structuredClone(session);
  let ended: SessionItem | null = s.queues[s.active].current;
  let after = retire(s, s.active, deps);
  const most = lineLength(session);
  for (let left = most; left > 0; left -= 1) {
    if (!over && left < most && callsOver(s) !== null) return null;
    const begun = advance(s, deps, after, ended);
    const queue = s.queues[s.active];
    if (queue.current === null) return null;
    if (queue.current.itemId === itemId) return s;
    ended = queue.current;
    clearCurrent(queue);
    after = passOver(s, s.active, ended, begun, deps, after);
  }
  return null;
}

/** Jumps to an entry of `type` within that queue alone, as `jump` says; any walk ends, left queued. */
function jumpWithin(
  session: SessionValue,
  type: QueueType,
  itemId: string,
  deps: EngineDeps,
): SessionValue {
  const s = structuredClone(session);
  const queue = s.queues[type];
  const paused = type === s.active ? null : s.queues[s.active].current;
  if (type !== s.active) {
    endWalk(s, deps, null);
    s.switchAfterCurrent = null;
    // One put last from the other queue comes over as it would have, ahead of the paused item.
    if (queued(queue).some((item) => item.itemId === itemId && item.called)) callOver(queue);
    uncall(queue);
  }
  const ended = retire(s, type, deps);
  let after = type === s.active ? ended : followed(s, paused);
  const line = queued(queue);
  const at = line.findIndex((item) => item.itemId === itemId);
  const target = line[at]!;
  const passed = line.slice(0, at);
  const from = listsOf(queue).find((list) => list.includes(target))!;
  const [inUser, inLine] = [from === queue.user, from === queue.line];
  const left = new Set(line.slice(0, at + 1));
  keepOnly(queue, (item) => !left.has(item));
  if (inUser) playFromUser(s, queue, target);
  if (inLine) playFromLined(queue, target);
  for (const item of passed) after = passOver(s, type, item, firstLeft(item), deps, after);
  endWalk(s, deps, null);
  s.active = type;
  start(queue, target, after);
  return s;
}

/**
 * Records an entry a jump passes over, already out of its queue, and answers the play the next one
 * follows. A replay is in history already, and one that had `begun` did play; any other is skipped.
 */
function passOver(
  s: SessionValue,
  type: QueueType,
  item: SessionItem,
  begun: boolean,
  deps: EngineDeps,
  after: number | undefined,
): number | undefined {
  if (item.replayOf !== undefined) return item.replayOf;
  if (begun) return record(s, type, item, deps, { after });
  record(s, type, item, deps, { skipped: true });
  return after;
}

/**
 * The player moved on by itself to `entry`: the session jumps to it, by its id, else to the first
 * in line that is the same item, of the round `again` names if there is one, else in the session
 * `elsewhere` finds it in, else it plays now, a book from that chapter on. It is under the
 * player's id from then on, so what the player says of it next finds it. Unchanged when it is what
 * plays, unless its queue repeats and `again` says it came round; null when it is not in line and
 * the index does not hold it.
 */
export function started(
  session: SessionValue,
  entry: QueueItem,
  deps: EngineDeps,
  elsewhere: (session: SessionValue) => SessionValue | null = () => null,
): SessionValue | null {
  const reached = reach(session, entry, deps);
  if (reached !== null) return reached;
  const found = elsewhere(session);
  if (found !== null) return started(found, entry, deps);
  const expansion = deps.expand(entry.ref);
  if (expansion === null) return null;
  const at = expansion.entries.findIndex((e) => sameEntry(e, entry));
  const line = queued(session.queues[queueFor(expansion.kind)]);
  const entries =
    at === -1
      ? [entryOf(entry)]
      : expansion.entries.slice(at).filter((e) => !line.some((item) => sameEntry(item, e)));
  return addEntries(session, { ...expansion, entries }, 'now', deps, {
    ids: [entry.itemId],
    goesOn: true,
  });
}

/** Whether `again` names a later round of what plays than the one playing. */
const isLaterRound = (s: SessionValue, again = 0): boolean => {
  const { current } = s.queues[s.active];
  return current !== null && repeats(s, s.active) && again > (current.again ?? 0);
};

/** The session gone on to what plays, come round again under `entry`'s id; null when it has not. */
function comeRound(
  session: SessionValue,
  entry: Pick<QueueItem, 'itemId' | 'again'>,
  deps: EngineDeps,
): SessionValue | null {
  if (!isLaterRound(session, entry.again)) return null;
  const next = forwardTo(session, session.queues[session.active].current!.itemId, deps);
  return next === null ? null : renamed(next, entry);
}

/** The session gone on to `entry` where it is in line, as `started` says; null when it is not. */
function reach(session: SessionValue, entry: QueueItem, deps: EngineDeps): SessionValue | null {
  const current = session.queues[session.active].current;
  if (current?.itemId === entry.itemId) return comeRound(session, entry, deps) ?? session;
  const known = jump(session, entry.itemId, deps);
  if (known !== null) return renamed(known, entry);
  const other = session.active === 'music' ? 'spoken' : 'music';
  const same = [
    isLaterRound(session, entry.again) ? null : current,
    ...queued(session.queues[session.active]),
    ...(session.autoplay[session.active]?.picks ?? []),
    session.queues[other].current,
    ...queued(session.queues[other]),
  ].filter((item): item is SessionItem => item !== null && sameEntry(item, entry));
  const ofItsRound = same.filter((item) => entry.again !== undefined && item.again === entry.again);
  for (const { itemId } of [...ofItsRound, ...same]) {
    const reached = jump(session, itemId, deps);
    if (reached !== null) return renamed(reached, entry);
  }
  return current !== null && sameEntry(current, entry) ? comeRound(session, entry, deps) : null;
}

/**
 * `session` with what plays under the id `itemId`, unless another entry has it, and at least as many
 * rounds on as `again` says.
 */
export function renamed(
  session: SessionValue,
  { itemId, again = 0 }: Pick<QueueItem, 'itemId' | 'again'>,
): SessionValue {
  const s = structuredClone(session);
  const { current } = s.queues[s.active];
  if (current === null) return session;
  if (!heldIds(session).has(itemId)) current.itemId = itemId;
  if (again > (current.again ?? 0) && repeats(s, s.active)) current.again = again;
  return s;
}

/**
 * Takes entries out of their queues, whichever list they are in; never a current item. A walk's item
 * Back first left did play, so it is recorded. Null when no queue holds any of them.
 */
export function remove(
  session: SessionValue,
  itemIds: readonly string[],
  deps: EngineDeps,
): SessionValue | null {
  const ids = new Set(itemIds);
  const s = structuredClone(session);
  if (!QUEUES.some((q) => queued(s.queues[q]).some((item) => ids.has(item.itemId)))) return null;
  for (const type of QUEUES) takeOut(s, type, (item) => ids.has(item.itemId), deps);
  return s;
}

/**
 * Empties what follows `type`'s current item, which stays: all three lists, and what it plays from,
 * so autoplay does not bring the same album back.
 */
export function clear(session: SessionValue, type: QueueType, deps: EngineDeps): SessionValue {
  const s = structuredClone(session);
  takeOut(s, type, () => true, deps);
  s.queues[type].context = null;
  return s;
}

/** Takes the entries `gone` names out of `type`, as `remove` and `clear` do. */
function takeOut(
  s: SessionValue,
  type: QueueType,
  gone: (item: SessionItem) => boolean,
  deps: EngineDeps,
): void {
  const queue = s.queues[type];
  const left = queued(queue).find((item) => firstLeft(item) && gone(item));
  const putNext = queue.user[0]?.asked === 'next';
  keepOnly(queue, (item) => !gone(item));
  if (left !== undefined) note(s, type, left, deps, { after: playedOrder(s).at(-1) });
  const empty = queue.current === null && queued(queue).length === 0;
  // With all that was put next there gone, only its paused item is left in front.
  const noneNext = putNext && queue.user[0]?.asked !== 'next';
  if ((empty || noneNext) && s.switchAfterCurrent === type) s.switchAfterCurrent = null;
}

/**
 * Moves an entry to right before another of its queue, or to that queue's end when `before` is
 * null. In a shuffled queue it stays there once shuffle is off. Null when its queue does not hold
 * both.
 */
export function move(
  session: SessionValue,
  itemId: string,
  before: string | null,
): SessionValue | null {
  const s = structuredClone(session);
  const queue = QUEUES.map((q) => s.queues[q]).find((q) =>
    queued(q).some((item) => item.itemId === itemId),
  );
  if (queue === undefined) return null;
  if (before === itemId) return session;
  if (before !== null && !queued(queue).some((item) => item.itemId === before)) return null;
  const lists = listsOf(queue);
  const from = lists.find((list) => list.some((item) => item.itemId === itemId))!;
  const [item] = from.splice(
    from.findIndex((i) => i.itemId === itemId),
    1,
  ) as [SessionItem];
  delete item.place;
  const into =
    before === null
      ? tail(queue)
      : lists.find((list) => list.some((other) => other.itemId === before))!;
  const at = before === null ? into.length : into.findIndex((other) => other.itemId === before);
  const whole = into === queue.user || into === from;
  into.splice(at, 0, whole ? item : { ...entryOf(item), ...idsOf(item) });
  return s;
}

/**
 * Music's shuffle, on or off, as the top of this file says. `order`, the ids in the order a player
 * that shuffled offline plays them, is taken instead of chance: the entries it leaves out follow, in
 * the order they had, and shuffled already, the queue is put back in order and shuffled so.
 */
export function shuffle(
  session: SessionValue,
  on: boolean,
  deps: EngineDeps,
  order?: readonly string[],
): SessionValue {
  if (on === session.shuffle && (!on || order === undefined)) return session;
  const s = structuredClone(session);
  const { music } = s.queues;
  for (const list of listsOf(music)) {
    // What is lined up keeps its order; an album added shuffled there has one to go back to.
    if (list === music.line && on) continue;
    if (s.shuffle) inPlace(list);
    if (on) outOfPlace(list, order, deps);
  }
  s.shuffle = on;
  return s;
}

/** Puts the entries shuffle moved back in their order, each in a slot one of them holds. */
function inPlace(list: SessionItem[]): void {
  const slots = list.flatMap((item, at) => (item.place === undefined ? [] : [at]));
  const moved = slots.map((at) => list[at]!).sort((a, b) => a.place! - b.place!);
  slots.forEach((at, n) => {
    const item = moved[n]!;
    delete item.place;
    list[at] = item;
  });
}

/** Shuffles `list` but for a walk's entries, noting each entry's place. */
function outOfPlace(
  list: SessionItem[],
  order: readonly string[] | undefined,
  deps: EngineDeps,
): void {
  const slots = list.flatMap((item, at) => (item.walk === undefined ? [at] : []));
  const entries = slots.map((at) => list[at]!);
  entries.forEach((item, place) => (item.place = place));
  if (order === undefined) byChance(entries, deps);
  else {
    const asked = new Map(order.map((itemId, at) => [itemId, at]));
    const place = (item: SessionItem) => asked.get(item.itemId) ?? order.length;
    entries.sort((a, b) => place(a) - place(b));
  }
  slots.forEach((at, n) => (list[at] = entries[n]!));
}

/** Puts `entries` in an order chance picks. */
function byChance(entries: SessionItem[], deps: EngineDeps): void {
  for (let at = entries.length - 1; at > 0; at -= 1) {
    const other = Math.floor(deps.random() * (at + 1));
    [entries[at], entries[other]] = [entries[other]!, entries[at]!];
  }
}

/**
 * Puts a block of entries, shuffled, at the front or the end of a shuffled list. Their places keep the
 * order they came in, ahead of or after every place the list has, so shuffle off restores it.
 */
function mixIn(
  list: SessionItem[],
  block: readonly SessionItem[],
  where: 'front' | 'end',
  deps: EngineDeps,
): void {
  const first = where === 'front' ? 0 : 1 + Math.max(-1, ...list.map((item) => item.place ?? -1));
  if (where === 'front') {
    for (const item of list) if (item.place !== undefined) item.place += block.length;
  }
  const entries = block.map((item, n) => ({ ...item, place: first + n }));
  byChance(entries, deps);
  list.splice(where === 'front' ? 0 : list.length, 0, ...entries);
}

/** Music's repeat, as the top of this file says. */
export function setRepeat(session: SessionValue, mode: RepeatMode, deps: EngineDeps): SessionValue {
  if (mode === session.repeat) return session;
  const s = structuredClone(session);
  const { music } = s.queues;
  if (s.repeat === 'queue') {
    keepOnly(music, (item) => item.again === undefined);
    delete music.current?.again;
  }
  s.repeat = mode;
  if (mode === 'queue') {
    const plays = s.history.filter((h) => h.queue === 'music' && h.seq >= s.musicFrom);
    const once = plays.filter((h, at) => plays.findIndex((other) => sameEntry(other, h)) === at);
    for (const h of once) joinAgain(music, { ...entryOf(h), itemId: deps.newId() });
  }
  return s;
}

function stepBack(session: SessionValue, deps: EngineDeps): SessionValue {
  const current = session.queues[session.active].current;
  const back =
    current?.replayOf === undefined
      ? followed(session, current)
      : before(session, current.replayOf);
  const earlier = session.history.find((h) => h.seq === back);
  if (earlier === undefined) return session;
  const s = structuredClone(session);
  const left = s.queues[s.active];
  if (left.current !== null) {
    const lowest = lowestWalk(s);
    // It waits for Forward, no longer only by repeat.
    const { again: _again, ...waiting } = parked(left);
    left.user.unshift({ ...waiting, walk: lowest === null ? 0 : lowest - 1 });
  }
  land(
    s,
    earlier.queue,
    {
      itemId: deps.newId(),
      ref: earlier.ref,
      ...(earlier.chapter === undefined ? {} : { chapter: earlier.chapter }),
      replayOf: earlier.seq,
    },
    undefined,
  );
  return s;
}

/**
 * The meta-queue switch: the controls drive `queue` from now on. The other queue is paused with
 * its current item kept; a queue with no current item starts on its next one, or on autoplay's
 * pick when it has none. A walk Back started ends here.
 */
export function switchTo(session: SessionValue, queue: QueueType, deps: EngineDeps): SessionValue {
  if (queue === session.active) return session;
  const s = structuredClone(session);
  const after = followed(s, s.queues[s.active].current);
  endWalk(s, deps, null);
  s.switchAfterCurrent = null;
  play(s, queue, deps, after, null);
  return s;
}

/**
 * The queue style, in both queues and those put aside. What was queued keeps its order, and only the
 * lists' borders move: a list the new style has none of joins the one before it, and Auralis style cuts
 * the whole in its three. What a queue plays from is kept for autoplay. The style it has already
 * changes nothing.
 */
export function setQueueStyle(session: SessionValue, style: QueueStyle): SessionValue {
  if (style === session.queueStyle) return session;
  const s = structuredClone(session);
  s.queueStyle = style;
  for (const queue of [...QUEUES.map((q) => s.queues[q]), ...s.saved.map((q) => q.queue)]) {
    if (style === 'auralis') {
      cut(queue);
      continue;
    }
    const line = queue.line.splice(0);
    joinOn(tail(queue), line);
    if (style === 'youtube') joinOn(queue.user, queue.context?.items.splice(0) ?? []);
  }
  return s;
}

/**
 * Cuts all a queue holds in Auralis style's three lists, around the unbroken stretch of the whole thing
 * its current item came with, else of the one it plays from: what is before that plays right after, what
 * is behind it is lined up. With none of either queued, all of it plays right after. A walk stays in
 * front.
 */
function cut(queue: SessionQueue): void {
  const all: SessionItem[] = [];
  for (const list of listsOf(queue)) joinOn(all, list.splice(0));
  const startOf = (group: string | undefined) =>
    group === undefined
      ? -1
      : all.findIndex((item) => item.walk === undefined && item.group === group);
  const at = [queue.current?.group, queue.context?.group].map(startOf).find((n) => n !== -1);
  queue.user = all;
  const group = queue.groups.find(({ id }) => at !== undefined && id === all[at]!.group);
  if (group === undefined) return;
  queue.line = all.splice(at!);
  queue.context = { group: group.id, from: group.from, items: stretchOf(queue.line, group.id) };
}

/** Takes the entries of `group` at the front of `list`, as far as they are unbroken, out of it. */
function stretchOf(list: SessionItem[], group: string): SessionItem[] {
  const other = list.findIndex((item) => item.group !== group);
  return list.splice(0, other === -1 ? list.length : other);
}

/** Puts `items` at the end of `list`; shuffled each within itself, the two keep their order then too. */
function joinOn(list: SessionItem[], items: readonly SessionItem[]): void {
  const places = 1 + Math.max(-1, ...list.map((item) => item.place ?? -1));
  for (const item of items) if (item.place !== undefined) item.place += places;
  list.push(...items);
}

/**
 * Ends `type`'s current item and answers its play: it goes to history, unless it is a replay
 * Back brought back, which is there already. (Replays are never recorded twice, however their
 * walk ends.) A play of an entry a digest's rule put in its queue names that digest. With no
 * current item, what it answers is the newest play.
 */
function retire(s: SessionValue, type: QueueType, deps: EngineDeps): number | undefined {
  const queue = s.queues[type];
  const item = queue.current;
  clearCurrent(queue);
  if (item === null) return followed(s, null);
  if (item.replayOf === undefined) return record(s, type, item, deps, { after: item.after });
  // What its first play put back may be there still, or where Forward leads.
  const there = queued(queue).some(
    (i) => sameEntry(i, item) && (i.again !== undefined || i.walk !== undefined),
  );
  if (repeats(s, type) && !there) joinAgain(queue, item);
  return item.replayOf;
}

/** What a play is recorded with: the play it followed, or that a jump passed it over. */
interface Noted {
  after?: number | undefined;
  skipped?: true;
}

/** The number the next play gets. */
const nextSeq = (s: SessionValue): number => (s.history.at(-1)?.seq ?? -1) + 1;

/** Adds `item` to history, and answers its play. */
function note(
  s: SessionValue,
  type: QueueType,
  item: SessionItem,
  deps: EngineDeps,
  { after, skipped }: Noted,
): number {
  const seq = nextSeq(s);
  s.history.push({
    seq,
    queue: type,
    ...entryOf(item),
    playedAt: deps.now(),
    ...(after === undefined ? {} : { after }),
    ...(item.list === undefined ? {} : { list: item.list }),
    ...(skipped === undefined ? {} : { skipped }),
  });
  return seq;
}

/** Adds `item`, which is out of its queue, to history; it joins the queue's end while that repeats. */
function record(
  s: SessionValue,
  type: QueueType,
  item: SessionItem,
  deps: EngineDeps,
  noted: Noted,
): number {
  const seq = note(s, type, item, deps, noted);
  if (repeats(s, type)) joinAgain(s.queues[type], item);
  return seq;
}

/** Whether `type` is music with its whole queue repeating. */
const repeats = (s: SessionValue, type: QueueType) => type === 'music' && s.repeat === 'queue';

/** Puts an entry that ended at its queue's end again, a round further on. */
function joinAgain(queue: SessionQueue, item: QueueItem): void {
  tail(queue).push({ ...entryOf(item), itemId: item.itemId, again: (item.again ?? 0) + 1 });
}

/** A queue's lists themselves, in the order they play; what it plays from only while there is one. */
export const listsOf = (queue: SessionQueue): SessionItem[][] => [
  queue.user,
  ...(queue.context === null ? [] : [queue.context.items]),
  queue.line,
];

/** One of a queue's lists by its name; with nothing to play from, its own list stands in. */
const listIn = (queue: SessionQueue, name: QueueList): SessionItem[] =>
  name === 'context' ? (queue.context?.items ?? queue.user) : queue[name];

/** Where a queue ends: in the last of its lists with entries left, else in your queue. */
const tail = (queue: SessionQueue): SessionItem[] =>
  listsOf(queue).findLast((list) => list.length > 0) ?? queue.user;

/** Every entry of a queue after its current item, in queue order. */
export const queued = (queue: SessionQueue): SessionItem[] => listsOf(queue).flat();

/** Takes every entry out of a queue's lists but those `keep` answers. */
function keepOnly(queue: SessionQueue, keep: (item: SessionItem) => boolean): void {
  queue.user = queue.user.filter(keep);
  if (queue.context !== null) queue.context.items = queue.context.items.filter(keep);
  queue.line = queue.line.filter(keep);
}

/** Takes a queue's next entry out of it; null when none is queued. */
function takeNext(s: SessionValue, queue: SessionQueue): SessionItem | null {
  const added = queue.user.shift();
  if (added !== undefined) {
    playFromUser(s, queue, added);
    return added;
  }
  const next = queue.context?.items.shift();
  if (next !== undefined) return next;
  const linedUp = queue.line.shift();
  if (linedUp === undefined) return null;
  playFromLined(queue, linedUp);
  return linedUp;
}

/**
 * `item`, taken out of the front of `user`, is reached: in Auralis style, when it came with a whole
 * thing put next from the other queue, the queue plays from that now, and all the queue held behind it
 * waits lined up.
 */
function playFromUser(s: SessionValue, queue: SessionQueue, item: SessionItem): void {
  if (s.queueStyle !== 'auralis' || item.group === queue.context?.group) return;
  const group = queue.groups.find(({ id }) => id === item.group);
  if (group === undefined) return;
  const items = stretchOf(queue.user, group.id);
  if (items.length === 0) return;
  const behind: SessionItem[] = [];
  for (const list of listsOf(queue)) joinOn(behind, list.splice(0));
  queue.line = behind;
  queue.context = { group: group.id, from: group.from, items };
}

/**
 * `item`, taken out of the front of what is lined up, is reached: when it came with a whole thing, the
 * queue plays from that now, and the rest of it that follows unbroken goes there. One nobody lined up
 * was paused for something put ahead of it: what stands between it and the rest of its own is right
 * after it again.
 */
function playFromLined(queue: SessionQueue, item: SessionItem): void {
  const group = queue.groups.find(({ id }) => id === item.group);
  if (group === undefined) return;
  const rest = queue.line.findIndex((i) => i.group === group.id);
  if (item.asked === undefined && rest !== -1) queue.user = queue.line.splice(0, rest);
  queue.context = { group: group.id, from: group.from, items: stretchOf(queue.line, group.id) };
}

/**
 * The most steps Next can take from `s` before it only repeats itself: every entry the session
 * holds, and autoplay's picks.
 */
export const lineLength = (s: SessionValue): number =>
  QUEUES.reduce(
    (sum, q) => sum + 1 + queued(s.queues[q]).length + (s.autoplay[q]?.picks.length ?? 0),
    0,
  );

/** The item Back first left: it was playing, and is not in history until it ends. */
const firstLeft = (item: SessionItem): boolean => item.walk === 0 && item.replayOf === undefined;

/**
 * The play that comes next after `item` stops being current without ending: the one it replays,
 * else, as it is no play yet, the one it followed. With no item, the newest play; never one skipped.
 */
function followed(s: SessionValue, item: SessionItem | null): number | undefined {
  if (item === null) return s.history.findLast((h) => h.skipped !== true)?.seq;
  return item.replayOf ?? item.after;
}

/**
 * The play that played immediately before `seq`. Each play went in right after the one it
 * followed, so laying them out in turn gives the order things actually played, items put next
 * during a walk included.
 */
function before(s: SessionValue, seq: number): number | undefined {
  const played = playedOrder(s);
  return played[played.indexOf(seq) - 1];
}

/** Every play's seq, in the order things actually played; what was skipped never did. */
function playedOrder(s: SessionValue): number[] {
  const played: number[] = [];
  for (const h of s.history) {
    if (h.skipped) continue;
    played.splice(h.after === undefined ? 0 : played.indexOf(h.after) + 1, 0, h.seq);
  }
  return played;
}

/**
 * Makes `type` active and plays it, following play `after`: its paused current item resumes,
 * else its next item, else autoplay's pick after the entry that `ended` there. The picks behind it
 * then follow it. True when what plays had begun before.
 */
function play(
  s: SessionValue,
  type: QueueType,
  deps: EngineDeps,
  after: number | undefined,
  ended: QueueEntry | null,
): boolean {
  const queue = s.queues[type];
  s.active = type;
  uncall(queue);
  if (queue.current !== null) {
    follow(queue.current, after);
    return true;
  }
  const next = takeNext(s, queue);
  if (next !== null) {
    start(queue, next, after);
    return firstLeft(next);
  }
  if (repeats(s, type)) return false;
  const picked = deps.autoplay(type, s, ended);
  if (picked === null) return false;
  const itemId = freeId(heldIds(s), picked.itemId, deps);
  start(queue, { ...entryOf(picked), itemId }, after);
  const picks = s.autoplay[type]?.picks ?? [];
  const at = picks.findIndex((pick) => pick.itemId === picked.itemId);
  if (at !== -1) {
    const rest = picks.slice(at + 1);
    // With none behind it, what follows is yet to be worked out.
    s.autoplay[type] = rest.length === 0 ? null : { after: entryOf(picked), picks: rest };
  }
  return false;
}

/**
 * Makes `item` current in `type`, which becomes active, following play `after`. A current item
 * that queue held while paused waits right after the walk's entries there, with its position.
 */
function land(s: SessionValue, type: QueueType, item: SessionItem, after: number | undefined) {
  const queue = s.queues[type];
  if (queue.current !== null) {
    const at = queue.user.findIndex((i) => i.walk === undefined);
    queue.user.splice(at === -1 ? queue.user.length : at, 0, parked(queue));
  }
  s.active = type;
  start(queue, item, after);
}

/** Makes an entry current, following play `after`, with the position it kept while it waited. */
function start(queue: SessionQueue, item: SessionItem, after: number | undefined): void {
  const current: SessionItem = { ...item };
  delete current.walk;
  delete current.place;
  delete current.position;
  // It waits no longer, nor does the rest of what it came with, so nothing put next lines up behind it.
  delete current.asked;
  for (const other of queued(queue)) {
    if (item.group !== undefined && other.group === item.group) delete other.asked;
  }
  follow(current, after);
  queue.current = current;
  queue.position = item.position ?? null;
}

/** Notes the play an item follows; a replay follows what its play followed, so it notes none. */
function follow(item: SessionItem, after: number | undefined): void {
  delete item.after;
  if (item.replayOf === undefined && after !== undefined) item.after = after;
}

/** Takes the current item out of its queue, carrying its position. */
function parked(queue: SessionQueue): SessionItem {
  const item: SessionItem = {
    ...queue.current!,
    ...(queue.position === null ? {} : { position: queue.position }),
  };
  delete item.after;
  clearCurrent(queue);
  return item;
}

function clearCurrent(queue: SessionQueue): void {
  queue.current = null;
  queue.position = null;
}

/** `items` as they play before a walk whose lowest place is `lowest`. */
export const aheadOfWalk = (items: readonly SessionItem[], lowest: number): SessionItem[] =>
  items.map((item, n) => ({ ...item, walk: lowest - items.length + n }));

/** The lowest walk place any entry holds, or null when no walk is under way. */
export function lowestWalk(s: SessionValue): number | null {
  const places = QUEUES.flatMap((q) => s.queues[q].user.flatMap((i) => i.walk ?? []));
  return places.length === 0 ? null : Math.min(...places);
}

/**
 * Takes the walk's next entry: a queue's first entry, when it is the walk's. Queue order decides
 * within a queue; across the two, the entry Back stepped over last (the lowest `walk`) goes first.
 */
function takeWalked(s: SessionValue): { queue: QueueType; item: SessionItem } | null {
  const heads = QUEUES.flatMap((queue) => {
    const walk = s.queues[queue].user[0]?.walk;
    return walk === undefined ? [] : [{ queue, walk }];
  });
  if (heads.length === 0) return null;
  const { queue } = heads.reduce((a, b) => (b.walk < a.walk ? b : a));
  return { queue, item: s.queues[queue].user.shift()! };
}

/**
 * Ends a walk. In `into`, the queue a new play plays in, its plays go back to history, not into
 * the queue: a replay Back stepped over is already there and leaves the queue, and the item Back
 * first left (walk place 0, never a replay) is recorded as played, after the last play so far, as
 * Play now records the item it leaves. What was put next during the walk stays queued. Every other
 * queue (all of them on the switch, or when a queue is put aside) keeps what its walk held, queued
 * as ordinary entries: starting one queue pauses the other, and a queue put aside is kept whole.
 * A replay that is current stays one. Answers the play it recorded, which the new play follows.
 */
function endWalk(s: SessionValue, deps: EngineDeps, into: QueueType | null): number | undefined {
  let left: SessionItem | undefined;
  for (const queue of QUEUES) {
    const q = s.queues[queue];
    q.user = q.user.filter((item) => {
      if (item.walk === undefined) return true;
      if (queue !== into) {
        delete item.walk;
        delete item.replayOf;
        return true;
      }
      if (item.replayOf !== undefined) return false;
      if (firstLeft(item)) {
        left = item;
        return false;
      }
      delete item.walk;
      return true;
    });
  }
  if (left === undefined || into === null) return undefined;
  return record(s, into, left, deps, { after: playedOrder(s).at(-1) });
}

const sameEntry = (a: QueueEntry, b: QueueEntry) =>
  a.ref.source === b.ref.source &&
  a.ref.id === b.ref.id &&
  (a.chapter ?? null) === (b.chapter ?? null);

const entryOf = (e: QueueEntry): QueueEntry => ({
  ref: e.ref,
  ...(e.chapter === undefined ? {} : { chapter: e.chapter }),
});

/** What an entry is known by, and how often repeat put it back. */
const idsOf = ({ itemId, again }: SessionItem) => ({
  itemId,
  ...(again === undefined ? {} : { again }),
});

/** Every entry id the session holds, in its queues and those put aside. */
const heldIds = (s: SessionValue): Set<string> =>
  new Set(
    [s.queues.music, s.queues.spoken, ...s.saved.map((q) => q.queue)].flatMap((queue) =>
      [queue.current, ...queued(queue)].flatMap((item) => (item === null ? [] : [item.itemId])),
    ),
  );

/** `wanted`, unless an entry holds it already or none is wanted: then a new id. */
const freeId = (held: ReadonlySet<string>, wanted: string | undefined, deps: EngineDeps): string =>
  wanted === undefined || held.has(wanted) ? deps.newId() : wanted;

/** Whether `queue` holds `entry` as one its digest's rule put there. */
const digestHolds = (queue: SessionQueue, entry: QueueEntry): boolean =>
  [queue.current, ...queued(queue)].some(
    (item) => item !== null && item.list !== undefined && sameEntry(item, entry),
  );

/** Whether `queue` holds any of `entries`: as its current item, or queued after it. */
const holds = (queue: SessionQueue, entries: readonly QueueEntry[]): boolean =>
  [queue.current, ...queued(queue)].some(
    (item) => item !== null && entries.some((e) => sameEntry(e, item)),
  );

/** Saves the spoken queue under its owner, whole, replacing what that owner had saved. */
function putAside(s: SessionValue, deps: EngineDeps): void {
  const owner = s.spokenDigest;
  const queue = structuredClone(s.queues.spoken);
  if (queue.current !== null) delete queue.current.after;
  const saved: SavedQueue = { owner, queue, autoplay: s.autoplay.spoken, savedAt: deps.now() };
  s.saved = [...s.saved.filter((q) => q.owner !== owner), saved];
}

/**
 * Puts the spoken queue aside and brings back `owner`'s saved queue in its place, or an empty one
 * when it has none; its current item follows play `after`.
 */
function swapSpoken(
  s: SessionValue,
  owner: string | null,
  after: number | undefined,
  deps: EngineDeps,
): void {
  const back = s.saved.find((q) => q.owner === owner);
  putAside(s, deps);
  s.saved = s.saved.filter((q) => q.owner !== owner);
  const queue = back?.queue ?? emptyQueue();
  if (queue.current !== null) follow(queue.current, after);
  s.queues.spoken = distinct(s, queue, deps);
  s.spokenDigest = owner;
  s.autoplay.spoken = back?.autoplay ?? null;
}

/**
 * `queue` with every entry id its own: an entry whose id the music queue, or an entry before it,
 * already holds is given a new one, so a queue brought back never clashes.
 */
function distinct(s: SessionValue, queue: SessionQueue, deps: EngineDeps): SessionQueue {
  const music = s.queues.music;
  const seen = new Set(
    [music.current, ...queued(music)].flatMap((i) => (i === null ? [] : [i.itemId])),
  );
  const own = <T extends QueueItem>(item: T): T => {
    const id = seen.has(item.itemId) ? deps.newId() : item.itemId;
    seen.add(id);
    return { ...item, itemId: id };
  };
  return {
    ...queue,
    current: queue.current === null ? null : own(queue.current),
    user: queue.user.map(own),
    context:
      queue.context === null ? null : { ...queue.context, items: queue.context.items.map(own) },
    line: queue.line.map(own),
  };
}
