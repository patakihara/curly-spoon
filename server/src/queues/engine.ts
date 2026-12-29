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
 * later lands inside it. Several loose songs or episodes added at once are a whole thing with no name.
 *
 * Play on a whole thing makes it what the queue plays from. In Auralis and in YouTube Music style it
 * takes the place of what that was: the unplayed rest of it goes, what a person added stays. In Spotify
 * style the old rest plays after the new one. In YouTube Music style, whose one list holds all, an album
 * put next or last was played from too once it is reached. An episode played from its show's page counts
 * as a whole thing in this, though no more than the one episode goes in (`goOnWith`).
 *
 * What of the spoken queue a play cuts short in the middle is not lost: a chapter, or an episode of a list,
 * goes back to the front of the rest of what it came with, at its position, as long as that rest stays
 * queued. That it was heard so far is in history all the same, and Back to it takes it up where it was left.
 * Where the rest gives way it goes too, and its run keeps the place (`runs.ts`). One as good as over does not
 * come back, nor does anything a jump leaves, nor a song.
 *
 * To another chapter of the book its queue is on is a seek, not a play (`seekTo`): what was put next stays
 * right after what plays.
 *
 * What is put next in the paused queue plays when the current item ends, and that queue's paused item
 * right after it (`switchAfterCurrent`). What is put last there waits at that queue's end, `called`:
 * once the active queue has nothing left but autoplay, it comes to the front, the paused item right
 * behind, and the controls switch. A queue brought back before that plays it where it stands. A queue
 * that repeats never runs out, so it calls nothing over.
 *
 * A radio keeps its queue going as a mix does the spoken one, in every style: that of a song music, that of an
 * episode or a show the spoken queue. What it plays are autoplay's picks.
 *
 * Clear leaves a queue its current item alone (`cleared`): nothing follows that by itself, be it autoplay's, a
 * mix's, a radio's, repeat's or what was to play in the other queue, until something is played or added
 * there. A seek, a step and the switch add nothing.
 *
 * An item enters history exactly once per time it is played, with the play it followed
 * (`after`); a current item carries that play too. Back walks history in play order, where each
 * play sits right after the play it came after, so an item played during a walk sits where it was
 * played: after the replay it followed, ahead of the plays Back had stepped over. History is never
 * rewritten, so a later play cannot move it. Back makes an earlier play current again as a
 * replay (`replayOf`), and the item it leaves joins the walk (`walk`) at the front of its queue.
 * Forward plays the walk before the rest of the queue, in queue order: across the two queues, the
 * one whose next walk entry Back stepped over last goes first. Ending a replay records nothing. A new
 * play ends the walk in the queue it plays in: its plays go back to history, never into the queue, so
 * nothing plays after it that only a Back put there: the item Back first left is recorded after the
 * last play so far, and the new play follows it. The switch, and a queue paused or put aside, end it leaving them queued.
 *
 * A jump is Next pressed until the entry named plays, with what it passes over recorded as `skipped`
 * instead of played. A skipped entry never played: it follows nothing, nothing follows it, and Back
 * and autoplay's place take no notice of it. What a walk holds keeps its own rules: a replay passed is
 * in history already, and the item Back first left did play, so it is recorded as played. An entry
 * Next does not reach (in the paused queue, or in this one while the other is to play next) is jumped
 * to within its own queue, which becomes active, as the switch makes it; so is one the paused queue
 * plays only once this one has run out, which leaves this one's rest queued.
 *
 * Shuffle belongs to each album and each list, as the person keeps it (`shuffled` in the deps), and a
 * group is shuffled from the moment it goes in, however it is put there: what plays next is the same on
 * every read. The switch is that of what music plays from, else the session's own. Loose songs added at
 * once have that one too: played or added at the end, they go in shuffled while it is on; put next, and
 * in Auralis style added at the end, they keep their order. On, it reorders what follows music's current
 * item, a walk left in front, and notes each entry's `place`; off puts those back in their order, in the
 * slots they hold, so an entry added or moved meanwhile stays where it was put. In YouTube Music and Spotify style it takes all of your queue and of playing-from, each within
 * itself. In Auralis style it takes what music plays from alone, what a person added keeping its order.
 *
 * Repeat brings back what music plays from, never autoplay, nor what is lined up or called over: each
 * entry that ends, or is passed over, joins the rest of it again, under the same id with `again`
 * counting its rounds, and what was added plays once in between. In YouTube Music style the one list is
 * what it plays from; with nothing to play from it is what your queue holds. A replay that ends joins it
 * too, unless what its first play put back is there still, or a person took it out. Turned on late,
 * repeat also puts back what played of it (by the play's `group`, else since `musicFrom`). Turning it off
 * takes the `again` entries out. Repeating one song is the player's to do and changes nothing here. A
 * song its list no longer holds (`listed` in the deps) plays on, and does not come round.
 *
 * A digest plays in a queue of its own, which stands in for the spoken queue (`spokenDigest`
 * names its digest): playing it puts the spoken queue aside, saved whole with its position and
 * autoplay picks. The digest keeps its queue going as a mix does, its coming episodes being autoplay's
 * picks, and nothing else plays once those run out. What plays as the digest's names it (`list`). A saved
 * queue comes back whole when it is played again, and Play now of anything that is neither in a digest's
 * queue nor one of its picks goes back to your own first.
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
  type Going,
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
  /** What it is: its album, its book, its list, an episode's show; null for a song, or several items. */
  from: GroupFrom | null;
  /** Several items added as one: each of them, their entries together being `entries`. */
  parts?: readonly Expansion[];
}

/**
 * Whether an item is a whole thing, whose entries go in as a group: an album, a book, a list, or several
 * loose songs or episodes. With a whole thing among them, several items are each their own.
 */
const isWhole = ({ kind, entries, from, parts = [] }: Expansion): boolean =>
  from === null
    ? entries.length > 1 && !parts.some(isWhole)
    : from.kind === 'list' || kind === 'album' || kind === 'book';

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
  /** Whether `ms` into its item an entry is as good as over; not given, it never is. */
  isOver?(entry: QueueEntry, ms: number): boolean;
  /** Whether a person's list holds a song still; not given, it does. */
  listed?(list: string, ref: MediaRef): boolean;
  newId(): string;
  /** Chance, from 0 up to but not including 1, as `Math.random` gives it. */
  random(): number;
  /** Milliseconds since the epoch. */
  now(): number;
}

/** What adding needs besides. */
export interface AddDeps extends EngineDeps {
  /** Whether the person keeps this album or list shuffled. */
  shuffled(from: GroupFrom): boolean;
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
  deps: AddDeps,
  block: Block = {},
): SessionValue | null {
  const expansion = deps.expand(ref);
  return expansion === null ? null : addEntries(session, expansion, how, deps, block);
}

