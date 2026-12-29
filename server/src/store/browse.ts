/**
 * What Browse is composed from, written by its job (recommend/job.ts) and only read while serving: each
 * person's seeds, the things they listened to in order of weight, and per seed the pool of things its
 * listeners also like. A song's candidate is only its id, as `streamedTracks` holds the rest.
 */
import { z } from 'zod';
import type { Db } from './connection.js';

export type BrowseMedium = 'music' | 'books' | 'podcasts';
/** What the pool holds: each medium's, and artists' albums, whose seed is the artist's name. */
export type PoolMedium = BrowseMedium | 'albums';

/** Something a person listened to, or, when they have played no music, owns (`heard` false). */
export interface Seed {
  /** The item in the household's library, as `mediaRefKey` writes it, or a streamed song's. */
  seed: string;
  title: string;
  heard: boolean;
}

export interface Candidate {
  /** Which service named it, such as `audible`. */
  source: string;
  /** The candidate's id at that service. */
  id: string;
  item: unknown;
}

const seedRow = z.object({ seed: z.string(), title: z.string(), heard: z.number() });

export function replaceSeeds(
  db: Db,
  userId: string,
  medium: BrowseMedium,
  seeds: readonly Seed[],
): void {
  const write = db.prepare(
    `INSERT INTO browse_seeds (user_id, medium, seed, title, heard, ord) VALUES (?, ?, ?, ?, ?, ?)`,
  );
  db.transaction(() => {
    db.prepare('DELETE FROM browse_seeds WHERE user_id = ? AND medium = ?').run(userId, medium);
    seeds.forEach(({ seed, title, heard }, ord) =>
      write.run(userId, medium, seed, title, heard ? 1 : 0, ord),
    );
  })();
}

/** A person's seeds of one medium, the most listened to first. */
export function seedsOf(db: Db, userId: string, medium: BrowseMedium): Seed[] {
  return z
    .array(seedRow)
    .parse(
      db
        .prepare(
          'SELECT seed, title, heard FROM browse_seeds WHERE user_id = ? AND medium = ? ORDER BY ord',
        )
        .all(userId, medium),
    )
    .map(({ heard, ...row }) => ({ ...row, heard: heard === 1 }));
}

/** When this seed was last asked about, in milliseconds since the epoch; null if never. */
export function askedAt(db: Db, medium: PoolMedium, seed: string): number | null {
  const row = db
    .prepare('SELECT asked_at FROM browse_asked WHERE medium = ? AND seed = ?')
    .get(medium, seed) as { asked_at: number } | undefined;
  return row?.asked_at ?? null;
}

/** Puts a seed's candidates in the pool, best first, in place of the ones it had. */
export function writeCandidates(
  db: Db,
  medium: PoolMedium,
  seed: string,
  candidates: readonly Candidate[],
  now: number,
): void {
  const write = db.prepare(
    `INSERT INTO browse_candidates (medium, seed, ord, source, id, item) VALUES (?, ?, ?, ?, ?, ?)`,
  );
  db.transaction(() => {
    db.prepare('DELETE FROM browse_candidates WHERE medium = ? AND seed = ?').run(medium, seed);
    candidates.forEach(({ source, id, item }, ord) =>
      write.run(medium, seed, ord, source, id, JSON.stringify(item)),
    );
    db.prepare('INSERT OR REPLACE INTO browse_asked (medium, seed, asked_at) VALUES (?, ?, ?)').run(
      medium,
      seed,
      now,
    );
  })();
}

/** A seed's candidates, best first. */
export function candidatesOf(db: Db, medium: PoolMedium, seed: string): Candidate[] {
  const rows = db
    .prepare(
      'SELECT source, id, item FROM browse_candidates WHERE medium = ? AND seed = ? ORDER BY ord',
    )
    .all(medium, seed) as { source: string; id: string; item: string }[];
  return rows.map(({ item, ...row }) => ({ ...row, item: JSON.parse(item) as unknown }));
}

/** What the pool holds of one candidate, whichever seed named it; undefined when none did. */
export function candidate(db: Db, medium: PoolMedium, id: string): unknown {
  const row = db
    .prepare('SELECT item FROM browse_candidates WHERE medium = ? AND id = ? LIMIT 1')
    .get(medium, id) as { item: string } | undefined;
  return row === undefined ? undefined : (JSON.parse(row.item) as unknown);
}

/** The Audible id found for a book that carries none: null when nothing matched, undefined if never asked. */
export function foundAsin(db: Db, bookId: string): string | null | undefined {
  const row = db.prepare('SELECT asin FROM browse_asins WHERE book_id = ?').get(bookId) as
    { asin: string | null } | undefined;
  return row?.asin;
}

export function keepAsin(db: Db, bookId: string, asin: string | null, now: number): void {
  db.prepare('INSERT OR REPLACE INTO browse_asins (book_id, asin, asked_at) VALUES (?, ?, ?)').run(
    bookId,
    asin,
    now,
  );
}
