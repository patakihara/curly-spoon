/**
 * Listening sessions: one per device, made on its first use and deleted with the device. A
 * session is read and written whole, as a value the queue engine works on. Every write names the
 * revision it was made from; one made from an older revision is refused with `StaleRevision`, so
 * two tabs on one device cannot overwrite each other.
 */

import { isDeepStrictEqual } from 'node:util';
import {
  CommandResult,
  DEFAULT_SETTINGS,
  type HistoryEntry,
  type ListeningSession,
  MediaRef,
  MediaSource,
  PlayingFrom,
  PlayingFromKind,
  QueueItem,
  QueuePosition,
  QueueStyle,
  QueueType,
  RepeatMode,
} from '@auralis/schema';
import { z } from 'zod';
import type { Db } from './connection.js';

/** How long what became of a device's commands is remembered, so one sent again is known. */
export const COMMANDS_KEPT_MS = 30 * 24 * 60 * 60_000;

/** Plays kept per device; older ones are forgotten. */
export const HISTORY_KEPT = 500;

/**
 * A queue entry as the session keeps it. `walk` marks the entries of a walk Back started, which
 * Forward plays first, in queue order; across the two queues, the lowest goes first. `replayOf`
 * is the play (its `seq`) the entry plays again: it is already in history, so ending it records
 * nothing. `after`, on a current item that is no replay, is the play that played immediately
 * before it, where Back returns. `position` is where the device was in a queued entry when it was
 * last current. `list` is the digest the entry plays as an episode of; anything
 * else in that queue plays as your own. `radio` marks an episode the radio of an episode or a show picked. `again` counts how often music's repeat put the entry at the
 * queue's end once it ended. `place` is where an entry music's shuffle moved stood before, among the
 * entries of its list shuffled with it. `heard` is there once its play counts as one. `group` is the
 * whole thing it came with, by its id among its queue's `groups`; `asked` is how a person put it there,
 * absent when Play did; `called` marks one put last from the other queue, waiting to be called over
 * once that one runs out; `paused` is on its queue's current item while something plays ahead of it.
 * `addedAt` is when an episode went in, which what follows it goes by. `moved` marks one a
 * person moved among the rest of what it came with, which an edit of its list leaves there.
 */
export interface SessionItem extends QueueItem {
  walk?: number;
  replayOf?: number;
  after?: number;
  position?: QueuePosition;
  list?: string;
  radio?: true;
  place?: number;
  heard?: Heard;
  group?: string;
  asked?: 'next' | 'last';
  called?: true;
  paused?: true;
  addedAt?: number;
  moved?: true;
}

/** What is counted already of an entry's play, so none of it is counted twice. */
export interface Heard {
  /** Seconds of listening its device told by commands, of this play of it. */
  seconds: number;
  /** When it last told any (ms, by the server's clock); null when it never did. */
  toldAt: number | null;
  /** The play that reports it, by its play id; null for one told by commands alone. */
  playId: string | null;
}

/** A queue entry before it has an id: an item, and which chapter when it is a book's. */
export type QueueEntry = Omit<QueueItem, 'itemId'>;

/**
 * Autoplay's picks for one queue, worked out ahead from the item they follow (`after`): what plays,
 * in order, once that item ends with nothing queued after it. Each has the id its entry gets when it
 * plays. `picks` is empty when nothing is left.
 */
export interface AutoplayPicks {
  after: QueueEntry;
  picks: QueueItem[];
}

/**
 * Music's radio run: what the radio of `seed` answered, kept until every track has played. While a radio
 * keeps music going it is that one's, those of its songs to play.
 */
export interface RadioRun {
  seed: MediaRef;
  tracks: MediaRef[];
}

/** A show the radio of an episode or a show goes to (`recommend/podcastRadio/radio.ts`). */
const RadioShow = z.object({
  /** Its feed, as `feedKey` compares it, or its own id where it has none. */
  key: z.string(),
  feedUrl: z.string().nullable(),
  itunesId: z.string().nullable(),
  title: z.string(),
  art: z.string().nullable(),
  /** The show in the library, of one the person follows; its episodes are then the library's. */
  own: MediaRef.nullable(),
  /** It is like the seed itself, not only like one that is. */
  isNear: z.boolean(),
  /** How many of its episodes the radio picked. */
  given: z.number(),
  /** Which shows are like it has been asked. */
  isAsked: z.boolean(),
  /** It has nothing left, or could not be read. */
  isDone: z.boolean(),
});
export type RadioShow = z.infer<typeof RadioShow>;

/**
 * The spoken queue's radio run: the episodes still `ahead`, all it was `given`, the oldest first, and the
 * shows known to it, the best match first. `since` is when it all began to come round again (ms).
 */
const SpokenRun = z.object({
  ahead: z.array(MediaRef),
  given: z.array(MediaRef),
  shows: z.array(RadioShow),
  since: z.number().optional(),
});
export type SpokenRun = z.infer<typeof SpokenRun>;

/**
 * A play as the session keeps it: `after` is the play it followed, absent for one that followed
 * none. Back walks plays in the order this gives, not in `seq` order. `list` is the digest it was
 * played in, absent for a play of your own queue; `radio` marks one a radio picked; `group`, the whole thing it came with. `position` is where a chapter
 * or an episode was left last, which a replay moves. `skipped` marks an entry a jump passed over: it is
 * listed, but it never played, so it follows nothing and nothing follows it.
 */
export interface SessionPlay extends HistoryEntry {
  after?: number;
  list?: string;
  radio?: true;
  group?: string;
  position?: QueuePosition;
}

/** What a whole thing is: an album, a playlist, a show or a book by its ref, or a list by its id. */
export type GroupFrom = PlayingFrom | { kind: 'list'; list: string };

/**
 * A whole thing entries came with, what it is `from`, null for several loose songs or episodes added at
 * once, whether it is shuffled, and what a person took `out` of it by hand, absent for nothing. A queue keeps those its entries name and the one it plays from.
 */
export interface QueueGroup {
  id: string;
  from: GroupFrom | null;
  shuffled: boolean;
  out?: QueueEntry[];
}

