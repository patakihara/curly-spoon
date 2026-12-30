/**
 * What a person's listening list plays once a book has ended: the first thing on it, from the top, with
 * something left to play. A book plays from where they are in it, a podcast as its run of episodes. It is
 * the oldest of their listening lists (`store/lists.ts`). A finished one stays on the list, crossed off,
 * and is passed over, as is one that cannot play: one the library no longer has, or not yet, and one
 * they may not open.
 */
import type { MediaRef } from '@auralis/schema';
import { indexedRow, type StoredRow } from '../libraryIndex/store.js';
import { type Reads, podcastAhead } from '../runs/follow.js';
import type { IndexLookup } from '../listening/lookup.js';
import { placeOf } from '../listening/place.js';
import { FINISHED_WITHIN_S } from '../store/heldProgress.js';
import type { SessionValue } from '../store/listeningSessions.js';
import { listeningList } from '../store/lists.js';
import type { Stand } from '../upstream/reach.js';
import { queued } from '../store/queueEntries.js';

/** What plays next off the list: a book from `ms` in, or episodes of a podcast, in order. */
export type Listed = { book: StoredRow; ms: number } | { episodes: readonly string[] };

/** What says where a book's chapters are, its chapters read first. */
export type Chapters = Pick<IndexLookup, 'at' | 'chapters'>;

/** What the asker knows of the person beyond the store. */
export interface Knows {
  /** Whether they can play this book or podcast. */
  plays(row: StoredRow): boolean;
  /** Where their account has them in this book; null when it says nothing. */
  stands(book: StoredRow): Stand | null;
  /** Where chapters are; absent for an asker that only says what plays, and not from where. */
  books?: Chapters;
}

/** Where a book that plays by itself starts, by where the person is in it (`placeOf`); null once it is finished. */
export function placeIn(
  reads: Reads,
  book: StoredRow,
  { stands, books }: Pick<Knows, 'stands' | 'books'>,
): number | null {
  const ref: MediaRef = { source: book.source, id: book.id };
  const newest = placeOf(reads, ref, { own: stands(book), chapters: books?.chapters(ref) ?? null });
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
    if (row.kind === 'podcast') {
      const steps = podcastAhead(reads, s, id, most, now);
      if (steps.length > 0) return { episodes: steps.map(({ episode }) => episode) };
    } else if (row.kind === 'book') {
      const ms = placeIn(reads, row, knows);
      if (ms !== null) return { book: row, ms };
    }
  }
  return null;
}