/** How entries added at once differ from one item's. */
export interface Block {
  /**
   * Played now, the entry that becomes current, by its index; those before it are passed over, or
   * shuffled in with the rest of what it came with. Not given, the first, or shuffled any of them.
   */
  start?: number;
  /**
   * `start` was tapped inside the whole thing, as song 7 on its album's page is: those before it are
   * left out, neither played nor passed over; shuffled, they go in with the rest.
   */
  within?: boolean;
  /** The id of each entry, by its index, for those that come with one. */
  ids?: readonly (string | undefined)[];
  /** The id of the `n`th whole thing among them, from 0; also that of what a single one plays from. */
  groupIds?: (n: number) => string;
  /**
   * Played now by a player moving on by itself: music plays on, so its repeat keeps what it played,
   * and nothing queued gives way.
   */
  goesOn?: boolean;
  /**
   * Played now by a player that says nothing of the list it plays: in YouTube Music style, what the queue
   * played from stays behind it.
   */
  keeps?: boolean;
  /** They play as the digest's whose queue plays, which goes on. */
  ofDigest?: boolean;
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
  deps: AddDeps,
  {
    start: startAt,
    within = false,
    ids = [],
    groupIds,
    goesOn,
    keeps,
    ofDigest = false,
  }: Block = {},
): SessionValue | null {
  if (expansion.entries.length === 0) return null;
  const s = structuredClone(session);
  const type = queueFor(expansion.kind);
  const queue = s.queues[type];
  const action = actionOf(session, how, expansion.kind);
  // An entry for an episode the digest playing holds, or is to play, added in its queue, is the digest's too.
  const digest = type === 'spoken' ? s.spokenDigest : null;
  const { picks = [] } = s.autoplay[type] ?? {};
  const own = idsFor(
    s,
    expansion.entries.map((_, n) => ids[n]),
    deps,
  );
  const whole = isWhole(expansion);
  const parts = whole ? [expansion] : (expansion.parts ?? [expansion]);
  const groups: QueueGroup[] = [];
  const nextGroup = (): string => {
    const id = groupIds?.(groups.length);
    return id === undefined || queue.groups.some((group) => group.id === id) ? deps.newId() : id;
  };
  const groupOf = parts.map((part) => {
    if (!isWhole(part)) return undefined;
    const { from } = part;
    const mixed = from === null ? isLooseShuffled(s, action) : deps.shuffled(from);
    const group = { id: nextGroup(), from, shuffled: type === 'music' && mixed };
    groups.push(group);
    return group;
  });
  if (action !== 'now') goesOnAgain(queue);
  const home = walkHome(s);
  const asked: Pick<SessionItem, 'asked' | 'called'> =
    action === 'now'
      ? {}
      : action === 'next'
        ? { asked: 'next' }
        : {
            asked: 'last',
            ...(type === s.active && (home ?? type) === type ? {} : { called: true }),
          };
  const added = expansion.kind === 'episode' ? { addedAt: deps.now() } : {};
  const items = expansion.entries.map((e, n): SessionItem => ({
    ...e,
    itemId: own[n]!,
    ...asked,
    ...added,
    ...(digest !== null && (ofDigest || digestHolds(queue, picks, e)) ? { list: digest } : {}),
  }));
  let from = 0;
  const things = parts.map(({ entries }, n): Thing => {
    const group = groupOf[n];
    const its = items.slice(from, (from += entries.length));
    if (group !== undefined) for (const item of its) item.group = group.id;
    return { items: its, mixed: group?.shuffled ?? false };
  });

  if (action !== 'now') {
    queue.groups.push(...groups);
    const to = placement(s.queueStyle, action, groups.length > 0);
    const laid = laidOut(things, deps);
    if (action === 'next' && (type !== s.active || to.list === 'user')) putNext(s, type, laid);
    else {
      const list = listIn(queue, to.list);
      putIn(list, indexAt(list, to.at), laid);
    }
    return s;
  }

  // Decision (M2.lists): Play now of anything outside a digest's queue leaves the digest first,
  // keeping its queue, and plays in your own queue.
  const wanted = within ? expansion.entries.slice(startAt) : expansion.entries;
  if (digest !== null && !ofDigest && !holds(queue, picks, wanted)) leaveDigestOn(s, deps);
  const plays = queue.current?.group;
  const cutShort = type === 'spoken' && !goesOn ? cutShortIn(s.queues.spoken, deps) : [];
  // What played immediately before it: the item the controls leave, ended or paused.
  const left = s.queues[s.active].current;
  const ended = retire(s, type, deps);
  const after = type === s.active ? ended : followed(s, left);
  // The item Back first left, recorded as the walk ends, is what this play follows.
  const recorded = endWalk(s, deps, type);
  if (type === 'music' && !goesOn) s.musicFrom = nextSeq(s);
  const into = s.queues[type];
  if (!goesOn) goesOnAgain(into);
  const to = placement(s.queueStyle, 'now', whole);
  // In YouTube Music style only a Play that says all it plays does: not one put next or last, playing now
  // as nothing else did.
  const stays = goesOn || (s.queueStyle === 'youtube' && (keeps || how !== 'now'));
  const replaces = to.replaces && !stays;
  if (replaces || (to.list === 'context' && !goesOn)) {
    // What only repeat brought back there is no part of what plays now.
    into.user = into.user.filter(({ again }) => again === undefined);
  }
  if (replaces) giveWay(into, playedFrom(s.queueStyle, into, plays));
  comeBack(into, cutShort);
  notePlayingFrom(into, expansion.from, groups, whole, items, goesOn === true, nextGroup);

  const tapped = startAt === undefined ? null : items[Math.min(startAt, items.length - 1)]!;
  const on = tapped === null ? 0 : things.findIndex((thing) => thing.items.includes(tapped));
  const { items: its, mixed } = things[on]!;
  const at =
    tapped !== null ? its.indexOf(tapped) : mixed ? Math.floor(deps.random() * its.length) : 0;
  start(into, its[at]!, recorded ?? after);
  const rest = [
    { items: mixed ? its.toSpliced(at, 1) : its.slice(at + 1), mixed },
    ...things.slice(on + 1),
  ];
  putIn(listIn(into, to.list), 0, laidOut(rest, deps));
  if (!within) {
    const before = [...things.slice(0, on).flatMap((thing) => thing.items)];
    if (!mixed) before.push(...its.slice(0, at));
    for (const passed of before) record(s, type, passed, deps, { skipped: true });
  }
  s.active = type;
  if (s.switchAfterCurrent === type) s.switchAfterCurrent = null;
  uncall(into);
  return s;
}

/** Something is played or added in `queue`: cleared, it goes on as any other, without what kept it going. */
function goesOnAgain(queue: SessionQueue): void {
  if (!queue.cleared) return;
  delete queue.cleared;
  queue.going = null;
}

/**
 * `session` once what the spoken queue is on is played there. After Clear, the rest of its book, all of
 * whose chapters are `chapters`, is queued again, each with that of `ids` at its place.
 */
export function playedOn(
  session: SessionValue,
  chapters: readonly QueueEntry[],
  deps: EngineDeps,
  ids: readonly (string | undefined)[] = [],
): SessionValue {
  if (!session.queues.spoken.cleared) return session;
  const s = structuredClone(session);
  const { current } = s.queues.spoken;
  goesOnAgain(s.queues.spoken);
  if (current?.chapter === undefined) return s;
  const on = chapters.findIndex((chapter) => sameEntry(chapter, current));
  if (on !== -1) queueRest(s, current, chapters, on, deps, ids);
  return s;
}

/** Whether `one` came with the same thing as `item`: its group, its digest, or the book it is a chapter of. */
const isWith = (item: Brought, one: SessionItem): boolean => {
  if (item.group !== undefined) return one.group === item.group;
  if (item.list !== undefined) return one.list === item.list;
  const areChapters = item.chapter !== undefined && one.chapter !== undefined;
  return areChapters && one.group === undefined && isSame(item.ref, one.ref);
};
type Brought = QueueEntry & Pick<SessionItem, 'group' | 'list'>;

/**
 * What a play now cuts short in `queue`, as it is to wait: its current item, and after a Back all that was
 * gone back past, in the order they play; none that is as good as over.
 */
function cutShortIn(queue: SessionQueue, deps: EngineDeps): SessionItem[] {
  const { current, position } = queue;
  const on = current === null ? [] : [{ ...current, ...(position === null ? {} : { position }) }];
  return [...on, ...queue.user.filter(isWalked)]
    .filter((item) => !(item.position && deps.isOver?.(item, item.position.ms)))
    .map(({ after: _after, walk: _walk, replayOf: _replayOf, ...item }) => item);
}

/** Puts each of `items` whose thing has more in `queue` back in front of that. */
function comeBack(queue: SessionQueue, items: readonly SessionItem[]): void {
  for (const item of items.toReversed()) {
    const rest = listsOf(queue).find((list) => list.some((one) => isWith(item, one)));
    rest?.splice(
      rest.findIndex((one) => isWith(item, one)),
      0,
      item,
    );
  }
}