/**
 * What keeps going once a queue has run out: a show, whose run goes on, the radio of a song, or in the
 * spoken queue of an episode or a show, or a list by its id.
 */
export type Going = { kind: 'show' | 'radio'; ref: MediaRef } | { kind: 'list'; list: string };

/**
 * What a queue plays from, as the session keeps it, and its rest. `group` is its id among the queue's
 * `groups`.
 */
export interface SessionContext {
  group: string;
  from: GroupFrom | null;
  items: SessionItem[];
}

/**
 * One queue: its current item and the device's last position in it, then what plays after it, in this
 * order: `user`, what plays right after; `context`, what it plays from, which outlives its items;
 * `line`, what is lined up; and `going`, what keeps going. `cleared` marks one Clear left with its current
 * item: nothing follows that, and `going` only says which mix or digest it is a turn of, until something is
 * played or added there.
 */
export interface SessionQueue {
  current: SessionItem | null;
  position: QueuePosition | null;
  user: SessionItem[];
  context: SessionContext | null;
  line: SessionItem[];
  going: Going | null;
  groups: QueueGroup[];
  cleared?: true;
}

/** A queue that holds nothing. */
export const emptyQueue = (): SessionQueue => ({
  current: null,
  position: null,
  user: [],
  context: null,
  line: [],
  going: null,
  groups: [],
});

/**
 * A spoken queue put aside on entering a digest's queue, with its autoplay picks: `owner` is null
 * for your own queue, or the digest's id for a digest's. Playing its current item, or its next
 * once that ended, brings it back.
 */
export interface SavedQueue {
  owner: string | null;
  queue: SessionQueue;
  autoplay: AutoplayPicks | null;
  savedAt: number;
}

/**
 * Everything a session holds that the engine changes. History is oldest first, by `seq`, and
 * append-only: Back walks it in the order things played and never takes a play out.
 */
export interface SessionValue {
  active: QueueType;
  switchAfterCurrent: QueueType | null;
  /** The person's queue style, read from their settings; saving a session leaves it alone. */
  queueStyle: QueueStyle;
  /** Whether each queue autoplays, by the person's settings; saving leaves it alone too. */
  autoplayOn: Record<QueueType, boolean>;
  queues: Record<QueueType, SessionQueue>;
  history: SessionPlay[];
  /** Whether music's queue is shuffled, and how it repeats. */
  shuffle: boolean;
  repeat: RepeatMode;
  /** The `seq` music's plays since its last Play now begin at: those its repeat plays again. */
  musicFrom: number;
  /** Each queue's autoplay picks, or null when none have been worked out for it. */
  autoplay: Record<QueueType, AutoplayPicks | null>;
  radio: RadioRun | null;
  /** That of the spoken queue; kept for as long as a radio keeps that going, or one put aside. */
  spokenRadio: SpokenRun | null;
  /** When autoplay was last worked out for the session (ms), or null when it never was. */
  autoplayAt: number | null;
  /** The digest whose queue the spoken queue is now, or null when it is your own. */
  spokenDigest: string | null;
  /** The spoken queues put aside, at most one per owner, oldest first. */
  saved: SavedQueue[];
}

export interface StoredSession extends SessionValue {
  userId: string;
  deviceId: string;
  rev: number;
  updatedAt: number;
}

/** A session as the session list shows it, before the route says which device is asking. */
export type SessionSummary = Omit<ListeningSession, 'thisDevice'>;

/** A write made from a revision that is no longer the session's. */
export class StaleRevision extends Error {
  constructor(
    readonly deviceId: string,
    readonly expected: number,
  ) {
    super(`listening session ${deviceId} has moved past revision ${expected}`);
    this.name = 'StaleRevision';
  }
}

/**
 * A save that would change, renumber or drop a stored play, or add one older than the newest
 * stored. Only new plays pushing the oldest past `HISTORY_KEPT` take a play out.
 */
export class HistoryRewritten extends Error {
  constructor(
    readonly deviceId: string,
    readonly seq: number,
  ) {
    super(`listening session ${deviceId}: play ${seq} would rewrite its history`);
    this.name = 'HistoryRewritten';
  }
}

/** A queue position saved with no current item to be a position in. */
export class PositionWithoutItem extends Error {
  constructor(
    readonly deviceId: string,
    readonly queue: QueueType,
  ) {
    super(`listening session ${deviceId}: a ${queue} position with no current item`);
    this.name = 'PositionWithoutItem';
  }
}

/** A spoken digest or saved queue owner that is not one of this person's digests. */
export class NotYourDigest extends Error {
  constructor(
    readonly deviceId: string,
    readonly listId: string,
  ) {
    super(`listening session ${deviceId}: ${listId} is not one of its person's digests`);
    this.name = 'NotYourDigest';
  }
}

/** Two saved queues of one owner (null: your own queue). */
export class DuplicateSavedQueue extends Error {
  constructor(
    readonly deviceId: string,
    readonly owner: string | null,
  ) {
    super(`listening session ${deviceId}: two saved queues of ${owner ?? 'its own'}`);
    this.name = 'DuplicateSavedQueue';
  }
}

const flag = z.union([z.literal(0), z.literal(1)]).transform((n) => n === 1);

const SessionRow = z.object({
  device_id: z.string(),
  user_id: z.string(),
  device_name: z.string(),
  active: QueueType,
  switch_after_current: QueueType.nullable(),
  /** The person's queue style; null when they never changed a setting. */
  queue_style: QueueStyle.nullable(),
  /** Their autoplay switches; null likewise. */
  autoplay_music: flag.nullable(),
  autoplay_spoken: flag.nullable(),
  rev: z.number().int().nonnegative(),
  updated_at: z.number(),
  radio_seed_source: MediaSource.nullable(),
  radio_seed_id: z.string().nullable(),
  spoken_radio: z
    .string()
    .transform((text): unknown => JSON.parse(text))
    .pipe(SpokenRun)
    .nullable(),
  autoplay_at: z.number().nullable(),
  spoken_digest: z.string().nullable(),
  shuffle: flag,
  repeat: RepeatMode,
  music_from: z.number().int().nonnegative(),
  cleared_music: flag,
  cleared_spoken: flag,
});
type SessionRow = z.infer<typeof SessionRow>;

