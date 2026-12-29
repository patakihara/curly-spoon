/**
 * Each person's lists that aren't queues: listening lists and mixes of books and shows, podcast
 * playlists of episodes, and digests over shows. The Digest, over every subscription, is made once per person
 * and stays: it cannot be renamed, given shows or deleted, only turned to play newest first. In Progress, a
 * mix whose titles Auralis keeps (`lists/inProgress.ts`), stays as it does. Also
 * the episodes Auralis marked played for a person, newest mark kept, and whether Audiobookshelf
 * took it. Only the store's rules live
 * here; which entries a list may hold, and what its digest rule picks, are the lists code's.
 */
import { randomUUID } from 'node:crypto';
import {
  EpisodeOrder,
  LIST_ENTRIES_MAX,
  ListKind,
  type MediaRef,
  mediaRefKey,
  MediaSource,
} from '@auralis/schema';
import { z } from 'zod';
import type { Db } from './connection.js';
import { dropDigestRuns } from './runs.js';

/** The name The Digest is made with. */
export const THE_DIGEST_NAME = 'The Digest';

/** The name of the mix of what a person is in the middle of. */
export const IN_PROGRESS_NAME = 'In Progress';

/** The name a listening list is made with, for a book that joins one when a person has none. */
export const LISTENING_LIST_NAME = 'Listening list';

export interface StoredList {
  id: string;
  userId: string;
  kind: ListKind;
  name: string;
  /** True for The Digest alone. */
  theDigest: boolean;
  /** True for In Progress alone. */
  inProgress: boolean;
  /** A digest's play order; null on every other list. */
  order: EpisodeOrder | null;
  /** A list's entries in order, or a custom digest's shows; The Digest's are always empty. */
  items: MediaRef[];
  createdAt: number;
  updatedAt: number;
}

/** A change The Digest and In Progress refuse: a new name, chosen shows or titles, or deletion. */
export class FixedList extends Error {
  constructor(readonly listId: string) {
    super(`list ${listId} is Auralis's own, which keeps its name and what it holds`);
    this.name = 'FixedList';
  }
}

const ListRow = z.object({
  id: z.string(),
  user_id: z.string(),
  kind: ListKind,
  name: z.string(),
  all_shows: z.union([z.literal(0), z.literal(1)]),
  in_progress: z.union([z.literal(0), z.literal(1)]),
  play_order: EpisodeOrder.nullable(),
  created_at: z.number().int(),
  updated_at: z.number().int(),
});
type ListRow = z.infer<typeof ListRow>;

const isFixed = (row: ListRow) => row.all_shows === 1 || row.in_progress === 1;

const ItemRow = z
  .object({ source: MediaSource, upstream_id: z.string() })
  .transform((row): MediaRef => ({ source: row.source, id: row.upstream_id }));

/** A list's entries, in order. */
export const itemsOf = (db: Db, listId: string): MediaRef[] =>
  z
    .array(ItemRow)
    .parse(db.prepare('SELECT * FROM list_items WHERE list_id = ? ORDER BY ord').all(listId));