/**
 * Takes what came with the groups `gone` out of `queue`, wherever it waits, one that was paused behind
 * what was put next there too. What a person moved in among what it plays from plays right after.
 */
function giveWay(queue: SessionQueue, gone: ReadonlySet<string>): void {
  const stays = ({ group }: SessionItem) => group === undefined || !gone.has(group);
  queue.user = queue.user.filter(stays);
  if (queue.context === null) return;
  joinOn(queue.user, queue.context.items.filter(stays));
  queue.context.items = [];
}

/**
 * The groups `queue` was playing from, which give way to a new one: what it plays from, and in YouTube
 * Music style that of its last item, `plays`, and any other it has reached, none of whose entries waits
 * as `asked` for.
 */
function playedFrom(
  style: QueueStyle,
  queue: SessionQueue,
  plays: string | undefined,
): Set<string> {
  const from = [queue.context?.group];
  if (style === 'youtube') {
    const waits = new Set(queue.user.flatMap(({ group, asked }) => (asked ? [group] : [])));
    from.push(plays, ...queue.user.map(({ group }) => group).filter((group) => !waits.has(group)));
  }
  return new Set(from.flatMap((group) => group ?? []));
}

/**
 * What keeps a queue going once something of `from` plays. The two older styles have no such layer: a show
 * keeps none going there, and a mix or a radio does, as nothing else says that it plays.
 */
const goingWith = (s: SessionValue, from: Going): Going | null =>
  from.kind !== 'show' || s.queueStyle === 'auralis' ? from : null;

/**
 * An entry of `from`, a show or a mix, or what a radio starts from, was played now. From its `page`, that keeps
 * the queue going from then on, and what it played from gives way, as `addEntries` has it, also when the entry played already; `keeps`
 * is as there. From elsewhere it keeps going only where nothing does yet. With `mixStays`, a show takes no
 * mix's or radio's place, as when it was only put next, or its queue put aside came back. A digest's queue
 * holds only its own. A radio of a song does so in the music queue, and each begins its run anew.
 */
export function goOnWith(
  session: SessionValue,
  from: Going,
  { page, keeps = false, mixStays = false }: { page: boolean; keeps?: boolean; mixStays?: boolean },
): SessionValue {
  const type = from.kind === 'radio' && from.ref.source !== 'abs' ? 'music' : 'spoken';
  if (type === 'spoken' && session.spokenDigest !== null) return session;
  const s = structuredClone(session);
  const queue = s.queues[type];
  goesOnAgain(queue);
  const isAuralis = s.queueStyle === 'auralis';
  const isMix = queue.going !== null && queue.going.kind !== 'show';
  const goes = isMix && from.kind === 'show' ? isAuralis && page && !mixStays : !isAuralis || page;
  if (goes || queue.going === null) {
    // A mix's turns are its own, whatever its entry was followed by before or is after.
    if (isMix || from.kind !== 'show') s.autoplay[type] = null;
    if (from.kind === 'radio') s[type === 'music' ? 'radio' : 'spokenRadio'] = null;
    queue.going = goingWith(s, from);
  }
  if (page && (isAuralis || (s.queueStyle === 'youtube' && !keeps))) {
    giveWay(queue, playedFrom(s.queueStyle, queue, queue.current?.group));
    if (isAuralis || from.kind !== 'show') queue.context = null;
  }
  return s;
}

/**
 * `session` once something was played in place of what played: in the two older styles, with no layer for
 * what keeps going, a mix or a radio of its queue ends. In Auralis style it goes on behind that, and a digest
 * does in its queue.
 */
export function endGoing(session: SessionValue): SessionValue {
  const { active, queues } = session;
  const { going } = queues[active];
  if (session.queueStyle === 'auralis' || going === null || going.kind === 'show') return session;
  if (active === 'spoken' && session.spokenDigest !== null) return session;
  return {
    ...session,
    queues: { ...queues, [active]: { ...queues[active], going: null } },
    autoplay: { ...session.autoplay, [active]: null },
  };
}

/** Whether a mix keeps the spoken queue going; a digest plays no book. */
const isMixed = ({ queues: { spoken }, spokenDigest }: SessionValue): boolean =>
  spokenDigest === null && spoken.going?.kind === 'list';

/** Whether what the spoken queue plays came by itself, as a mix's turn does: nothing of its book is behind it. */
export const isTurn = (s: SessionValue): boolean => {
  const { current } = s.queues.spoken;
  return isMixed(s) && current !== null && current.group === undefined;
};

/** Whether nothing of the book the spoken queue plays is to follow it: it is a mix's turn, or was left by Clear. */
const playsAlone = (s: SessionValue): boolean => isTurn(s) || s.queues.spoken.cleared === true;

/** Entries that go in together, in the order they came, or shuffled among themselves. */
interface Thing {
  items: SessionItem[];
  mixed: boolean;
}

/**
 * The entries of `things` in the order they go in: those of one `mixed` in an order chance picks, each
 * noting its place, so shuffle off restores the order it came in.
 */
function laidOut(things: readonly Thing[], deps: EngineDeps): SessionItem[] {
  let places = 0;
  return things.flatMap(({ items, mixed }) => {
    if (!mixed) return items;
    const entries = items.map((item) => ({ ...item, place: places++ }));
    byChance(entries, deps);
    return entries;
  });
}

/**
 * Puts `items` in `list` before the entry at `at`. Their places come after those of the entries before
 * them and ahead of every other, so shuffle off leaves them where they were put.
 */
function putIn(list: SessionItem[], at: number, items: readonly SessionItem[]): void {
  const first = placesOf(list.slice(0, at));
  const span = placesOf(items);
  for (const item of list) if ((item.place ?? -1) >= first) item.place! += span;
  const put = items.map((item) =>
    item.place === undefined ? item : { ...item, place: item.place + first },
  );
  list.splice(at, 0, ...put);
}

/** One more than the last place an entry of `list` notes. */
const placesOf = (list: readonly SessionItem[]): number =>
  1 + Math.max(-1, ...list.map((item) => item.place ?? -1));

/**
 * Notes what a play now plays `from`, and the `groups` its `items` came as: the one, when they are a
 * `whole` thing. A single thing changes that only once nothing of it is left. A player that moves on by
 * itself to more of what the queue plays from goes on in the same group.
 */
function notePlayingFrom(
  queue: SessionQueue,
  from: GroupFrom | null,
  groups: readonly QueueGroup[],
  whole: boolean,
  items: readonly SessionItem[],
  goesOn: boolean,
  nextGroup: () => string,
): void {
  const { context } = queue;
  const left = context?.items ?? [];
  const [own] = whole ? groups : [];
  if (own !== undefined && goesOn && context !== null && sameFrom(context.from, own.from)) {
    for (const item of items) item.group = context.group;
    return;
  }
  queue.groups.push(...groups);
  const over = left.length === 0 && !queued(queue).some(({ group }) => group === context?.group);
  const isLoose = own === undefined && from === null;
  if (isLoose && !goesOn && over) queue.context = null;
  if (isLoose || (own === undefined && left.length > 0)) return;
  const group = own ?? { id: nextGroup(), from, shuffled: false };
  if (own === undefined) queue.groups.push(group);
  queue.context = { group: group.id, from, items: left };
}

const sameFrom = (a: GroupFrom | null, b: GroupFrom | null): boolean =>
  a === null || b === null
    ? false
    : a.kind === 'list'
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
    putIn(before, before.length, items);
    putIn(queue.user, 0, aheadOfWalk(before, lowestWalk(s) ?? 0));
  } else if (type !== s.active) {
    // A block put next on the paused queue stays whole: that queue's paused current item
    // waits right after it, keeping its position.
    if (queue.current !== null) queue.user.unshift({ ...parked(queue), paused: true });
    const behind = inOrder && s.switchAfterCurrent === type;
    putIn(queue.user, behind ? indexAt(queue.user, 'afterNext') : 0, items);
    s.switchAfterCurrent = type;
  } else {
    const { at } = placement(s.queueStyle, 'next', false);
    putIn(queue.user, indexAt(queue.user, at), items);
  }
}