const chapterOf = (chapter: number | null) => (chapter === null ? {} : { chapter });

const Segment = z.enum(['current', 'user', 'context', 'line']);
type Segment = z.infer<typeof Segment>;
const Asked = z.enum(['next', 'last']);

const ItemRow = z
  .object({
    queue: QueueType,
    segment: Segment,
    item_id: z.string(),
    source: MediaSource,
    upstream_id: z.string(),
    chapter: z.number().int().nonnegative().nullable(),
    position_ms: z.number().int().nonnegative().nullable(),
    position_at: z.number().int().nullable(),
    walk: z.number().int().nullable(),
    replay_of: z.number().int().nonnegative().nullable(),
    after: z.number().int().nonnegative().nullable(),
    list_id: z.string().nullable(),
    radio: flag,
    again: z.number().int().positive().nullable(),
    place: z.number().int().nonnegative().nullable(),
    heard: z.number().nonnegative().nullable(),
    heard_told_at: z.number().int().nullable(),
    heard_play: z.string().nullable(),
    group_id: z.string().nullable(),
    asked: Asked.nullable(),
    called: flag,
    paused: flag,
    added_at: z.number().int().nullable(),
    moved: flag,
  })
  .transform((row) => ({
    queue: row.queue,
    segment: row.segment,
    position:
      row.position_ms === null || row.position_at === null
        ? null
        : { ms: row.position_ms, takenAt: row.position_at },
    item: {
      itemId: row.item_id,
      ref: { source: row.source, id: row.upstream_id },
      ...chapterOf(row.chapter),
    } satisfies QueueItem,
    walk: row.walk,
    replayOf: row.replay_of,
    after: row.after,
    list: row.list_id,
    radio: row.radio,
    again: row.again,
    place: row.place,
    heard:
      row.heard === null
        ? null
        : { seconds: row.heard, toldAt: row.heard_told_at, playId: row.heard_play },
    group: row.group_id,
    asked: row.asked,
    called: row.called,
    paused: row.paused,
    addedAt: row.added_at,
    moved: row.moved,
  }));

const HistoryRow = z
  .object({
    seq: z.number().int().nonnegative(),
    queue: QueueType,
    source: MediaSource,
    upstream_id: z.string(),
    chapter: z.number().int().nonnegative().nullable(),
    played_at: z.number().int(),
    after: z.number().int().nonnegative().nullable(),
    list_id: z.string().nullable(),
    radio: flag,
    skipped: flag,
    group_id: z.string().nullable(),
    position_ms: z.number().int().nonnegative().nullable(),
    position_at: z.number().int().nullable(),
  })
  .transform((row): SessionPlay => ({
    seq: row.seq,
    queue: row.queue,
    ref: { source: row.source, id: row.upstream_id },
    ...chapterOf(row.chapter),
    playedAt: row.played_at,
    ...(row.after === null ? {} : { after: row.after }),
    ...(row.list_id === null ? {} : { list: row.list_id }),
    ...(row.radio ? { radio: true } : {}),
    ...(row.skipped ? { skipped: true } : {}),
    ...(row.group_id === null ? {} : { group: row.group_id }),
    ...(row.position_ms === null || row.position_at === null
      ? {}
      : { position: { ms: row.position_ms, takenAt: row.position_at } }),
  }));

const entryOf = (source: MediaSource, id: string, chapter: number | null): QueueEntry => ({
  ref: { source, id },
  ...chapterOf(chapter),
});

/** One of a queue's picks; the one row of a queue nothing is left for names none. */
const PickRow = z
  .object({
    queue: QueueType,
    after_source: MediaSource,
    after_upstream_id: z.string(),
    after_chapter: z.number().int().nonnegative().nullable(),
    item_id: z.string().nullable(),
    source: MediaSource.nullable(),
    upstream_id: z.string().nullable(),
    chapter: z.number().int().nonnegative().nullable(),
  })
  .transform((row) => ({
    queue: row.queue,
    after: entryOf(row.after_source, row.after_upstream_id, row.after_chapter),
    pick:
      row.item_id === null || row.source === null || row.upstream_id === null
        ? null
        : { itemId: row.item_id, ...entryOf(row.source, row.upstream_id, row.chapter) },
  }));

/** A saved queue's JSON, as `writeSaved` writes it; the store's own, so a misread throws. */
const SavedItem = QueueItem.extend({
  walk: z.number().int().optional(),
  replayOf: z.number().int().nonnegative().optional(),
  after: z.number().int().nonnegative().optional(),
  position: QueuePosition.optional(),
  list: z.string().optional(),
  radio: z.literal(true).optional(),
  place: z.number().int().nonnegative().optional(),
  heard: z
    .object({
      seconds: z.number().nonnegative(),
      toldAt: z.number().int().nullable(),
      playId: z.string().nullable(),
    })
    .optional(),
  group: z.string().optional(),
  asked: Asked.optional(),
  called: z.literal(true).optional(),
  paused: z.literal(true).optional(),
  addedAt: z.number().int().optional(),
  moved: z.literal(true).optional(),
});
const SavedEntry = QueueItem.omit({ itemId: true });
const SavedList = z.object({ kind: z.literal('list'), list: z.string() });
const SavedFrom = z.union([PlayingFrom, SavedList]);
const SavedGroup = z.object({
  id: z.string(),
  from: SavedFrom.nullable(),
  shuffled: z.boolean(),
  out: z.array(SavedEntry).optional(),
});
/**
 * One saved before queues had `line`, `going` and `groups` has none, and what it plays from no id: it
 * is the queue's only group, so any id is its own.
 */
