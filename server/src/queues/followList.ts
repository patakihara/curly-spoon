/**
 * What an edit of a person's playlist does to the queues of one device that play from it, those put
 * aside included; nothing goes the other way. Pure, as the engine is.
 *
 * What came with the playlist (its group, wherever it waits) follows it:
 *
 * - What the playlist lost goes; the current item, or one paused behind something else, plays on.
 * - What it gained goes in after the entry it follows there, or first of the group where that one has
 *   played. In a shuffled group it goes anywhere, noting its place for when shuffle is off.
 * - A new order orders what is left; a shuffled group keeps its own, and takes that one once it is off.
 *   One a person moved stays where it was put, and a walk Back began stays as it is.
 * - What played, was passed over or was taken out by hand does not come back, and what a play of the list
 *   never queued, as the songs before the one it began on, is no gain.
 * - A group that repeats is a round: its entries go on from the one that plays, past the end of the list
 *   to its start, so what played, but is new to the list again, does come back.
 *
 * A group nothing plays or waits of is over, and gets nothing, nor does one in a cleared queue. A list holds
 * a song once.
 *
 * A mix or a digest is in no queue but as what keeps it going: its coming turns are to be worked out anew.
 */
import { indexAt, type MediaRef, mediaRefKey, type QueueItem } from '@auralis/schema';
import type {
  QueueEntry,
  QueueGroup,
  SessionItem,
  SessionQueue,
  SessionValue,
} from '../store/listeningSessions.js';
import {
  digestHolds,
  endDigest,
  type EngineDeps,
  isTakenOut,
  joinOn,
  keepOnly,
  repeats,
  settle,
  takeOut,
} from './engine.js';
import { entryOf, listsOf, queued } from '../store/queueEntries.js';

/** What `list` held, and what it holds now. */
export interface ListEdit {
  list: string;
  before: readonly MediaRef[];
  after: readonly MediaRef[];
}

export interface FollowDeps extends EngineDeps {
  /** Whether a play of the list would play this entry of it. */
  plays(ref: MediaRef): boolean;
}

/** A queue of the session with autoplay's picks: the music or spoken one, or one put aside, by the digest it is of. */
interface Held {
  queue: SessionQueue;
  picks: readonly QueueItem[];
  type: 'music' | 'spoken';
  digest: string | null;
  aside: boolean;
}

const heldBy = (s: SessionValue): Held[] => [
  ...(['music', 'spoken'] as const).map((type) => ({
    queue: s.queues[type],
    picks: s.autoplay[type]?.picks ?? [],
    type,
    digest: type === 'spoken' ? s.spokenDigest : null,
    aside: false,
  })),
  ...s.saved.map(({ owner, queue, autoplay }) => ({
    queue,
    picks: autoplay?.picks ?? [],
    type: 'spoken' as const,
    digest: owner,
    aside: true,
  })),
];

/** Whether `list`, a mix or a digest, keeps `queue` going. */
const goesBy = ({ going }: SessionQueue, list: string) =>
  going?.kind === 'list' && going.list === list;

/** Drops the turns worked out of the mix or digest `list`, wherever it keeps a queue going; false for nowhere. */
function dropTurns(s: SessionValue, list: string): boolean {
  const isLive = goesBy(s.queues.spoken, list);
  const saved = s.saved.filter(({ queue }) => goesBy(queue, list));
  if (isLive) s.autoplay.spoken = null;
  for (const held of saved) held.autoplay = null;
  return isLive || saved.length > 0;
}

const isOf = ({ from }: QueueGroup, list: string) => from?.kind === 'list' && from.list === list;
const holdsAny = (s: SessionValue, list: string) =>
  heldBy(s).some(
    ({ queue }) => goesBy(queue, list) || queue.groups.some((group) => isOf(group, list)),
  );

/** The session as the list's edit leaves it; null when nothing it holds changes. */
export function followList(
  session: SessionValue,
  edit: ListEdit,
  deps: FollowDeps,
): SessionValue | null {
  if (!holdsAny(session, edit.list)) return null;
  const s = structuredClone(session);
  let changed = dropTurns(s, edit.list);
  for (const held of heldBy(s)) {
    for (const group of held.queue.groups.filter((one) => isOf(one, edit.list))) {
      if (new Follower(s, held, group, edit, deps).follow()) changed = true;
    }
  }
  if (!changed) return null;
  settle(s);
  return s;
}

/**
 * The session once the list is deleted: what came with it stays queued where it stands, each a single
 * thing, its shuffle gone, and a mix keeps no queue going. A digest's queue is one no more (`endDigest`).
 * Null when it holds nothing of it.
 */
export function forgetList(
  session: SessionValue,
  list: string,
  deps: EngineDeps,
): SessionValue | null {
  const without = endDigest(session, list, deps);
  if (!holdsAny(without, list)) return without === session ? null : without;
  const s = structuredClone(without);
  dropTurns(s, list);
  for (const { queue } of heldBy(s)) {
    if (goesBy(queue, list)) queue.going = null;
    const gone = new Set(queue.groups.filter((group) => isOf(group, list)).map(({ id }) => id));
    for (const item of [queue.current, ...queued(queue)]) {
      if (item?.group === undefined || !gone.has(item.group)) continue;
      delete item.group;
      delete item.moved;
      delete item.place;
    }
    if (queue.context !== null && gone.has(queue.context.group)) {
      joinOn(queue.user, queue.context.items);
      queue.context = null;
    }
    queue.groups = queue.groups.filter(({ id }) => !gone.has(id));
  }
  return s;
}

