/**
 * What a person's listening list plays once a book has ended: the first thing on it, from the top, with
 * something left to play. A book plays from where they are in it, a show as its run of episodes. It is
 * the oldest of their listening lists (`store/lists.ts`). A finished one stays on the list, crossed off,
 * and is passed over, as is one that cannot play: one the library no longer has, or not yet, and one
 * they may not open.
 */
import type { MediaRef, QueuePosition } from '@auralis/schema';
import { indexedRow, type StoredRow } from '../libraryIndex/store.js';
import { placeInRun, type Reads, showAhead } from '../queues/bookmarks.js';
import { queued } from '../queues/engine.js';
import type { IndexLookup } from '../queues/lookup.js';
import { FINISHED_WITHIN_S, heldOf } from '../store/heldProgress.js';
import type { SessionValue } from '../store/listening.js';
import { listeningList } from '../store/lists.js';

/** What plays next off the list: a book from `ms` in, or episodes of a show, in order. */
export type Listed = { book: StoredRow; ms: number } | { episodes: readonly string[] };

/** Where a person is said to be in an item, and when they were. */
export interface Stand extends QueuePosition {
  finished: boolean;
}

/** What says where a book's chapters are, its chapters read first. */
export type Chapters = Pick<IndexLookup, 'at' | 'chapters'>;

/** What the asker knows of the person beyond the store. */
export interface Knows {
  /** Whether they can play this book or show. */
  plays(row: StoredRow): boolean;
  /** Where their account has them in this book; null when it says nothing. */
  stands(book: StoredRow): Stand | null;
  /** Where chapters are; absent for an asker that only says what plays, and not from where. */
  books?: Chapters;
}

/**
 * Where a person is in a book, for Play and for what plays it by itself: the newer of what is `told` of them
 * and their latest run, which a Next moves on with nothing told of a place. Null when neither says.
 */
export function standIn(
  reads: Reads,
  book: StoredRow,
  told: Stand | null,
  books?: Chapters,
): Stand | null {
  const ref: MediaRef = { source: book.source, id: book.id };
  const run = placeInRun(reads, book, books?.chapters(ref) ?? null);
  if (told === null || run === null) return told ?? run;
  // In a chapter it was only just moved on to, where they were in it before stands.
  const isIn =
    run.isStart &&
    !told.finished &&
    books !== undefined &&
    books.at(ref, told.ms).index === books.at(ref, run.ms).index;
  return isIn || told.takenAt > run.takenAt ? told : run;
}

/** Where Auralis holds a person to be in an item; null when it holds nothing. */
export function heldStand({ db, userId }: Reads, ref: MediaRef): Stand | null {
  const held = heldOf(db, userId, ref);
  if (held === undefined) return null;
  const { position, updatedAt: takenAt, finished } = held;
  return { ms: Math.round(position * 1000), takenAt, finished };
}

/**
 * Where a book that plays by itself starts, as `standIn` has it by what their account says and what Auralis
 * holds; null once it is finished.
 */
export function placeIn(
  reads: Reads,
  book: StoredRow,
  { stands, books }: Pick<Knows, 'stands' | 'books'>,
): number | null {
  const held = heldStand(reads, { source: book.source, id: book.id });
  const account = stands(book);
  const isHeld = account === null || (held !== null && held.takenAt >= account.takenAt);
  const newest = standIn(reads, book, isHeld ? held : account, books);
  if (newest === null) return 0;
  const end = book.duration === null ? null : (book.duration - FINISHED_WITHIN_S) * 1000;
  return newest.finished || (end !== null && newest.ms >= end) ? null : newest.ms;
}

/**
 * What the list plays after the book `ended` on the device `s` is of, at most `most` episodes; null when
 * nothing on it is left. What that queue holds already is passed over.
 */
export function listAhead(
  reads: Reads,
  s: SessionValue,
  ended: MediaRef,
  most: number,
  now: number,
  { plays, ...knows }: Knows,
): Listed | null {
  const { db, userId } = reads;
  const { spoken } = s.queues;
  const held = new Set([ended.id, ...[spoken.current, ...queued(spoken)].map((i) => i?.ref.id)]);
  for (const { source, id } of listeningList(db, userId)?.items ?? []) {
    const row = indexedRow(db, source, id);
    if (row === undefined || held.has(id) || !plays(row)) continue;
    if (row.kind === 'show') {
      const steps = showAhead(reads, s, id, most, now);
      if (steps.length > 0) return { episodes: steps.map(({ episode }) => episode) };
    } else if (row.kind === 'book') {
      const ms = placeIn(reads, row, knows);
      if (ms !== null) return { book: row, ms };
    }
  }
  return null;
}
