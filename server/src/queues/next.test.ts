import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { itemSummarySchema } from '../adapters/audiobookshelf/schemas.js';
import { recordingSchema } from '../adapters/http/recording.js';
import { bookRef, index } from '../adapters/http/listsServer.js';
import { absTree } from '../libraryIndex/rows.js';
import { applyTree, emptyCounts, indexedRow, type StoredRow } from '../libraryIndex/store.js';
import { openDatabase, type Db } from '../store/connection.js';
import { laterInSeries } from './next.js';

const ADAPTERS = fileURLToPath(new URL('../adapters/', import.meta.url));
const seriesBooks = (['series-book-1', 'series-book-2'] as const).map((call) => {
  const file = join(ADAPTERS, 'audiobookshelf', 'recordings', `${call}.json`);
  const r = recordingSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
  return itemSummarySchema.parse((r.response.body as { json: unknown }).json);
});

let db: Db;
beforeEach(() => {
  db = openDatabase(':memory:');
  index(db);
  const counts = emptyCounts();
  for (const book of seriesBooks) applyTree(db, absTree(book), 1, counts);
});
afterEach(() => db.close());

const row = (id: string): StoredRow => indexedRow(db, 'abs', id)!;
const none = () => false;

describe('[M2.sorting] the next book in a series', () => {
  const [first, second] = seriesBooks.map((b) => b.id) as [string, string];

  it('is the first later book in the series that is not finished', async () => {
    expect((await laterInSeries(db, row(first), none))?.id).toBe(second);
  });

  it('skips a finished later book, and is nothing after the last', async () => {
    expect(await laterInSeries(db, row(first), (b) => b.id === second)).toBeNull();
    expect(await laterInSeries(db, row(second), none)).toBeNull();
  });

  it('moves on to its next series once the first has nothing left after it', async () => {
    // The first recorded book, edited into a series of its own ahead of the one it shares.
    const twoSeries = structuredClone(seriesBooks[0]!);
    if (twoSeries.mediaType !== 'book') throw new Error('expected a book');
    twoSeries.media.metadata.series = [
      { id: 'a-series-of-one', name: 'Alone', sequence: '1' },
      ...twoSeries.media.metadata.series,
    ];
    applyTree(db, absTree(twoSeries), 2, emptyCounts());
    expect(row(first).series.map((s) => s.id)[0]).toBe('a-series-of-one');

    expect((await laterInSeries(db, row(first), none))?.id).toBe(second);
  });

  it('asks nothing about a book that is in no series', async () => {
    const asked: string[] = [];
    const lone = row(bookRef.id);
    expect(lone.series).toEqual([]);
    expect(
      await laterInSeries(db, lone, (b) => {
        asked.push(b.id);
        return false;
      }),
    ).toBeNull();
    expect(asked).toEqual([]);
  });
});