const SavedQueueJson = z.object({
  current: SavedItem.nullable(),
  position: QueuePosition.nullable(),
  user: z.array(SavedItem),
  context: z
    .object({
      group: z.string().default('playing-from'),
      from: SavedFrom.nullable(),
      items: z.array(SavedItem),
    })
    .nullable(),
  line: z.array(SavedItem).default([]),
  going: z
    .union([z.object({ kind: z.enum(['show', 'radio']), ref: MediaRef }), SavedList])
    .nullable()
    .default(null),
  groups: z.array(SavedGroup).default([]),
  cleared: z.literal(true).optional(),
});
const SavedPicksJson = z.object({ after: SavedEntry, picks: z.array(QueueItem) });
const json = (text: string): unknown => JSON.parse(text);

const SavedRow = z
  .object({
    owner: z.string(),
    queue: z.string().transform(json).pipe(SavedQueueJson),
    autoplay: z.string().transform(json).pipe(SavedPicksJson).nullable(),
    saved_at: z.number().int(),
  })
  .transform((row): SavedQueue => ({
    owner: row.owner === '' ? null : row.owner,
    queue: row.queue,
    autoplay: row.autoplay,
    savedAt: row.saved_at,
  }));

const RadioTrackRow = z
  .object({ source: MediaSource, upstream_id: z.string() })
  .transform((row): MediaRef => ({ source: row.source, id: row.upstream_id }));

/** A session with its device's name, and its person's queue style and autoplay switches (store/settings.ts). */
const SESSION_SELECT = `
  SELECT listening_sessions.*, devices.name AS device_name, user_settings.queue_style,
    user_settings.autoplay_music, user_settings.autoplay_spoken
  FROM listening_sessions JOIN devices ON devices.id = listening_sessions.device_id
  LEFT JOIN user_settings ON user_settings.user_id = listening_sessions.user_id`;

const GroupRow = z
  .object({
    queue: QueueType,
    group_id: z.string(),
    shuffled: flag,
    playing: flag,
    taken_out: z.string().transform(json).pipe(z.array(SavedEntry)).nullable(),
  })
  .and(
    z.union([
      z.object({ kind: PlayingFromKind, source: MediaSource, upstream_id: z.string() }),
      z.object({ kind: z.literal('list'), list_id: z.string() }),
      z.object({ kind: z.null() }),
    ]),
  );

const GoingRow = z
  .object({ queue: QueueType })
  .and(
    z.union([
      z.object({ kind: z.enum(['show', 'radio']), source: MediaSource, upstream_id: z.string() }),
      z.object({ kind: z.literal('list'), list_id: z.string() }),
    ]),
  );

/** An entry as a client sees it, without what only the session keeps. */
const plain = (item: SessionItem | null): QueueItem | null =>
  item === null ? null : { itemId: item.itemId, ref: item.ref, ...chapterOf(item.chapter ?? null) };

function readRow(db: Db, userId: string, deviceId: string): SessionRow | null {
  const raw = db
    .prepare(`${SESSION_SELECT} WHERE listening_sessions.device_id = ? AND devices.user_id = ?`)
    .get(deviceId, userId);
  return raw === undefined ? null : SessionRow.parse(raw);
}

function readQueues(db: Db, row: SessionRow): Record<QueueType, SessionQueue> {
  const deviceId = row.device_id;
  const queues = { music: emptyQueue(), spoken: emptyQueue() };
  if (row.cleared_music) queues.music.cleared = true;
  if (row.cleared_spoken) queues.spoken.cleared = true;
  const rows = z
    .array(ItemRow)
    .parse(
      db
        .prepare('SELECT * FROM queue_items WHERE device_id = ? ORDER BY queue, segment, ord')
        .all(deviceId),
    );
  const groups = z
    .array(GroupRow)
    .parse(
      db.prepare('SELECT * FROM queue_groups WHERE device_id = ? ORDER BY rowid').all(deviceId),
    );
  for (const { queue, group_id: id, shuffled, playing, taken_out: out, ...row } of groups) {
    const q = queues[queue];
    const from: GroupFrom | null =
      row.kind === null
        ? null
        : row.kind === 'list'
          ? { kind: 'list', list: row.list_id }
          : { kind: row.kind, ref: { source: row.source, id: row.upstream_id } };
    q.groups.push({ id, from, shuffled, ...(out === null ? {} : { out }) });
    if (playing) q.context = { group: id, from, items: [] };
  }
  const goings = z
    .array(GoingRow)
    .parse(db.prepare('SELECT * FROM queue_going WHERE device_id = ?').all(deviceId));
  for (const { queue, ...row } of goings) {
    queues[queue].going =
      row.kind === 'list'
        ? { kind: 'list', list: row.list_id }
        : { kind: row.kind, ref: { source: row.source, id: row.upstream_id } };
  }
  for (const { queue, segment, position, item: entry, ...row } of rows) {
    const q = queues[queue];
    const item: SessionItem = {
      ...entry,
      ...(row.walk === null ? {} : { walk: row.walk }),
      ...(row.replayOf === null ? {} : { replayOf: row.replayOf }),
      ...(row.after === null ? {} : { after: row.after }),
      ...(row.list === null ? {} : { list: row.list }),
      ...(row.radio ? { radio: true } : {}),
      ...(row.again === null ? {} : { again: row.again }),
      ...(row.place === null ? {} : { place: row.place }),
      ...(row.heard === null ? {} : { heard: row.heard }),
      ...(row.group === null ? {} : { group: row.group }),
      ...(row.asked === null ? {} : { asked: row.asked }),
      ...(row.called ? { called: true } : {}),
      ...(row.paused ? { paused: true } : {}),
      ...(row.addedAt === null ? {} : { addedAt: row.addedAt }),
      ...(row.moved ? { moved: true } : {}),
    };
    if (segment === 'current') {
      q.current = item;
      q.position = position;
    } else {
      const list = segment === 'context' ? q.context?.items : q[segment];
      list?.push({ ...item, ...(position === null ? {} : { position }) });
    }
  }
  return queues;
}

function readHistory(db: Db, deviceId: string): SessionPlay[] {
  return z
    .array(HistoryRow)
    .parse(db.prepare('SELECT * FROM play_history WHERE device_id = ? ORDER BY seq').all(deviceId));
}