const keyOf = (entry: QueueEntry) => mediaRefKey(entry.ref);
/** Where each of `refs` stands. */
const placesIn = (refs: readonly MediaRef[]) =>
  new Map(refs.map((ref, at) => [mediaRefKey(ref), at]));

/** One edit followed by one group of one queue, which it changes in place. */
class Follower {
  private readonly had: ReadonlyMap<string, number>;
  private readonly has: ReadonlyMap<string, number>;
  /**
   * The queue's lists as the playlist orders them: themselves, or of a shuffled group, what shuffle
   * moved in each, in the order it had.
   */
  private readonly ordered: SessionItem[][];
  private readonly lists: SessionItem[][];
  /** In a group that repeats, where in the list its round begins: after this place. */
  private readonly round: number | null;
  /** The last entry put in first of the group, or behind such a one. */
  private front: SessionItem | null = null;

  constructor(
    private readonly s: SessionValue,
    private readonly held: Held,
    private readonly group: QueueGroup,
    private readonly edit: ListEdit,
    private readonly deps: FollowDeps,
  ) {
    this.had = placesIn(edit.before);
    this.has = placesIn(edit.after);
    this.lists = listsOf(held.queue);
    this.ordered = group.shuffled
      ? this.lists.map((list) =>
          list
            .filter(({ place }) => place !== undefined)
            .sort((one, other) => one.place! - other.place!),
        )
      : this.lists;
    this.round = this.roundFrom();
  }

  /** True when it changed anything. */
  follow(): boolean {
    const { queue } = this.held;
    if (!this.isOwn(queue.current) && !queued(queue).some((item) => this.isOwn(item))) return false;
    const reordered = this.reorder();
    const added = !queue.cleared && this.add();
    if (this.group.shuffled && (reordered || added)) {
      for (const list of this.ordered) list.forEach((item, place) => (item.place = place));
    }
    const removed = this.remove();
    return reordered || added || removed;
  }

  private readonly isOwn = (item: SessionItem | null): item is SessionItem =>
    item?.group === this.group.id;

  /** Whether an entry waits its turn, being no part of a walk, and not paused as it played. */
  private readonly waits = (item: SessionItem): boolean =>
    this.isOwn(item) && item.walk === undefined && item.paused === undefined;

  /** Whether the edit takes this entry out. */
  private readonly goes = (item: SessionItem): boolean =>
    this.isOwn(item) &&
    item.paused === undefined &&
    this.had.has(keyOf(item)) &&
    !this.has.has(keyOf(item));

  /**
   * Where the round of a group that repeats begins, by what plays of it, else what came round last: its
   * place in the list now, or that of the nearest before it still there.
   */
  private roundFrom(): number | null {
    const { queue, type, aside } = this.held;
    const isPlayedFrom = this.s.queueStyle === 'youtube' || queue.context?.group === this.group.id;
    if (aside || !repeats(this.s, type) || !isPlayedFrom) return null;
    const items = queued(queue);
    const { current } = queue;
    const last =
      items.find((item) => this.isOwn(item) && item.walk === 0) ??
      (this.isOwn(current) && current.replayOf === undefined ? current : undefined) ??
      items.findLast((item) => this.isOwn(item) && item.again !== undefined);
    if (last === undefined) return null;
    const { before } = this.edit;
    for (let at = this.had.get(keyOf(last)) ?? -1; at >= 0; at -= 1) {
      const place = this.has.get(mediaRefKey(before[at]!));
      if (place !== undefined) return place;
    }
    return -1;
  }

  /** Puts what is left in the list's new order, in the places it holds. */
  private reorder(): boolean {
    const { before } = this.edit;
    const kept = before.flatMap((ref) => this.has.get(mediaRefKey(ref)) ?? []);
    if (kept.every((place, n) => n === 0 || place > kept[n - 1]!)) return false;
    const slots = this.ordered.flatMap((list) =>
      list.flatMap((item, at) =>
        this.waits(item) && !item.moved && this.has.has(keyOf(item)) ? [{ list, at }] : [],
      ),
    );
    const { length } = this.edit.after;
    const turn = (item: SessionItem) =>
      (this.has.get(keyOf(item))! - (this.round ?? -1) - 1 + length) % length;
    const items = slots.map(({ list, at }) => list[at]!);
    const inOrder = [...items].sort((one, other) => turn(one) - turn(other));
    if (inOrder.every((item, n) => item === items[n])) return false;
    // A place goes with where an entry stands, for when what is shuffled around it is put back.
    const places = items.map(({ place }) => place);
    slots.forEach(({ list, at }, n) => {
      const item = inOrder[n]!;
      delete item.place;
      if (places[n] !== undefined) item.place = places[n];
      list[at] = item;
    });
    return true;
  }