const stored = (db: Db, row: ListRow): StoredList => ({
  id: row.id,
  userId: row.user_id,
  kind: row.kind,
  name: row.name,
  theDigest: row.all_shows === 1,
  inProgress: row.in_progress === 1,
  order: row.play_order,
  items: itemsOf(db, row.id),
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

function readRow(db: Db, userId: string, id: string): ListRow | null {
  const raw = db.prepare('SELECT * FROM lists WHERE id = ? AND user_id = ?').get(id, userId);
  return raw === undefined ? null : ListRow.parse(raw);
}

/**
 * How an entry came on its list: with its import, by the person, or by the person and with the import too,
 * which then says its place.
 */
export const CAME = { imported: 0, byHand: 1, both: 2 } as const;

const PlacedRow = z.object({
  ord: z.number().int(),
  source: MediaSource,
  upstream_id: z.string(),
  came: z.union([z.literal(CAME.imported), z.literal(CAME.byHand), z.literal(CAME.both)]),
});

/** A list's entries, in order, with how each came on it. */
export const placedItems = (db: Db, listId: string) =>
  z
    .array(PlacedRow)
    .parse(db.prepare('SELECT * FROM list_items WHERE list_id = ? ORDER BY ord').all(listId))
    .map(({ upstream_id: id, source, came }) => ({ ref: { source, id }, came }));

/** Writes a list's entries; one it had keeps how it came, and any other is the person's own. */
function writeItems(db: Db, listId: string, items: readonly MediaRef[]): void {
  const had = new Map(placedItems(db, listId).map(({ ref, came }) => [mediaRefKey(ref), came]));
  db.prepare('DELETE FROM list_items WHERE list_id = ?').run(listId);
  const insert = db.prepare(
    'INSERT INTO list_items (list_id, ord, source, upstream_id, came) VALUES (?, ?, ?, ?, ?)',
  );
  items.forEach((ref, ord) =>
    insert.run(listId, ord, ref.source, ref.id, had.get(mediaRefKey(ref)) ?? CAME.byHand),
  );
}

/**
 * Puts a song an import found on its list, after those it found before and so ahead of the person's own.
 * One of the person's own moves there (`moved`). Null when the import put it on already.
 */
export function placeImported(db: Db, listId: string, song: MediaRef): 'new' | 'moved' | null {
  const [held] = z
    .array(PlacedRow)
    .parse(
      db
        .prepare('SELECT * FROM list_items WHERE list_id = ? AND source = ? AND upstream_id = ?')
        .all(listId, song.source, song.id),
    );
  if (held !== undefined && held.came !== CAME.byHand) return null;
  if (held !== undefined) {
    db.prepare('DELETE FROM list_items WHERE list_id = ? AND ord = ?').run(listId, held.ord);
  }
  const { place } = z
    .object({ place: z.number().int() })
    .parse(
      db
        .prepare(
          `SELECT COALESCE(MAX(ord) + 1, 0) AS place FROM list_items WHERE list_id = ? AND came <> ?`,
        )
        .get(listId, CAME.byHand),
    );
  const after = z
    .array(z.object({ ord: z.number().int() }))
    .parse(
      db
        .prepare('SELECT ord FROM list_items WHERE list_id = ? AND ord >= ? ORDER BY ord DESC')
        .all(listId, place),
    );
  // From the end, so no two are ever at one place.
  const back = db.prepare('UPDATE list_items SET ord = ord + 1 WHERE list_id = ? AND ord = ?');
  for (const { ord } of after) back.run(listId, ord);
  db.prepare(
    'INSERT INTO list_items (list_id, ord, source, upstream_id, came) VALUES (?, ?, ?, ?, ?)',
  ).run(listId, place, song.source, song.id, held === undefined ? CAME.imported : CAME.both);
  return held === undefined ? 'new' : 'moved';
}

/** Leaves a list only the person's own entries, for its import to run again. */
export function dropImported(db: Db, listId: string): void {
  db.prepare('DELETE FROM list_items WHERE list_id = ? AND came = ?').run(listId, CAME.imported);
  db.prepare('UPDATE list_items SET came = ? WHERE list_id = ?').run(CAME.byHand, listId);
}

/** This person's The Digest, made oldest first on the first ask. */
export function ensureTheDigest(db: Db, userId: string, now: number = Date.now()): StoredList {
  db.prepare(
    `INSERT INTO lists (id, user_id, kind, name, all_shows, play_order, created_at, updated_at)
     VALUES (?, ?, 'digest', ?, 1, 'oldest', ?, ?)
     ON CONFLICT (user_id) WHERE all_shows = 1 DO NOTHING`,
  ).run(randomUUID(), userId, THE_DIGEST_NAME, now, now);
  const raw = db.prepare('SELECT * FROM lists WHERE user_id = ? AND all_shows = 1').get(userId);
  return stored(db, ListRow.parse(raw));
}

/** This person's In Progress, made with nothing in it on the first ask. */
export function ensureInProgress(db: Db, userId: string, now: number): StoredList {
  db.prepare(
    `INSERT INTO lists (id, user_id, kind, name, in_progress, created_at, updated_at)
     VALUES (?, ?, 'mix', ?, 1, ?, ?)
     ON CONFLICT (user_id) WHERE in_progress = 1 DO NOTHING`,
  ).run(randomUUID(), userId, IN_PROGRESS_NAME, now, now);
  const raw = db.prepare('SELECT * FROM lists WHERE user_id = ? AND in_progress = 1').get(userId);
  return stored(db, ListRow.parse(raw));
}

/** A new list of this person's, never one of Auralis's own; a digest plays oldest first unless told. */
export function createList(
  db: Db,
  userId: string,
  list: { kind: ListKind; name: string; order?: EpisodeOrder; items?: readonly MediaRef[] },
  now: number = Date.now(),
): StoredList {
  const id = randomUUID();
  const order = list.kind === 'digest' ? (list.order ?? 'oldest') : null;
  return db.transaction(() => {
    db.prepare(
      `INSERT INTO lists (id, user_id, kind, name, all_shows, play_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, 0, ?, ?, ?)`,
    ).run(id, userId, list.kind, list.name, order, now, now);
    writeItems(db, id, list.items ?? []);
    return stored(db, readRow(db, userId, id)!);
  })();
}

/** This person's lists: The Digest first, then In Progress, then the rest, oldest first; made at one moment, in the order made. */
export function listLists(db: Db, userId: string): StoredList[] {
  const rows = z.array(ListRow).parse(
    db
      .prepare(
        `SELECT * FROM lists WHERE user_id = ?
           ORDER BY all_shows DESC, in_progress DESC, created_at, rowid`,
      )
      .all(userId),
  );
  return rows.map((row) => stored(db, row));
}

/** The listening list autoplay plays from: the oldest of this person's; null when they have none. */
export function listeningList(db: Db, userId: string): StoredList | null {
  const raw = db
    .prepare(
      `SELECT * FROM lists WHERE user_id = ? AND kind = 'listening' ORDER BY created_at, rowid LIMIT 1`,
    )
    .get(userId);
  return raw === undefined ? null : stored(db, ListRow.parse(raw));
}

/**
 * Puts a book at the top of the listening list autoplay plays from, made when there is none; one on it
 * already moves up. False for a full list, which it would push an entry off.
 */
export function joinListeningList(db: Db, userId: string, book: MediaRef, now: number): boolean {
  return db.transaction(() => {
    const list =
      listeningList(db, userId) ??
      createList(db, userId, { kind: 'listening', name: LISTENING_LIST_NAME }, now);
    const rest = list.items.filter(({ source, id }) => source !== book.source || id !== book.id);
    if (rest.length >= LIST_ENTRIES_MAX) return false;
    setListItems(db, userId, list.id, [book, ...rest], now);
    return true;
  })();
}

/** One of this person's lists; null when there is none of theirs by that id. */
export function getList(db: Db, userId: string, id: string): StoredList | null {
  const row = readRow(db, userId, id);
  return row === null ? null : stored(db, row);
}

/** The name of one of this person's lists; null when there is none of theirs by that id. */
export const listName = (db: Db, userId: string, id: string): string | null =>
  readRow(db, userId, id)?.name ?? null;

/**
 * Renames a list, or changes a digest's order, whose runs start afresh then. Throws `FixedList` on renaming one of Auralis's own; null
 * when the list is not this person's.
 */
export function updateList(
  db: Db,
  userId: string,
  id: string,
  change: { name?: string; order?: EpisodeOrder },
  now: number = Date.now(),
): StoredList | null {
  return db.transaction(() => {
    const row = readRow(db, userId, id);
    if (row === null) return null;
    if (isFixed(row) && change.name !== undefined) throw new FixedList(id);
    // A run goes on in the order it began in.
    if (change.order !== undefined && change.order !== row.play_order) dropDigestRuns(db, id);
    db.prepare('UPDATE lists SET name = ?, play_order = ?, updated_at = ? WHERE id = ?').run(
      change.name ?? row.name,
      change.order ?? row.play_order,
      now,
      id,
    );
    return stored(db, readRow(db, userId, id)!);
  })();
}

/**
 * Sets a list's entries, or a custom digest's shows, whole and in order. Throws `FixedList` on one of
 * Auralis's own; null when the list is not this person's.
 */
export function setListItems(
  db: Db,
  userId: string,
  id: string,
  items: readonly MediaRef[],
  now: number = Date.now(),
): StoredList | null {
  return db.transaction(() => {
    const row = readRow(db, userId, id);
    if (row === null) return null;
    if (isFixed(row)) throw new FixedList(id);
    return setItems(db, row, items, now);
  })();
}

/** Sets the titles of this person's In Progress, which they have. */
export function setInProgress(
  db: Db,
  userId: string,
  titles: readonly MediaRef[],
  now: number,
): StoredList {
  return db.transaction(() => {
    const { id } = ensureInProgress(db, userId, now);
    return setItems(db, readRow(db, userId, id)!, titles.slice(0, LIST_ENTRIES_MAX), now);
  })();
}

/** Sets a list's entries, whose list it may be asked before; within a transaction. */
function setItems(db: Db, row: ListRow, items: readonly MediaRef[], now: number): StoredList {
  const { id } = row;
  if (row.kind === 'mix' || row.kind === 'digest') {
    // A digest's shows are in no order of their own.
    reworkTurns(db, id, itemsOf(db, id), items, { inOrder: row.kind === 'mix' });
  }
  if (row.kind === 'digest') {
    dropDigestRuns(
      db,
      id,
      items.map((ref) => ref.id),
    );
  }
  writeItems(db, id, items);
  db.prepare('UPDATE lists SET updated_at = ? WHERE id = ?').run(now, id);
  return stored(db, { ...row, updated_at: now });
}

/** Adds one entry to the end of a list, as `setListItems` does. */
export function addListItem(
  db: Db,
  userId: string,
  id: string,
  ref: MediaRef,
  now: number = Date.now(),
): StoredList | null {
  return db.transaction(() => {
    const list = getList(db, userId, id);
    return list === null ? null : setListItems(db, userId, id, [...list.items, ref], now);
  })();
}

/**
 * Deletes one of this person's lists, with a mix's turns and a digest's runs; false when there is none of
 * theirs by that id. Throws `FixedList` on one of Auralis's own. The queues that hold something of it are to have
 * forgotten it by then (`queues/followList.ts`).
 */
export function deleteList(db: Db, userId: string, id: string): boolean {
  const row = readRow(db, userId, id);
  if (row === null) return false;
  if (isFixed(row)) throw new FixedList(id);
  db.prepare('DELETE FROM lists WHERE id = ?').run(id);
  return true;
}

/**
 * Whose turn it is in a mix, by the title's id, the lowest first: a count that goes up as turns end, no
 * time. Below 0 is one whose turn began and is not over, the last begun lowest. None had no turn yet.
 */
export function turnsOf(db: Db, listId: string): Map<string, number> {
  const rows = z
    .array(z.object({ title_id: z.string(), turned: z.number().int() }))
    .parse(db.prepare('SELECT title_id, turned FROM mix_turns WHERE list_id = ?').all(listId));
  return new Map(rows.map((row) => [row.title_id, row.turned]));
}

function setTurn(db: Db, listId: string, titleId: string, turned: number): void {
  db.prepare(
    `INSERT INTO mix_turns (list_id, title_id, turned) VALUES (?, ?, ?)
     ON CONFLICT (list_id, title_id) DO UPDATE SET turned = excluded.turned`,
  ).run(listId, titleId, turned);
}

/** Notes that the turn of the title `titleId` of a mix ended, after every other so far. */
export const endTurn = (db: Db, listId: string, titleId: string): void =>
  setTurn(db, listId, titleId, Math.max(0, ...turnsOf(db, listId).values()) + 1);

/** Notes that the turn of the title `titleId` of a mix began: until it ends, it is before every other. */
export function beginTurn(db: Db, listId: string, titleId: string): void {
  const turned = turnsOf(db, listId);
  const first = Math.min(0, ...turned.values());
  if (first === 0 || turned.get(titleId) !== first) setTurn(db, listId, titleId, first - 1);
}

/**
 * The turns of a mix once its titles are `after` instead of `before`: one taken off has none, and in a new
 * order they start afresh, but for those not over, where the titles are `inOrder`.
 */
function reworkTurns(
  db: Db,
  listId: string,
  before: readonly MediaRef[],
  after: readonly MediaRef[],
  { inOrder }: { inOrder: boolean },
): void {
  const [had, has] = [before, after].map((refs) => refs.map(({ id }) => id)) as [
    string[],
    string[],
  ];
  const kept = has.filter((id) => had.includes(id));
  const isReordered =
    inOrder && had.filter((id) => has.includes(id)).some((id, n) => id !== kept[n]);
  const forget = db.prepare('DELETE FROM mix_turns WHERE list_id = ? AND title_id = ?');
  for (const [title, turned] of turnsOf(db, listId)) {
    if (!has.includes(title) || (isReordered && turned > 0)) forget.run(listId, title);
  }
}

/**
 * An episode Auralis marked played: when, whether the upstream has taken the mark, when it was
 * last sent there (null: never), and how many sends the upstream refused.
 */
export interface PlayedMark {
  at: number;
  confirmed: boolean;
  sentAt: number | null;
  failures: number;
}

/**
 * Marks an episode played for this person at `at`, keeping the newer of two marks. A newer mark
 * waits to be sent and confirmed afresh.
 */
export function markPlayed(db: Db, userId: string, ref: MediaRef, at: number): void {
  db.prepare(
    `INSERT INTO played_marks (user_id, source, upstream_id, marked_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (user_id, source, upstream_id)
       DO UPDATE SET marked_at = excluded.marked_at, confirmed = 0, sent_at = NULL, failures = 0
       WHERE excluded.marked_at > marked_at`,
  ).run(userId, ref.source, ref.id, at);
}

/**
 * Notes that the mark is being sent to the upstream at `at`, and dates it then: a change there
 * before the send cannot unmark it once taken. Unchanged when it is taken already.
 */
export function sendingMark(db: Db, userId: string, ref: MediaRef, at: number): void {
  db.prepare(
    `UPDATE played_marks SET marked_at = max(marked_at, @at), sent_at = @at
     WHERE user_id = @user AND source = @source AND upstream_id = @id AND confirmed = 0`,
  ).run({ user: userId, source: ref.source, id: ref.id, at });
}

/** Notes that the upstream took the mark made at `at`; a newer mark since is left waiting. */
export function confirmMark(db: Db, userId: string, ref: MediaRef, at: number): void {
  db.prepare(
    `UPDATE played_marks SET confirmed = 1
     WHERE user_id = ? AND source = ? AND upstream_id = ? AND marked_at = ?`,
  ).run(userId, ref.source, ref.id, at);
}

/** Notes that the upstream refused the mark made at `at`. */
export function markRefused(db: Db, userId: string, ref: MediaRef, at: number): void {
  db.prepare(
    `UPDATE played_marks SET failures = failures + 1
     WHERE user_id = ? AND source = ? AND upstream_id = ? AND marked_at = ? AND confirmed = 0`,
  ).run(userId, ref.source, ref.id, at);
}

const MarkRow = z
  .object({
    marked_at: z.number().int(),
    confirmed: z.union([z.literal(0), z.literal(1)]),
    sent_at: z.number().int().nullable(),
    failures: z.number().int().nonnegative(),
  })
  .transform((row): PlayedMark => ({
    at: row.marked_at,
    confirmed: row.confirmed === 1,
    sentAt: row.sent_at,
    failures: row.failures,
  }));

/** The newest mark on one episode of this person's; undefined for none. */
export function playedMark(db: Db, userId: string, ref: MediaRef): PlayedMark | undefined {
  const row = db
    .prepare('SELECT * FROM played_marks WHERE user_id = ? AND source = ? AND upstream_id = ?')
    .get(userId, ref.source, ref.id);
  return row === undefined ? undefined : MarkRow.parse(row);
}

/** Each episode this person had marked played, by `source:id`: its newest mark. */
export function playedMarks(db: Db, userId: string): Map<string, PlayedMark> {
  const rows = z
    .array(z.object({ source: MediaSource, upstream_id: z.string() }).and(MarkRow))
    .parse(db.prepare('SELECT * FROM played_marks WHERE user_id = ?').all(userId));
  return new Map(
    rows.map(({ source, upstream_id: id, ...mark }) => [mediaRefKey({ source, id }), mark]),
  );
}