/**
 * `session` with the queue of `digest`, which keeps it going, as its spoken queue: the one it plays already,
 * or was put aside, with what a person added there, else an empty one. The queue it takes the place of is
 * put aside, saved under its owner. What it plays next is worked out anew.
 */
export function enterDigest(session: SessionValue, digest: string, deps: EngineDeps): SessionValue {
  const s = structuredClone(
    session.spokenDigest === digest ? session : resumeSaved(session, digest, deps),
  );
  if (s.spokenDigest !== digest) {
    endWalk(s, deps, null);
    putAside(s, deps);
    s.queues.spoken = emptyQueue();
    s.spokenDigest = digest;
    if (s.switchAfterCurrent === 'spoken') s.switchAfterCurrent = null;
  }
  delete s.queues.spoken.cleared;
  s.queues.spoken.going = { kind: 'list', list: digest };
  s.autoplay.spoken = null;
  return s;
}

/**
 * `session` once `digest` is deleted: its queue, where that was put aside, is gone. Where it plays, what plays
 * and what a person added are your own from then on, and your own queue, put aside for it, comes back
 * behind them. The session itself when it holds nothing of the digest.
 */
export function endDigest(session: SessionValue, digest: string, deps: EngineDeps): SessionValue {
  const isSaved = session.saved.some(({ owner }) => owner === digest);
  if (session.spokenDigest !== digest && !isSaved) return session;
  const s = structuredClone(session);
  s.saved = s.saved.filter(({ owner }) => owner !== digest);
  if (s.spokenDigest === digest) {
    const { current, position, groups, ...its } = s.queues.spoken;
    const back = s.saved.find(({ owner }) => owner === null);
    s.saved = s.saved.filter(({ owner }) => owner !== null);
    s.spokenDigest = null;
    s.queues.spoken = distinct(s, back?.queue ?? emptyQueue(), deps);
    s.autoplay.spoken = back?.autoplay ?? null;
    const own = s.queues.spoken;
    if (current !== null) {
      if (own.current !== null) own.user.unshift({ ...parked(own), paused: true });
      own.current = current;
      own.position = position;
      if (!its.cleared) goesOnAgain(own);
    }
    own.groups.unshift(...groups);
    const added = [...its.user, ...(its.context?.items ?? []), ...its.line];
    putIn(own.user, 0, added);
  }
  for (const queue of [s.queues.spoken, ...s.saved.map((q) => q.queue)]) {
    for (const item of [queue.current, ...queued(queue)]) {
      if (item?.list === digest) delete item.list;
    }
  }
  settle(s);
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
 * `session` with your own spoken queue in place of the digest's it plays, which is put aside; unchanged when
 * that is your own.
 */
export function leaveDigest(session: SessionValue, deps: EngineDeps): SessionValue {
  if (session.spokenDigest === null) return session;
  const s = structuredClone(session);
  leaveDigestOn(s, deps);
  return s;
}

function leaveDigestOn(s: SessionValue, deps: EngineDeps): void {
  const after = followed(s, s.queues[s.active].current);
  endWalk(s, deps, null);
  swapSpoken(s, null, after, deps);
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
  goNext(s, deps);
  return s;
}

/** Next, on `s` itself: for whoever steps through a copy of a session many times over. */
export function goNext(s: SessionValue, deps: EngineDeps): void {
  const ended = s.queues[s.active].current;
  advance(s, deps, retire(s, s.active, deps), ended);
  settle(s);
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
    // Back where the walk began, what was put last there meanwhile plays in its place.
    if (walked.item.walk === 0) uncall(s.queues[walked.queue]);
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
  const other = otherThan(s.active);
  const runsOut =
    s.switchAfterCurrent === null &&
    lowestWalk(s) === null &&
    queued(s.queues[s.active]).length === 0;
  return runsOut && queued(s.queues[other]).some(({ called }) => called) ? other : null;
}

/** Brings what waits to be called over to the front of `queue`, its paused item right behind. */
function callOver(queue: SessionQueue): void {
  const waiting = queued(queue).filter(({ called }) => called);
  if (queue.current !== null) queue.user.unshift({ ...parked(queue), paused: true });
  keepOnly(queue, ({ called }) => !called);
  const over = waiting.map(({ called: _called, ...item }) => item);
  putIn(queue.user, 0, over);
}

/**
 * The paused queue's item that was paused is its current one again, once nothing plays ahead of it
 * there: Back and Forward have been through, or what was put next is gone or moved.
 */
export function settle(s: SessionValue): void {
  const queue = s.queues[otherThan(s.active)];
  if (queue.current !== null || queued(queue)[0]?.paused !== true) return;
  start(queue, queue.user.shift() ?? takeNext(s, queue)!, undefined);
}

const otherThan = (type: QueueType): QueueType => (type === 'music' ? 'spoken' : 'music');

/** Nothing in `queue` waits to be called over any more: it plays, each entry where it stands. */
function uncall(queue: SessionQueue): void {
  for (const item of queued(queue)) delete item.called;
}

/**
 * The spoken queue, which plays the book of `chapters`, gone to its chapter `to`. A seek is no play: the
 * chapters passed over neither play nor count as skipped, and nothing put next or added moves. Forward, the
 * one left is over, and with nothing of the book queued any more, what follows in it is queued again, but in
 * a mix's turn, which is the one chapter, or after Clear. Back, as `movedBack` says. What is queued keeps its
 * id, and all else has that of `ids`.
 * Null when the queue is on no other chapter of the book.
 */
export function seekTo(
  session: SessionValue,
  chapters: readonly QueueEntry[],
  to: number,
  deps: EngineDeps,
  ids: readonly (string | undefined)[] = [],
): SessionValue | null {
  const left = session.queues.spoken.current;
  const target = chapters[to];
  if (session.active !== 'spoken' || left?.chapter === undefined || target === undefined)
    return null;
  const from = chapters.findIndex((chapter) => sameEntry(chapter, left));
  if (from === -1 || from === to) return null;
  if (to < from) {
    return movedBack(session, 'spoken', chapters, to, from, deps, { beforeWalk: true, ids });
  }
  const s = structuredClone(session);
  const queue = s.queues.spoken;
  const after = retire(s, 'spoken', deps);
  const its = queued(queue).filter((item) => isWith(left, item) && isSame(item.ref, left.ref));
  const passed = chapters.slice(from + 1, to + 1);
  const gone = its.filter((item) => passed.some((chapter) => sameEntry(chapter, item)));
  const found = gone.find((item) => sameEntry(item, target));
  takeOut(s, 'spoken', (item) => gone.includes(item) && item !== found, deps);
  keepOnly(queue, (item) => item !== found);
  const itemId = idsFor(s, [ids[to]], deps)[0]!;
  start(queue, found ?? { ...target, itemId, ...cameWith(left) }, after);
  queue.position = null;
  if (its.length === 0 && !playsAlone(session)) queueRest(s, left, chapters, to, deps, ids);
  settle(s);
  return s;
}

/** Queues what follows the one at `on` of `chapters`, the book that `left` is of, each with that of `ids`. */
function queueRest(
  s: SessionValue,
  left: SessionItem,
  chapters: readonly QueueEntry[],
  on: number,
  deps: EngineDeps,
  ids: readonly (string | undefined)[],
): void {
  const queue = s.queues.spoken;
  const rest = chapters.slice(on + 1).flatMap((chapter, n): SessionItem[] => {
    if (isElsewhere(queue, left, chapter)) return [];
    return [{ ...chapter, itemId: idsFor(s, [ids[on + 1 + n]], deps)[0]!, ...cameWith(left) }];
  });
  putRest(s, queue, left, chapters, rest);
}

/** What an entry brings of the thing it came with. */
const cameWith = ({ group, list }: SessionItem): Pick<SessionItem, 'group' | 'list'> => ({
  ...(group === undefined ? {} : { group }),
  ...(list === undefined ? {} : { list }),
});

/** Whether `entry`, of the thing `left` came with, is queued still, or was taken out of it by hand. */
function isElsewhere(queue: SessionQueue, left: SessionItem, entry: QueueEntry): boolean {
  const whole = queue.groups.find(({ id }) => id === left.group);
  if (whole === undefined) return false;
  const isQueued = queued(queue).some(
    ({ group, again, ...item }) =>
      (group === undefined || group === whole.id) && again === undefined && sameEntry(item, entry),
  );
  return isQueued || isTakenOut(whole, entry);
}

/**
 * Puts `rest`, of the thing of `entries` that `left` came with, back in front of what is queued of it: in
 * what the queue plays from when that is it, else in your queue, behind a walk. With nothing of it there it
 * follows what was put next.
 */
function putRest(
  s: SessionValue,
  queue: SessionQueue,
  left: SessionItem,
  entries: readonly QueueEntry[],
  rest: readonly SessionItem[],
): void {
  if (rest.length === 0) return;
  const whole = queue.groups.find(({ id }) => id === left.group);
  const isYoutube = s.queueStyle === 'youtube';
  // Emptied, a queue plays from nothing till there is more of its item again.
  if (queue.context === null && whole !== undefined && !isYoutube) {
    queue.context = { group: whole.id, from: whole.from, items: [] };
  }
  // Not what repeat brings round again.
  const isIts = (item: SessionItem) =>
    item.again === undefined &&
    (left.group === undefined
      ? entries.some((entry) => sameEntry(entry, item))
      : item.group === left.group);
  const { context } = queue;
  if (context !== null && !isYoutube) {
    const isFrom =
      left.group === undefined ? context.items.some(isIts) : context.group === left.group;
    if (isFrom) return void context.items.unshift(...rest);
  }
  const { user } = queue;
  const first = user.findIndex((item) => item.walk === undefined && isIts(item));
  const behind = user.findIndex(({ walk, asked }) => walk === undefined && asked !== 'next');
  user.splice(first !== -1 ? first : behind !== -1 ? behind : user.length, 0, ...rest);
}

/**
 * `session` with `type`'s current entry, that of `entries` at `from`, moved back to the one at `to`: a
 * seek back in an album or a book. The entries in between, and the one it leaves, wait again ahead of the
 * rest of what they came with, with the group and the digest of the one left, and behind what was put next;
 * after a Back they wait ahead of its walk with `beforeWalk`, else behind it. One queued still, or taken out
 * by hand, is not among them, and after Clear none waits. Each has that of `ids` at its place in `entries`. The entry moved to follows
 * the play its last play followed, so Back from it returns there. History is left as it is.
 */
export function movedBack(
  session: SessionValue,
  type: QueueType,
  entries: readonly QueueEntry[],
  to: number,
  from: number,
  deps: EngineDeps,
  {
    beforeWalk = false,
    ids = [],
  }: { beforeWalk?: boolean; ids?: readonly (string | undefined)[] } = {},
): SessionValue {
  const s = structuredClone(session);
  const queue = s.queues[type];
  const left = queue.current!;
  const target = entries[to]!;
  const came = cameWith(left);
  const idFor = (entry: QueueEntry) => idsFor(s, [ids[entries.indexOf(entry)]], deps)[0]!;
  const waiting: SessionItem[] = queue.cleared
    ? []
    : [
        ...entries
          .slice(to + 1, from)
          .filter((entry) => !isElsewhere(queue, left, entry))
          .map((entry) => ({ ...entry, itemId: idFor(entry), ...came })),
        { ...entryOf(left), itemId: left.itemId, ...came },
      ];
  const lowest = beforeWalk ? lowestWalk(s) : null;
  if (lowest === null) putRest(s, queue, left, entries, waiting);
  else {
    // What was put next since the Back stays right after what plays.
    const isNext = ({ walk, asked }: SessionItem) => walk !== undefined && asked === 'next';
    const rest = queue.user.findIndex((item) => !isNext(item));
    const next = queue.user.splice(0, rest === -1 ? queue.user.length : rest);
    queue.user.unshift(...aheadOfWalk([...next, ...waiting], lowestWalk(s) ?? lowest));
  }
  const last = s.history.findLast((h) => h.queue === type && sameEntry(h, target));
  const after = last === undefined ? (left.replayOf ?? left.after) : last.after;
  start(queue, { ...target, itemId: idFor(target), ...came }, after);
  return s;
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
    if (queue.current.itemId === itemId) {
      settle(s);
      return s;
    }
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
  // What it leaves comes round again only while the queue plays from it still, the target being next.
  queue.user.unshift(target);
  const ended = retire(s, type, deps);
  queue.user.shift();
  let after = type === s.active ? ended : followed(s, paused);
  queue.current = target;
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
 * `elsewhere` finds it in, else it plays now, a book from that chapter on, or while a mix keeps going, or
 * after Clear, that chapter alone. It is under the player's id from then on, so what the player says of it next finds it.
 * Unchanged when it is what plays, unless its queue repeats and `again` says it came round; null when it is
 * not in line and the index does not hold it. Right after a Back, it is what the player went back to
 * (`backFurther`).
 */
export function started(
  session: SessionValue,
  entry: QueueItem,
  deps: AddDeps,
  elsewhere: (session: SessionValue) => SessionValue | null = () => null,
): SessionValue | null {
  const sought = seekStarted(session, entry, deps);
  if (sought !== null) return renamed(sought, entry);
  const back = backFurther(session, entry, deps);
  if (back !== null) return renamed(back, entry);
  const reached = reach(session, entry, deps);
  if (reached !== null) return reached;
  const found = elsewhere(session);
  if (found !== null) return started(found, entry, deps);
  const expansion = deps.expand(entry.ref);
  if (expansion === null) return null;
  const at = expansion.entries.findIndex((e) => sameEntry(e, entry));
  const line = queued(session.queues[queueFor(expansion.kind)]);
  const { current } = session.queues.spoken;
  const isOn = current !== null && isSame(current.ref, entry.ref);
  const isTurnOfBook = isMixed(session) && !isOn;
  const isAlone =
    expansion.kind === 'book' && (isTurnOfBook || session.queues.spoken.cleared === true);
  // A player further on in the digest it plays than was worked out here plays that still.
  const ofDigest =
    session.active === 'spoken' && session.spokenDigest !== null && expansion.kind === 'episode';
  const entries =
    at === -1 || isAlone
      ? [entryOf(entry)]
      : expansion.entries.slice(at).filter((e) => !line.some((item) => sameEntry(item, e)));
  // It is of no whole book then, so what follows a mix's turn is the mix's.
  const from = isAlone ? null : expansion.from;
  const played = addEntries(session, { ...expansion, entries, from }, 'now', deps, {
    ids: [entry.itemId],
    goesOn: true,
    ofDigest,
  });
  // A song taken off the list since the player last heard of it plays as one of that list's.
  const group = expansion.kind === 'track' ? musicGroup(session) : undefined;
  if (played !== null && group !== undefined && !isListed(group, entry, deps)) {
    played.queues.music.current!.group = group.id;
  }
  return played;
}

/**
 * The session gone back further, to the newest play of `entry`, when a player started that right after a
 * Back that led to something else. A song passed over before it sounded is in history here, and the player,
 * which knows it was never heard, goes back past it: so it is in no walk either. Null for an entry in the
 * session by its id, and once what Back led to was heard.
 */
function backFurther(
  session: SessionValue,
  entry: QueueItem,
  deps: EngineDeps,
): SessionValue | null {
  const { current, position } = session.queues[session.active];
  if (current?.replayOf === undefined || position !== null || sameEntry(current, entry))
    return null;
  if (heldIds(session).has(entry.itemId)) return null;
  const plays = playedOrder(session);
  const earlier = plays.slice(0, plays.indexOf(current.replayOf));
  const bySeq = new Map(session.history.map((h) => [h.seq, h]));
  if (!earlier.some((seq) => sameEntry(bySeq.get(seq)!, entry))) return null;
  const passed = new Set<string>();
  let s = session;
  for (;;) {
    const at = s.queues[s.active].current!;
    if (sameEntry(at, entry)) break;
    passed.add(at.itemId);
    s = stepBack(s, deps);
  }
  for (const type of QUEUES) keepOnly(s.queues[type], ({ itemId }) => !passed.has(itemId));
  return s;
}

/**
 * The session once a player went by itself to `entry`, another chapter of the book it plays, which is a
 * seek; null for anything else, for an entry of another thing that is queued or that autoplay picked, and
 * for a book that plays alone, unless in a mix or after Clear.
 */
function seekStarted(
  session: SessionValue,
  entry: QueueItem,
  deps: EngineDeps,
): SessionValue | null {
  const { current } = session.queues.spoken;
  if (current === null || entry.chapter === undefined || !isSame(current.ref, entry.ref))
    return null;
  const named = QUEUES.flatMap((type) => queued(session.queues[type])).find(
    ({ itemId }) => itemId === entry.itemId,
  );
  if (named !== undefined && !isWith(current, named)) return null;
  // Of a book that plays alone, as one autoplay picked, what follows is autoplay's, a chapter at a time. In
  // a mix that is other titles', whose turns a seek leaves them.
  const waiting = queued(session.queues.spoken);
  const alone = waiting.length === 0 || current.group === undefined;
  if (alone && !waiting.some((item) => isWith(current, item))) {
    const isPick = session.autoplay.spoken?.picks.some(({ itemId }) => itemId === entry.itemId);
    if (isPick || !playsAlone(session)) return null;
  }
  const chapters = deps.expand(entry.ref)?.entries ?? [];
  const to = chapters.findIndex((chapter) => sameEntry(chapter, entry));
  return seekTo(
    session,
    chapters,
    to,
    deps,
    chapters.map((_, n) => (n === to ? entry.itemId : undefined)),
  );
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
  const other = otherThan(session.active);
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
 * Back first left did play, so it is recorded. What came with a whole thing stays out for as long as
 * that plays, repeat's next round included. Null when no queue holds any of them.
 */
export function remove(
  session: SessionValue,
  itemIds: readonly string[],
  deps: EngineDeps,
): SessionValue | null {
  const ids = new Set(itemIds);
  const s = structuredClone(session);
  if (!QUEUES.some((q) => queued(s.queues[q]).some((item) => ids.has(item.itemId)))) return null;
  for (const type of QUEUES) {
    const { groups } = s.queues[type];
    for (const item of queued(s.queues[type])) {
      const group = ids.has(item.itemId) ? groups.find(({ id }) => id === item.group) : undefined;
      if (group !== undefined) group.out = [...(group.out ?? []), entryOf(item)];
    }
    takeOut(s, type, (item) => ids.has(item.itemId), deps);
  }
  settle(s);
  return s;
}

/**
 * Empties what follows `type`'s current item, which stays: all three lists, what it plays from, and what
 * would follow by itself (`cleared`). In a paused queue whose item waits behind what was put next there, that
 * item stays, and is its current one again. With the queue that plays, what was to play after it in the other
 * one waits there, behind what that was paused on. A mix stays noted, as the current item is a turn of it.
 */
export function clear(session: SessionValue, type: QueueType, deps: EngineDeps): SessionValue {
  const s = structuredClone(session);
  const queue = s.queues[type];
  const waits =
    queue.current === null && type !== s.active
      ? queued(queue).find(({ paused }) => paused)
      : undefined;
  takeOut(s, type, () => true, deps);
  queue.context = null;
  if (waits !== undefined) queue.user = [waits];
  queue.cleared = true;
  if (queue.going?.kind !== 'list') queue.going = null;
  s.autoplay[type] = null;
  if (type === s.active) {
    const other = s.queues[otherThan(type)];
    endWalk(s, deps, null);
    s.switchAfterCurrent = null;
    uncall(other);
    resumePaused(other, undefined);
  }
  settle(s);
  return s;
}

/** Takes the entries `gone` names out of `type`, as `remove` and `clear` do. */
export function takeOut(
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
 * Moves an entry to right before another of its queue, or to the end of the last of its queue's lists
 * that holds anything when `before` is null. It joins the list it is dropped in, with all it carries,
 * asked for as what it stands before was: put next there, it plays ahead of a later Play next too. One
 * still among a thing put next or last that is not reached yet stays asked for with that.
 * Dropped outside the whole thing it came with, it is a single thing from then on. In a shuffled queue
 * it stays there once shuffle is off. Null when its queue does not hold both.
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
  const holding = (id: string) =>
    listsOf(queue).find((list) => list.some((item) => item.itemId === id))!;
  const into = before === null ? tail(queue) : holding(before);
  const from = holding(itemId);
  const [item] = from.splice(
    from.findIndex((i) => i.itemId === itemId),
    1,
  ) as [SessionItem];
  delete item.place;
  const at = before === null ? into.length : into.findIndex((other) => other.itemId === before);
  const beside = before === null ? into.at(-1) : into[at]!;
  // Among what waits to be called over, it is called over with it.
  if (before !== null && beside?.called) item.called = true;
  // Forward plays a walk from the front of your queue: one moved on past the rest has left it.
  const walked = into === queue.user && into.slice(0, at).every(({ walk }) => walk !== undefined);
  if (!walked) delete item.walk;
  else if (before !== null && beside?.walk !== undefined && item.walk !== 0) {
    // Forward plays it right before that one, after all of the walk before it in either queue.
    const next = beside.walk;
    for (const other of QUEUES.flatMap((q) => s.queues[q].user)) {
      if (other.walk !== undefined && other.walk < next) other.walk -= 1;
    }
    item.walk = next - 1;
  }
  if (!amongItsOwn(s.queueStyle, queue, into, at, item.group)) delete item.group;
  if (beside?.asked !== undefined) item.asked = beside.asked;
  else if (item.group === undefined) delete item.asked;
  // An edit of its list leaves it where it is put.
  if (item.group === undefined) delete item.moved;
  else item.moved = true;
  into.splice(at, 0, item);
  settle(s);
  return s;
}

/** Whether an entry put in `list` at `at` is still among the rest of `group`, the thing it came with. */
function amongItsOwn(
  style: QueueStyle,
  queue: SessionQueue,
  list: readonly SessionItem[],
  at: number,
  group: string | undefined,
): boolean {
  if (group === undefined) return false;
  const own =
    group === queue.context?.group && style !== 'youtube' ? queue.context.items : queue.user;
  if (list === queue.context?.items && list === own) return true;
  const its = (item: SessionItem | null | undefined) => item?.group === group;
  const before = at === 0 ? list === own && its(queue.current) : its(list[at - 1]);
  return before || its(list[at]) || (list.slice(0, at).some(its) && list.slice(at).some(its));
}

/** The whole thing music plays from: what its current item came with, else its playing-from one. */
function musicGroup({ queues: { music } }: SessionValue): QueueGroup | undefined {
  const { current, context } = music;
  return music.groups.find(({ id }) => id === (current?.group ?? context?.group));
}

/** What music's shuffle is kept with: the album or list it plays from; null for none, or songs of no name. */
export const shuffleKeptWith = (s: SessionValue): GroupFrom | null => musicGroup(s)?.from ?? null;

/**
 * Whether several loose songs go in shuffled: by the session's own switch, but for those put next, or in
 * Auralis style last, which keep the order a person gave them.
 */
const isLooseShuffled = ({ shuffle, queueStyle }: SessionValue, how: How): boolean =>
  shuffle && (how === 'now' || (how === 'end' && queueStyle !== 'auralis'));

/** Whether music is shuffled: as what it plays from is, else as the session is. */
export const isShuffled = (s: SessionValue): boolean => musicGroup(s)?.shuffled ?? s.shuffle;

/**
 * Music's shuffle, on or off, as the top of this file says. `order`, the ids in the order a player
 * that shuffled offline plays them, is taken instead of chance for the entries it names: a player knows
 * only those it was shown. The rest follow as chance has them, and shuffled already, the queue is put back
 * in order and shuffled so.
 */
export function shuffle(
  session: SessionValue,
  on: boolean,
  deps: EngineDeps,
  order?: readonly string[],
): SessionValue {
  if (on === isShuffled(session) && (!on || order === undefined)) return session;
  const s = structuredClone(session);
  const { music } = s.queues;
  const from = musicGroup(s);
  const groups = new Set([from?.id]);
  const auralis = s.queueStyle === 'auralis';
  for (const list of listsOf(music)) {
    // In Auralis style only what came with Play is shuffled: the rest was added, in its order.
    const played = (item: SessionItem): boolean =>
      list === music.context?.items
        ? item.group === from?.id
        : list === music.user && !item.group && !item.asked && !item.position;
    // A shuffled album lined up there keeps its order till it is played from.
    const back = (item: SessionItem): boolean => list !== music.line || item.group === undefined;
    const moves = !auralis ? () => true : on ? played : back;
    for (const item of list) if (moves(item)) groups.add(item.group);
    inPlace(list, moves);
    if (on) outOfPlace(list, moves, order, deps);
  }
  for (const group of music.groups) if (groups.has(group.id)) group.shuffled = on;
  if (from === undefined || from.from === null) s.shuffle = on;
  return s;
}

/** Puts the entries shuffle moved, of those `moves` names, back in their order, in the slots they hold. */
function inPlace(list: SessionItem[], moves: (item: SessionItem) => boolean): void {
  const slots = list.flatMap((item, at) => (item.place === undefined || !moves(item) ? [] : [at]));
  const walks = slots.map((at) => list[at]!.walk);
  const moved = slots.map((at) => list[at]!).sort((a, b) => a.place! - b.place!);
  slots.forEach((at, n) => {
    const item = moved[n]!;
    delete item.place;
    // A walk's places go with where an entry stands.
    delete item.walk;
    if (walks[n] !== undefined) item.walk = walks[n];
    list[at] = item;
  });
}

/** Shuffles the entries of `list` that `moves` names but for a walk's, noting each one's place. */
function outOfPlace(
  list: SessionItem[],
  moves: (item: SessionItem) => boolean,
  order: readonly string[] | undefined,
  deps: EngineDeps,
): void {
  const slots = list.flatMap((item, at) => (item.walk === undefined && moves(item) ? [at] : []));
  const entries = slots.map((at) => list[at]!);
  entries.forEach((item, place) => (item.place = place));
  byChance(entries, deps);
  if (order !== undefined) {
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
  if (mode === 'queue' && !music.cleared) {
    const all = s.history.filter((h) => h.queue === 'music');
    const from = s.queueStyle === 'youtube' ? undefined : music.context?.group;
    const ofIt = all.filter((h) => from !== undefined && h.group === from);
    const some = [...ofIt, music.current, ...queued(music)].some(
      (one) => from !== undefined && one?.group === from,
    );
    const plays = some ? ofIt : all.filter((h) => h.seq >= s.musicFrom);
    const once = plays.filter((h, at) => plays.findIndex((other) => sameEntry(other, h)) === at);
    for (const h of once) {
      if (staysOut(music, h, deps)) continue;
      const group = holdsOf(music, h.group) ? { group: h.group! } : {};
      joinAgain(s, music, { ...entryOf(h), itemId: deps.newId(), ...group });
    }
  }
  return s;
}

/** Whether `item` comes round no more: taken out of the thing it came with, or off its list. */
function staysOut(
  queue: SessionQueue,
  item: QueueEntry & { group?: string },
  deps: EngineDeps,
): boolean {
  const group = queue.groups.find(({ id }) => id === item.group);
  if (group === undefined) return false;
  return isTakenOut(group, item) || !isListed(group, item, deps);
}

/** Whether a person took `entry` out of `group` by hand. */
export const isTakenOut = ({ out = [] }: QueueGroup, entry: QueueEntry): boolean =>
  out.some((gone) => sameEntry(gone, entry));

/** Whether what `group` came from holds `entry` still; only a list can lose one. */
const isListed = ({ from }: QueueGroup, { ref }: QueueEntry, deps: EngineDeps): boolean =>
  from?.kind !== 'list' || (deps.listed?.(from.list, ref) ?? true);

/** Whether `queue` plays from `group`, or anything it plays or holds came with it. */
const holdsOf = (queue: SessionQueue, group: string | undefined): boolean =>
  group !== undefined &&
  [queue.context, queue.current, ...queued(queue)].some((one) => one?.group === group);

function stepBack(session: SessionValue, deps: EngineDeps): SessionValue {
  const current = session.queues[session.active].current;
  const back =
    current?.replayOf === undefined
      ? followed(session, current)
      : before(session, current.replayOf);
  const earlier = session.history.find((h) => h.seq === back);
  if (earlier === undefined) return session;
  const s = structuredClone(session);
  // Cut short, it waits with the rest of what it came with, and goes on where it was left.
  const home = s.queues[earlier.queue];
  const waits = queued(home).find(
    (item) =>
      item.walk === undefined &&
      (item.chapter !== undefined || item.position !== undefined) &&
      isWith(earlier, item) &&
      sameEntry(item, earlier),
  );
  if (waits !== undefined && !waits.paused) keepOnly(home, (item) => item !== waits);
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
      ...entryOf(earlier),
      ...(holdsOf(s.queues[earlier.queue], earlier.group) ? { group: earlier.group! } : {}),
      ...(earlier.list === undefined ? {} : { list: earlier.list }),
      ...(earlier.radio === undefined ? {} : { radio: earlier.radio }),
      replayOf: earlier.seq,
      ...(waits?.position === undefined || waits.paused ? {} : { position: waits.position }),
    },
    undefined,
  );
  settle(s);
  return s;
}

/**
 * The meta-queue switch: the controls drive `queue` from now on. The other queue is paused with
 * its current item kept. `queue` comes back as it was left: on the item it was paused on, what was put next
 * there since right after that. One with no such item starts on its next one, or on autoplay's pick when it
 * has none. A walk Back started ends here.
 */
export function switchTo(session: SessionValue, queue: QueueType, deps: EngineDeps): SessionValue {
  if (queue === session.active) return session;
  const s = structuredClone(session);
  const after = followed(s, s.queues[s.active].current);
  endWalk(s, deps, null);
  s.switchAfterCurrent = null;
  const to = s.queues[queue];
  resumePaused(to, after);
  play(s, queue, deps, after, null);
  return s;
}

/** What `queue` was paused on is its current item again, following play `after`, ahead of what waits before it. */
function resumePaused(queue: SessionQueue, after: number | undefined): void {
  const waits = queue.current === null ? queued(queue).find(({ paused }) => paused) : undefined;
  if (waits === undefined) return;
  keepOnly(queue, (item) => item !== waits);
  start(queue, waits, after);
}

/**
 * The queue style, in both queues and those put aside. What was queued keeps its order, and only the
 * lists' borders move: a list the new style has none of joins the one before it, and Auralis style cuts
 * the whole in its three. What a queue plays from is kept. The style it has already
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
export function joinOn(list: SessionItem[], items: readonly SessionItem[]): void {
  const places = placesOf(list);
  for (const item of items) if (item.place !== undefined) item.place += places;
  list.push(...items);
}

/**
 * Ends `type`'s current item and answers its play: it goes to history, unless it is a replay
 * Back brought back, which is there already. (Replays are never recorded twice, however their
 * walk ends.) A play of an entry that is a digest's names that digest. With no current item, what it
 * answers is the newest play.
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
  if (repeats(s, type) && !there && !staysOut(queue, item, deps)) joinAgain(s, queue, item);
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
    ...(item.radio === undefined ? {} : { radio: item.radio }),
    ...(item.group === undefined ? {} : { group: item.group }),
    ...(skipped === undefined ? {} : { skipped }),
  });
  return seq;
}

/** Adds `item`, which is out of its queue, to history; while that repeats, it comes round again. */
function record(
  s: SessionValue,
  type: QueueType,
  item: SessionItem,
  deps: EngineDeps,
  noted: Noted,
): number {
  const seq = note(s, type, item, deps, noted);
  const queue = s.queues[type];
  const from = queue.groups.find(({ id }) => id === item.group);
  if (repeats(s, type) && (from === undefined || isListed(from, item, deps))) {
    joinAgain(s, queue, item);
  }
  return seq;
}

/** Whether `type` is music with its whole queue repeating; after Clear there is none to repeat. */
export const repeats = (s: SessionValue, type: QueueType) =>
  type === 'music' && s.repeat === 'queue' && !s.queues.music.cleared;

/**
 * Puts an entry that ended in its queue again, a round further on: behind the rest of what the queue
 * plays from when it came with that, and not at all when it only played in between. With nothing to play
 * from, and in YouTube Music style, whose one list is that, it goes to the end of your queue.
 */
function joinAgain(s: SessionValue, queue: SessionQueue, item: SessionItem): void {
  const { itemId, group, list, again = 0 } = item;
  const back: SessionItem = {
    ...entryOf(item),
    itemId,
    again: again + 1,
    ...(group === undefined ? {} : { group }),
    ...(list === undefined ? {} : { list }),
  };
  const from = s.queueStyle === 'youtube' ? undefined : queue.context?.group;
  const its = (one: SessionItem | null) => from !== undefined && one?.group === from;
  if (its(item)) {
    const { items } = queue.context!;
    items.splice(items.findLastIndex(its) + 1, 0, back);
  } else if (!its(queue.current) && !queued(queue).some(its)) queue.user.push(back);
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
export function keepOnly(queue: SessionQueue, keep: (item: SessionItem) => boolean): void {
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
 * waits lined up. In Spotify style the queue plays from it once nothing is left of what it played from.
 */
function playFromUser(s: SessionValue, queue: SessionQueue, item: SessionItem): void {
  if (s.queueStyle === 'youtube' || item.group === queue.context?.group) return;
  const group = queue.groups.find(({ id }) => id === item.group);
  if (group === undefined) return;
  if (s.queueStyle === 'spotify') {
    const last = queue.context?.group;
    if (!queued(queue).some((other) => last !== undefined && other.group === last)) {
      const items = queue.context?.items ?? [];
      queue.context = { group: group.id, from: group.from, items };
    }
    return;
  }
  const items = stretchOf(queue.user, group.id);
  if (items.length === 0) return;
  const behind: SessionItem[] = [];
  for (const list of listsOf(queue)) joinOn(behind, list.splice(0));
  queue.line = behind;
  queue.context = { group: group.id, from: group.from, items };
}

/**
 * `item`, taken out of the front of what is lined up, is reached: when it came with a whole thing, the
 * queue plays from that now, and the rest of it goes there, with what a person moved in among it. One
 * nobody lined up was paused for something put ahead of it: what stands between it and the rest of its
 * own is right after it again.
 */
function playFromLined(queue: SessionQueue, item: SessionItem): void {
  const group = queue.groups.find(({ id }) => id === item.group);
  if (group === undefined) return;
  const rest = queue.line.findIndex((i) => i.group === group.id);
  if (item.asked === undefined && rest !== -1) queue.user = queue.line.splice(0, rest);
  const items =
    item.asked === undefined
      ? stretchOf(queue.line, group.id)
      : queue.line.splice(0, 1 + queue.line.findLastIndex((i) => i.group === group.id));
  queue.context = { group: group.id, from: group.from, items };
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

/** Whether an entry waits only for Forward: Back went past it, and a new play in its queue ends that. */
export const isWalked = (item: SessionItem): boolean =>
  firstLeft(item) || (item.walk !== undefined && item.replayOf !== undefined);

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
  const ofDigest = type === 'spoken' && s.spokenDigest !== null ? { list: s.spokenDigest } : {};
  const isRadios = type === 'spoken' && queue.going?.kind === 'radio' && !queue.cleared;
  const ofRadio = isRadios ? { radio: true as const } : {};
  start(queue, { ...entryOf(picked), itemId, ...ofDigest, ...ofRadio }, after);
  // An episode starts its show going, or takes over from one that had nothing left; a mix or a radio goes on past it.
  const from = type === 'spoken' ? deps.expand(picked.ref)?.from : undefined;
  if (from?.kind === 'show' && (queue.going === null || queue.going.kind === 'show')) {
    queue.going = goingWith(s, { kind: 'show', ref: from.ref });
  }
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
    const waits = { ...parked(queue), paused: true as const };
    queue.user.splice(at === -1 ? queue.user.length : at, 0, waits);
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
  delete current.paused;
  delete current.moved;
  delete current.called;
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

/** The queue whose item Back first left, where Forward leads; null when no walk is under way. */
const walkHome = (s: SessionValue): QueueType | null =>
  QUEUES.find((q) => s.queues[q].user.some(({ walk }) => walk === 0)) ?? null;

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
 * There, what was put next during the walk plays once the new play's item ends, as put next from here,
 * and what of the walk the queue plays from goes back to that list. A replay that is current stays one.
 * Answers the play it recorded, which the new play follows.
 */
function endWalk(s: SessionValue, deps: EngineDeps, into: QueueType | null): number | undefined {
  let left: SessionItem | undefined;
  for (const queue of QUEUES) {
    const q = s.queues[queue];
    const next = q.user.filter(({ walk, asked }) => walk !== undefined && asked === 'next');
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
    // One moved on past the walk is an entry like any other from here.
    for (const item of queued(q)) delete item.replayOf;
    if (queue === into) continue;
    if (into !== null && next.length > 0) {
      const rest = q.user.filter((item) => !next.includes(item));
      if (q.current !== null) rest.unshift({ ...parked(q), paused: true });
      q.user = [...next, ...rest];
      s.switchAfterCurrent = queue;
    }
    const { context } = q;
    while (
      context !== null &&
      s.queueStyle !== 'youtube' &&
      q.user.at(-1)?.group === context.group &&
      !q.user.at(-1)?.paused
    ) {
      context.items.unshift(q.user.pop()!);
    }
  }
  if (left === undefined || into === null) return undefined;
  return record(s, into, left, deps, { after: playedOrder(s).at(-1) });
}

const isSame = (a: MediaRef, b: MediaRef) => a.source === b.source && a.id === b.id;

export const sameEntry = (a: QueueEntry, b: QueueEntry) =>
  isSame(a.ref, b.ref) && (a.chapter ?? null) === (b.chapter ?? null);

export const entryOf = (e: QueueEntry): QueueEntry => ({
  ref: e.ref,
  ...(e.chapter === undefined ? {} : { chapter: e.chapter }),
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

type Picks = readonly QueueItem[];

/** Whether `entry` is one of a digest's in its `queue`, or of its `picks`, which play there next. */
export const digestHolds = (queue: SessionQueue, picks: Picks, entry: QueueEntry): boolean =>
  picks.some((pick) => sameEntry(pick, entry)) ||
  [queue.current, ...queued(queue)].some(
    (item) => item !== null && item.list !== undefined && sameEntry(item, entry),
  );

/** Whether any of `entries` is in `queue`, as its current item or after it, or one of its `picks`. */
const holds = (queue: SessionQueue, picks: Picks, entries: readonly QueueEntry[]): boolean =>
  [queue.current, ...queued(queue), ...picks].some(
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