  /** Puts in what the list gained. */
  private add(): boolean {
    const { queue, picks, digest } = this.held;
    const { after } = this.edit;
    const own = queued(queue).filter(this.isOwn);
    const there = new Set([queue.current, ...own].filter(this.isOwn).map(keyOf));
    const over = new Set(
      this.s.history.filter(({ group }) => group === this.group.id).map((play) => keyOf(play)),
    );
    const begun = own.filter((item) => !this.waits(item)).map(keyOf);
    if (this.isOwn(queue.current)) begun.push(keyOf(queue.current));
    const started = new Set([...over, ...begun]);
    const waiting = new Map(
      this.ordered.flatMap((list) => list.filter(this.waits).map((item) => [keyOf(item), item])),
    );
    const beside = own.find(this.waits);
    let added = false;
    after.forEach((ref, at) => {
      const key = mediaRefKey(ref);
      if (this.had.has(key) || there.has(key) || isTakenOut(this.group, { ref })) return;
      if (this.round === null && over.has(key)) return;
      const [entry] = this.deps.plays(ref) ? (this.deps.expand(ref)?.entries ?? []) : [];
      if (entry === undefined) return;
      const item: SessionItem = {
        ...entryOf(entry),
        itemId: this.deps.newId(),
        group: this.group.id,
        ...(beside?.asked === undefined ? {} : { asked: beside.asked }),
        ...(beside?.called === undefined ? {} : { called: beside.called }),
        ...(beside?.addedAt === undefined ? {} : { addedAt: this.deps.now() }),
        ...(digest !== null && digestHolds(queue, picks, entry) ? { list: digest } : {}),
      };
      this.put(item, this.leading(at, waiting, started));
      waiting.set(key, item);
      there.add(key);
      added = true;
    });
    return added;
  }

  /** Puts `item` behind the entry that `leads` it, else first of the group. */
  private put(item: SessionItem, leading: SessionItem | null): void {
    const leads = leading ?? this.front;
    const [n, index] = leads === null ? this.first() : this.behind(leads);
    this.ordered[n]!.splice(index, 0, item);
    if (leads === this.front) this.front = item;
    if (!this.group.shuffled) return;
    const list = this.lists[n]!;
    const spots = list.flatMap((one, spot) => (this.waits(one) ? [spot] : []));
    const spot = Math.floor(this.deps.random() * (spots.length + 1));
    const last = spots.at(-1);
    list.splice(last === undefined ? this.open()[1] : (spots[spot] ?? last + 1), 0, item);
  }

  /**
   * The entry `waiting` that the list's `at`th goes behind: the nearest before it, in a round past the
   * start of the list to its end; a moved one only when there is no other. Null where one that is
   * `over`, played or playing, or none, is before it.
   */
  private leading(
    at: number,
    waiting: ReadonlyMap<string, SessionItem>,
    over: ReadonlySet<string>,
  ): SessionItem | null {
    const { after } = this.edit;
    let moved: SessionItem | null = null;
    const steps = this.round === null ? at : after.length - 1;
    for (let back = 1; back <= steps; back += 1) {
      const key = mediaRefKey(after[(at - back + after.length) % after.length]!);
      const item = waiting.get(key);
      if (item !== undefined && !item.moved) return item;
      if (item !== undefined) moved ??= item;
      else if (over.has(key)) break;
    }
    return moved;
  }

  private behind(item: SessionItem): [list: number, index: number] {
    const n = this.ordered.findIndex((list) => list.includes(item));
    return [n, this.ordered[n]!.indexOf(item) + 1];
  }

  /** Where the group's first waiting entry is, else where that would be. */
  private first(): [list: number, index: number] {
    for (const [n, list] of this.ordered.entries()) {
      const at = list.findIndex(this.waits);
      if (at !== -1) return [n, at];
    }
    // Shuffled, those waiting may be none that shuffle moved.
    const holding = this.lists.findIndex((list) => list.some(this.waits));
    if (holding !== -1) return [holding, 0];
    const [n, at] = this.open();
    return [n, this.group.shuffled ? 0 : at];
  }

  /**
   * Where the group goes on with none of it waiting: in what the queue plays from, else behind its
   * paused entry, else right after what plays, a walk and what was put next.
   */
  private open(): [list: number, index: number] {
    const { user, context } = this.held.queue;
    if (this.s.queueStyle !== 'youtube' && context?.group === this.group.id) return [1, 0];
    const paused = user.findIndex((item) => this.isOwn(item) && item.paused);
    if (paused !== -1) return [0, paused + 1];
    const walked = user.filter(({ walk }) => walk !== undefined).length;
    return [0, walked + indexAt(user.slice(walked), 'afterNext')];
  }

  /** Takes out what the list lost. */
  private remove(): boolean {
    const { queue, type, aside } = this.held;
    if (!queued(queue).some(this.goes)) return false;
    if (aside) keepOnly(queue, (item) => !this.goes(item));
    else takeOut(this.s, type, this.goes, this.deps);
    return true;
  }
}