function readAutoplay(db: Db, deviceId: string): Record<QueueType, AutoplayPicks | null> {
  const autoplay: Record<QueueType, AutoplayPicks | null> = { music: null, spoken: null };
  const rows = z
    .array(PickRow)
    .parse(
      db.prepare('SELECT * FROM autoplay_picks WHERE device_id = ? ORDER BY ord').all(deviceId),
    );
  for (const { queue, after, pick } of rows) {
    const kept = (autoplay[queue] ??= { after, picks: [] });
    if (pick !== null) kept.picks.push(pick);
  }
  return autoplay;
}

function readSaved(db: Db, deviceId: string): SavedQueue[] {
  return z
    .array(SavedRow)
    .parse(
      db
        .prepare('SELECT * FROM saved_queues WHERE device_id = ? ORDER BY saved_at, owner')
        .all(deviceId),
    );
}

function readRadio(db: Db, row: SessionRow): RadioRun | null {
  if (row.radio_seed_source === null || row.radio_seed_id === null) return null;
  const tracks = z
    .array(RadioTrackRow)
    .parse(
      db.prepare('SELECT * FROM radio_tracks WHERE device_id = ? ORDER BY ord').all(row.device_id),
    );
  return { seed: { source: row.radio_seed_source, id: row.radio_seed_id }, tracks };
}

function stored(db: Db, row: SessionRow): StoredSession {
  return {
    userId: row.user_id,
    deviceId: row.device_id,
    active: row.active,
    switchAfterCurrent: row.switch_after_current,
    queueStyle: row.queue_style ?? DEFAULT_SETTINGS.queueStyle,
    autoplayOn: {
      music: row.autoplay_music ?? DEFAULT_SETTINGS.autoplay.music,
      spoken: row.autoplay_spoken ?? DEFAULT_SETTINGS.autoplay.spoken,
    },
    queues: readQueues(db, row),
    history: readHistory(db, row.device_id),
    shuffle: row.shuffle,
    repeat: row.repeat,
    musicFrom: row.music_from,
    autoplay: readAutoplay(db, row.device_id),
    radio: readRadio(db, row),
    spokenRadio: row.spoken_radio,
    autoplayAt: row.autoplay_at,
    spokenDigest: row.spoken_digest,
    saved: readSaved(db, row.device_id),
    rev: row.rev,
    updatedAt: row.updated_at,
  };
}

/**
 * This device's session, made empty on its first use: music active, YouTube Music style. Null
 * when the device is not this user's.
 */
export function openSession(
  db: Db,
  userId: string,
  deviceId: string,
  now: number = Date.now(),
): StoredSession | null {
  db.prepare(
    `INSERT INTO listening_sessions (device_id, user_id, active, rev, updated_at)
     SELECT id, user_id, 'music', 0, ? FROM devices WHERE id = ? AND user_id = ?
     ON CONFLICT (device_id) DO NOTHING`,
  ).run(now, deviceId, userId);
  const row = readRow(db, userId, deviceId);
  return row === null ? null : stored(db, row);
}

/** Every session this user has, one per device, oldest device first. */
export function listSessions(db: Db, userId: string): SessionSummary[] {
  const rows = z
    .array(SessionRow)
    .parse(
      db
        .prepare(`${SESSION_SELECT} WHERE devices.user_id = ? ORDER BY devices.created_at`)
        .all(userId),
    );
  return rows.map((row) => {
    const queues = readQueues(db, row);
    return {
      deviceId: row.device_id,
      deviceName: row.device_name,
      active: row.active,
      switchAfterCurrent: row.switch_after_current,
      currents: { music: plain(queues.music.current), spoken: plain(queues.spoken.current) },
      rev: row.rev,
      updatedAt: row.updated_at,
    };
  });
}

/** A play as `userPlays` answers it: one of the user's plays, with the device it was made on. */
export interface UserPlay extends SessionPlay {
  deviceId: string;
}

/**
 * Every play on each of this user's devices, newest first: by when it was played, then by
 * device, then newest play of the device first. What a jump passed over never played, so it is not
 * among them.
 */
export function userPlays(db: Db, userId: string): UserPlay[] {
  const rows = z.array(z.object({ device_id: z.string() }).and(HistoryRow)).parse(
    db
      .prepare(
        `SELECT play_history.* FROM play_history
         JOIN devices ON devices.id = play_history.device_id
         WHERE devices.user_id = ? AND NOT play_history.skipped
         ORDER BY played_at DESC, device_id, seq DESC`,
      )
      .all(userId),
  );
  return rows.map(({ device_id, ...play }) => ({ deviceId: device_id, ...play }));
}

/**
 * The current and queued entries of the digest's queue each of this user's devices plays now, as
 * its spoken queue, and what a radio picked in it. A digest's queue put aside does not count, and only entries
 * that play as the digest's do: anything else in that queue plays as your own.
 */
export function digestQueued(db: Db, userId: string): MediaRef[] {
  return z
    .array(ItemRow)
    .parse(
      db
        .prepare(
          `SELECT queue_items.* FROM queue_items
           JOIN listening_sessions ON listening_sessions.device_id = queue_items.device_id
           WHERE listening_sessions.user_id = ? AND queue_items.queue = 'spoken'
             AND (queue_items.radio = 1 OR
               listening_sessions.spoken_digest IS NOT NULL AND queue_items.list_id IS NOT NULL)
           ORDER BY queue_items.device_id, queue_items.segment, queue_items.ord`,
        )
        .all(userId),
    )
    .map((row) => row.item.ref);
}

/** What each device's spoken queue, changed `since` then, plays now that the mix `list` keeps going. */
export function playingFrom(db: Db, list: string, since: number): MediaRef[] {
  return z.array(z.object({ source: MediaSource, id: z.string() })).parse(
    db
      .prepare(
        `SELECT i.source, i.upstream_id AS id FROM queue_items i
           JOIN queue_going g ON g.device_id = i.device_id AND g.queue = i.queue
           JOIN listening_sessions s ON s.device_id = i.device_id
           WHERE g.list_id = ? AND i.queue = 'spoken' AND i.segment = 'current'
             AND s.updated_at >= ?`,
      )
      .all(list, since),
  );
}

