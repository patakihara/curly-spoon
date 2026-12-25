/**
 * What a person's listening list plays once a book has ended: the first thing on it, from the top, with
 * something left to play. A book plays from where they are in it, a show as its run of episodes. It is
 * the oldest of their listening lists (`store/lists.ts`). A finished one stays on the list, crossed off,
 * and is passed over, as is one that cannot play: one the library no longer has, or not yet, and one
 * they may not open.
 */
import type { MediaRef } from '@auralis/schema';
import { indexedRow, type StoredRow } from '../libraryIndex/store.js';
import { type Beyond, isDone, showAhead } from '../queues/bookmarks.js';
import { queued } from '../queues/engine.js';
import type { Db } from '../store/connection.js';
import { FINISHED_WITHIN_S, heldOf } from '../store/heldProgress.js';
import type { SessionValue } from '../store/listening.js';
import { listeningList } from '../store/lists.js';
import { openRuns } from '../store/runs.js';

/** What plays next off the list: a book from `ms` in, or episodes of a show, in order. */
export type Listed = { book: StoredRow; ms: number } | { episodes: readonly string[] };

/** Where an account has a person in a book, and when it said so. */
export interface Stand {
  ms: number;
  takenAt: number;
  finished: boolean;
}

/** What the asker knows of the person beyond the store. */
export interface Knows {
  /** Whether they can play this book or show. */
  plays(row: StoredRow): boolean;
  /** Where their account has them in this book; null when it says nothing. */
  stands(book: StoredRow): Stand | null;
  /** What else is known of a show's episodes. */
  beyond?: Beyond;
}

/**
 * Where the person is in a book, by the newest of what their account says, what Auralis holds and their
 * run of it, heard to its end, which knows first; null once it is finished.
 */
function placeIn(db: Db, userId: string, book: StoredRow, account: Stand | null): number | null {
  const [run] = openRuns(db, userId, book.id);
  const held = heldOf(db, userId, { source: book.source, id: book.id });
  const said: (Stand | null)[] = [
    run !== undefined && isDone(run, book.duration)
      ? { ms: run.ms, takenAt: run.heardAt, finished: true }
      : null,
    held === undefined
      ? null
      : { ms: held.position * 1000, takenAt: held.updatedAt, finished: held.finished },
    account,
  ];
  const newest = said.reduce((a, b) =>
    b === null || (a !== null && a.takenAt >= b.takenAt) ? a : b,
  );
  if (newest === null) return 0;
  const end = book.duration === null ? null : (book.duration - FINISHED_WITHIN_S) * 1000;
  return newest.finished || (end !== null && newest.ms >= end) ? null : newest.ms;
}

/**
 * What the list plays after the book `ended` on the device `s` is of, at most `most` episodes; null when
 * nothing on it is left. What that queue holds already is passed over.
 */
export function listAhead(
  db: Db,
  userId: string,
  s: SessionValue,
  ended: MediaRef,
  most: number,
  now: number,
  { plays, stands, beyond }: Knows,
): Listed | null {
  const { spoken } = s.queues;
  const held = new Set([ended.id, ...[spoken.current, ...queued(spoken)].map((i) => i?.ref.id)]);
  for (const { source, id } of listeningList(db, userId)?.items ?? []) {
    const row = indexedRow(db, source, id);
    if (row === undefined || held.has(id) || !plays(row)) continue;
    if (row.kind === 'show') {
      const steps = showAhead(db, userId, s, id, most, now, beyond);
      if (steps.length > 0) return { episodes: steps.map(({ episode }) => episode) };
    } else if (row.kind === 'book') {
      const ms = placeIn(db, userId, row, stands(row));
      if (ms !== null) return { book: row, ms };
    }
  }
  return null;
}