/** The spoken queue's radio run as it is stored: nothing once no spoken queue goes by a radio. */
const spokenRunOf = ({ queues, saved, spokenRadio }: SessionValue): string | null =>
  spokenRadio !== null &&
  [queues.spoken, ...saved.map(({ queue }) => queue)].some(({ going }) => going?.kind === 'radio')
    ? JSON.stringify(spokenRadio)
    : null;

/**
 * Writes this device's session whole, made from revision `rev`, and answers it at the next
 * revision. Throws `StaleRevision` when the session has moved past `rev`; null when the device
 * is not this user's or has no session yet. History keeps its newest `HISTORY_KEPT` plays. A
 * spoken digest or saved queue owner that is not this user's digest is refused with
 * `NotYourDigest`, two saved queues of one owner with `DuplicateSavedQueue`.
 */
export function saveSession(
  db: Db,
  userId: string,
  deviceId: string,
  rev: number,
  value: SessionValue,
  now: number = Date.now(),
): StoredSession | null {
  return db.transaction(() => {
    checkDigests(db, userId, deviceId, value);
    const changed = db
      .prepare(
        `UPDATE listening_sessions
         SET active = ?, switch_after_current = ?, rev = rev + 1,
           updated_at = ?, radio_seed_source = ?, radio_seed_id = ?, spoken_radio = ?, autoplay_at = ?,
           spoken_digest = ?, shuffle = ?, repeat = ?, music_from = ?, cleared_music = ?,
           cleared_spoken = ?
         WHERE device_id = ? AND user_id = ? AND rev = ?`,
      )
      .run(
        value.active,
        value.switchAfterCurrent,
        now,
        value.radio?.seed.source ?? null,
        value.radio?.seed.id ?? null,
        spokenRunOf(value),
        value.autoplayAt,
        value.spokenDigest,
        Number(value.shuffle),
        value.repeat,
        value.musicFrom,
        Number(value.queues.music.cleared ?? false),
        Number(value.queues.spoken.cleared ?? false),
        deviceId,
        userId,
        rev,
      ).changes;
    if (changed === 0) {
      if (readRow(db, userId, deviceId) === null) return null;
      throw new StaleRevision(deviceId, rev);
    }
    writeQueues(db, deviceId, value.queues);
    writeHistory(db, deviceId, value.history);
    writeAutoplay(db, deviceId, value.autoplay, value.radio);
    writeSaved(db, deviceId, value.saved);
    const row = readRow(db, userId, deviceId);
    if (row === null) throw new Error('invariant: the session just written is missing');
    return stored(db, row);
  })();
}

/**
 * Keeps autoplay's picks, the radio runs and when autoplay ran, worked out from revision
 * `rev`, without moving the revision: they are no change to what is queued. Nothing is written,
 * and false answered, when the session has moved past `rev` (the change that moved it works the
 * picks out again) or the device is not this user's.
 */
export function saveAutoplay(
  db: Db,
  userId: string,
  deviceId: string,
  rev: number,
  value: SessionValue,
): boolean {
  return db.transaction(() => {
    const changed = db
      .prepare(
        `UPDATE listening_sessions SET radio_seed_source = ?, radio_seed_id = ?, spoken_radio = ?, autoplay_at = ?
         WHERE device_id = ? AND user_id = ? AND rev = ?`,
      )
      .run(
        value.radio?.seed.source ?? null,
        value.radio?.seed.id ?? null,
        spokenRunOf(value),
        value.autoplayAt,
        deviceId,
        userId,
        rev,
      ).changes;
    if (changed === 0) return false;
    writeAutoplay(db, deviceId, value.autoplay, value.radio);
    return true;
  })();
}

/**
 * Keeps where this device is in the entry `itemId` of `queue`, its current one or a queued one, without
 * moving the revision. False when the queue does not hold it, or the device is not this user's.
 */
export function savePosition(
  db: Db,
  userId: string,
  deviceId: string,
  queue: QueueType,
  itemId: string,
  position: QueuePosition,
): boolean {
  return (
    db
      .prepare(
        `UPDATE queue_items SET position_ms = ?, position_at = ?
         WHERE device_id = ? AND queue = ? AND item_id = ?
           AND EXISTS (SELECT 1 FROM listening_sessions
             WHERE device_id = queue_items.device_id AND user_id = ?)`,
      )
      .run(position.ms, position.takenAt, deviceId, queue, itemId, userId).changes > 0
  );
}

const heardColumns = (heard: Heard | undefined) => [
  heard?.seconds ?? null,
  heard?.toldAt ?? null,
  heard?.playId ?? null,
];

/** Keeps what is counted of an entry's play, as `savePosition` keeps where the device is in it. */
export function saveHeard(
  db: Db,
  userId: string,
  deviceId: string,
  queue: QueueType,
  itemId: string,
  heard: Heard,
): void {
  db.prepare(
    `UPDATE queue_items SET heard = ?, heard_told_at = ?, heard_play = ?
     WHERE device_id = ? AND queue = ? AND item_id = ?
       AND EXISTS (SELECT 1 FROM listening_sessions
         WHERE device_id = queue_items.device_id AND user_id = ?)`,
  ).run(...heardColumns(heard), deviceId, queue, itemId, userId);
}

function writeQueues(db: Db, deviceId: string, queues: Record<QueueType, SessionQueue>): void {
  for (const table of ['queue_items', 'queue_groups', 'queue_going']) {
    db.prepare(`DELETE FROM ${table} WHERE device_id = ?`).run(deviceId);
  }
  const insert = db.prepare(
    `INSERT INTO queue_items (device_id, queue, segment, ord, item_id, source, upstream_id,
       chapter, position_ms, position_at, walk, replay_of, after, list_id, radio, again, place, heard,
       heard_told_at, heard_play, group_id, asked, called, paused, added_at, moved)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const insertGroup = db.prepare(
    `INSERT INTO queue_groups (device_id, queue, group_id, kind, source, upstream_id, list_id,
       shuffled, playing, taken_out)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const insertGoing = db.prepare(
    `INSERT INTO queue_going (device_id, queue, kind, source, upstream_id, list_id)
     VALUES (?, ?, ?, ?, ?, ?)`,
  );
  for (const type of QueueType.options) {
    const q = keptQueue(deviceId, type, queues[type]);
    const put = (
      segment: Segment,
      items: readonly SessionItem[],
      position = (item: SessionItem) => item.position,
    ) =>
      items.forEach((item, ord) =>
        insert.run(
          deviceId,
          type,
          segment,
          ord,
          item.itemId,
          item.ref.source,
          item.ref.id,
          item.chapter ?? null,
          position(item)?.ms ?? null,
          position(item)?.takenAt ?? null,
          item.walk ?? null,
          item.replayOf ?? null,
          item.after ?? null,
          item.list ?? null,
          Number(item.radio ?? false),
          item.again ?? null,
          item.place ?? null,
          ...heardColumns(item.heard),
          item.group ?? null,
          item.asked ?? null,
          Number(item.called ?? false),
          Number(item.paused ?? false),
          item.addedAt ?? null,
          Number(item.moved ?? false),
        ),
      );
    put('current', q.current === null ? [] : [q.current], () => q.position ?? undefined);
    put('user', q.user);
    put('context', q.context?.items ?? []);
    put('line', q.line);
    const { context } = q;
    const playing = q.groups.find(({ id }) => id === context?.group);
    const from: QueueGroup[] =
      context === null
        ? []
        : [{ shuffled: false, ...playing, id: context.group, from: context.from }];
    const others = q.groups.filter((group) => group !== playing);
    for (const { id, from: of, shuffled, out } of [...others, ...from]) {
      const ref = of === null || of.kind === 'list' ? null : of.ref;
      insertGroup.run(
        deviceId,
        type,
        id,
        of?.kind ?? null,
        ref?.source ?? null,
        ref?.id ?? null,
        of?.kind === 'list' ? of.list : null,
        Number(shuffled),
        Number(id === context?.group),
        out === undefined ? null : JSON.stringify(out),
      );
    }
    if (q.going !== null) {
      const { going } = q;
      const ref = going.kind === 'list' ? null : going.ref;
      const list = going.kind === 'list' ? going.list : null;
      insertGoing.run(deviceId, type, going.kind, ref?.source ?? null, ref?.id ?? null, list);
    }
  }
}

function writeAutoplay(
  db: Db,
  deviceId: string,
  autoplay: Record<QueueType, AutoplayPicks | null>,
  radio: RadioRun | null,
): void {
  db.prepare('DELETE FROM autoplay_picks WHERE device_id = ?').run(deviceId);
  db.prepare('DELETE FROM radio_tracks WHERE device_id = ?').run(deviceId);
  const insertPick = db.prepare(
    `INSERT INTO autoplay_picks (device_id, queue, ord, after_source, after_upstream_id,
       after_chapter, item_id, source, upstream_id, chapter)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const queue of QueueType.options) {
    const kept = autoplay[queue];
    if (kept === null) continue;
    const { after, picks } = kept;
    (picks.length === 0 ? [null] : picks).forEach((pick, ord) =>
      insertPick.run(
        deviceId,
        queue,
        ord,
        after.ref.source,
        after.ref.id,
        after.chapter ?? null,
        pick?.itemId ?? null,
        pick?.ref.source ?? null,
        pick?.ref.id ?? null,
        pick?.chapter ?? null,
      ),
    );
  }
  const insertTrack = db.prepare(
    'INSERT INTO radio_tracks (device_id, ord, source, upstream_id) VALUES (?, ?, ?, ?)',
  );
  radio?.tracks.forEach((track, ord) => insertTrack.run(deviceId, ord, track.source, track.id));
}

/** Every digest a session names, as its spoken queue's or a saved queue's, is its person's own. */
function checkDigests(db: Db, userId: string, deviceId: string, value: SessionValue): void {
  const digests = new Set(
    z
      .array(z.object({ id: z.string() }))
      .parse(db.prepare("SELECT id FROM lists WHERE user_id = ? AND kind = 'digest'").all(userId))
      .map((r) => r.id),
  );
  const named = [value.spokenDigest, ...value.saved.map((q) => q.owner)];
  for (const id of named) {
    if (id !== null && !digests.has(id)) throw new NotYourDigest(deviceId, id);
  }
}

/**
 * One entry as the store keeps it: only a current one follows a play, and only a queued one has a place
 * in a walk or a shuffle, waits paused, was moved there, or has a position of its own, as the queue's `position` is the
 * current one's.
 */
function kept(item: SessionItem, current: boolean): SessionItem {
  const { after, walk, position, place, paused, moved, ...always } = item;
  return {
    ...always,
    ...(current
      ? { ...(after === undefined ? {} : { after }) }
      : {
          ...(walk === undefined ? {} : { walk }),
          ...(position === undefined ? {} : { position }),
          ...(place === undefined ? {} : { place }),
          ...(paused === undefined ? {} : { paused }),
          ...(moved === undefined ? {} : { moved }),
        }),
  };
}

/**
 * A queue as the store keeps it, live or saved: its entries, and only the groups they name and the one
 * it plays from. Refuses a position with no current item.
 */
export function keptQueue(deviceId: string, type: QueueType, q: SessionQueue): SessionQueue {
  if (q.current === null && q.position !== null) throw new PositionWithoutItem(deviceId, type);
  const list = (items: readonly SessionItem[]) => items.map((item) => kept(item, false));
  const named = new Set([
    q.context?.group,
    ...[q.current, ...q.user, ...(q.context?.items ?? []), ...q.line].map((item) => item?.group),
  ]);
  return {
    current: q.current === null ? null : kept(q.current, true),
    position: q.position,
    user: list(q.user),
    context: q.context === null ? null : { ...q.context, items: list(q.context.items) },
    line: list(q.line),
    going: q.going,
    groups: q.groups.filter(({ id }) => named.has(id)),
    ...(q.cleared ? { cleared: true } : {}),
  };
}

function writeSaved(db: Db, deviceId: string, saved: readonly SavedQueue[]): void {
  db.prepare('DELETE FROM saved_queues WHERE device_id = ?').run(deviceId);
  const insert = db.prepare(
    'INSERT INTO saved_queues (device_id, owner, queue, autoplay, saved_at) VALUES (?, ?, ?, ?, ?)',
  );
  const owners = new Set<string | null>();
  for (const { owner, queue, autoplay, savedAt } of saved) {
    if (owners.has(owner)) throw new DuplicateSavedQueue(deviceId, owner);
    owners.add(owner);
    insert.run(
      deviceId,
      owner ?? '',
      JSON.stringify(keptQueue(deviceId, 'spoken', queue)),
      autoplay === null ? null : JSON.stringify(autoplay),
      savedAt,
    );
  }
}

/** A play as stored: an absent chapter and an undefined one are the same play, wherever it was left since. */
const samePlay = (a: SessionPlay, b: SessionPlay) =>
  a.seq === b.seq &&
  a.queue === b.queue &&
  a.ref.source === b.ref.source &&
  a.ref.id === b.ref.id &&
  (a.chapter ?? null) === (b.chapter ?? null) &&
  a.playedAt === b.playedAt &&
  (a.after ?? null) === (b.after ?? null) &&
  (a.list ?? null) === (b.list ?? null) &&
  (a.radio ?? false) === (b.radio ?? false) &&
  (a.skipped ?? false) === (b.skipped ?? false) &&
  (a.group ?? null) === (b.group ?? null);

/**
 * History is append-only, and callers number the plays they append (the store does not). A save
 * names every stored play unchanged and adds new ones numbered past the newest stored, in order;
 * the only plays it may leave out are the oldest, as many as its new plays push past
 * `HISTORY_KEPT`. Anything else is refused with `HistoryRewritten`, whole. Where a play was left alone moves.
 */
function writeHistory(db: Db, deviceId: string, history: readonly SessionPlay[]): void {
  const before = readHistory(db, deviceId);
  const had = new Map(before.map((h) => [h.seq, h]));
  let newest = before.at(-1)?.seq ?? -1;
  const added: SessionPlay[] = [];
  const left: SessionPlay[] = [];
  for (const h of [...history].sort((a, b) => a.seq - b.seq)) {
    const stored = had.get(h.seq);
    if (stored !== undefined) {
      if (!samePlay(stored, h)) throw new HistoryRewritten(deviceId, h.seq);
      if (!isDeepStrictEqual(stored.position, h.position)) left.push(h);
    } else if (h.seq <= newest) {
      throw new HistoryRewritten(deviceId, h.seq);
    } else {
      added.push(h);
      newest = h.seq;
    }
  }
  const named = new Set(history.map((h) => h.seq));
  const dropped = before.filter((h) => !named.has(h.seq));
  const pushedOut = Math.max(0, before.length + added.length - HISTORY_KEPT);
  const firstKept = before.findIndex((h) => named.has(h.seq));
  if (dropped.length > pushedOut || (firstKept !== -1 && firstKept !== dropped.length)) {
    throw new HistoryRewritten(deviceId, dropped[0]!.seq);
  }
  const insert = db.prepare(
    `INSERT INTO play_history (device_id, seq, queue, source, upstream_id, chapter, played_at,
       after, list_id, radio, skipped, group_id, position_ms, position_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const h of added.slice(-HISTORY_KEPT)) {
    insert.run(
      deviceId,
      h.seq,
      h.queue,
      h.ref.source,
      h.ref.id,
      h.chapter ?? null,
      h.playedAt,
      h.after ?? null,
      h.list ?? null,
      Number(h.radio ?? false),
      Number(h.skipped ?? false),
      h.group ?? null,
      h.position?.ms ?? null,
      h.position?.takenAt ?? null,
    );
  }
  const leave = db.prepare(
    'UPDATE play_history SET position_ms = ?, position_at = ? WHERE device_id = ? AND seq = ?',
  );
  for (const { seq, position } of left) {
    leave.run(position?.ms ?? null, position?.takenAt ?? null, deviceId, seq);
  }
  db.prepare(
    `DELETE FROM play_history WHERE device_id = ? AND seq NOT IN
       (SELECT seq FROM play_history WHERE device_id = ? ORDER BY seq DESC LIMIT ?)`,
  ).run(deviceId, deviceId, HISTORY_KEPT);
}

const AnsweredRow = z
  .object({ result: z.string().transform(json).pipe(CommandResult) })
  .transform((row) => row.result);

/** What became of those of `ids` this device sent before, by id, as `rememberCommands` keeps it. */
export function answeredCommands(
  db: Db,
  deviceId: string,
  ids: readonly string[],
): Map<string, CommandResult> {
  const find = db.prepare('SELECT result FROM answered_commands WHERE device_id = ? AND id = ?');
  return new Map(
    ids.flatMap((id) => {
      const row = find.get(deviceId, id);
      return row === undefined ? [] : [[id, AnsweredRow.parse(row)] as const];
    }),
  );
}

/**
 * Remembers what became of this device's commands, for `COMMANDS_KEPT_MS`, and forgets those older.
 * Call it in the transaction that saves what they changed.
 */
export function rememberCommands(
  db: Db,
  deviceId: string,
  results: readonly CommandResult[],
  now: number = Date.now(),
): void {
  db.prepare('DELETE FROM answered_commands WHERE device_id = ? AND answered_at < ?').run(
    deviceId,
    now - COMMANDS_KEPT_MS,
  );
  const insert = db.prepare(
    `INSERT OR REPLACE INTO answered_commands (device_id, id, result, answered_at)
     VALUES (?, ?, ?, ?)`,
  );
  for (const result of results) insert.run(deviceId, result.id, JSON.stringify(result), now);
}
