/**
 * The adverts found in each podcast file, by where the file is (migration 90). They hold for that very filling of it:
 * one filled again, or by another fetch, has other adverts and another size or time. Beside them, what stands for the
 * frames of every advert found lately (`audioFiles/mp3Frames.ts`), to know it again in another episode.
 */
import { z } from 'zod';
import type { Db } from './connection.js';

/** Which filling of a file it is. */
export interface Filling {
  path: string;
  size: number;
  filledAt: number;
}

export interface FoundAdverts {
  /** In order, in seconds from the file's start. */
  adverts: { start: number; end: number }[];
  /** How often it was compared with another copy. */
  looks: number;
  lookedAt: number;
}

const Row = z
  .object({
    adverts: z
      .string()
      .transform((text) =>
        z.array(z.object({ start: z.number(), end: z.number() })).parse(JSON.parse(text)),
      ),
    looks: z.number(),
    looked_at: z.number(),
  })
  .transform(({ looked_at, ...row }): FoundAdverts => ({ ...row, lookedAt: looked_at }));

/** What was found in this filling of the file; null when nobody has looked. */
export function foundAdverts(db: Db, { path, size, filledAt }: Filling): FoundAdverts | null {
  const row = db
    .prepare(
      'SELECT adverts, looks, looked_at FROM file_adverts WHERE path = ? AND size = ? AND filled_at = ?',
    )
    .get(path, size, filledAt);
  return row === undefined ? null : Row.parse(row);
}

export function keepAdverts(
  db: Db,
  { path, size, filledAt }: Filling,
  { adverts, looks, lookedAt }: FoundAdverts,
): void {
  db.prepare(
    `INSERT OR REPLACE INTO file_adverts (path, size, filled_at, adverts, looks, looked_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(path, size, filledAt, JSON.stringify(adverts), looks, lookedAt);
}

/** An advert runs for some weeks. */
const KNOWN_FOR_MS = 60 * 86_400_000;

/** What stands for the frames of every advert found lately. */
export function knownAdverts(db: Db, now: number): Set<number> {
  const rows = db
    .prepare('SELECT prints FROM known_adverts WHERE found_at > ?')
    .pluck()
    .all(now - KNOWN_FOR_MS) as Uint8Array[];
  // A copy, as the numbers' own place in memory has to be a multiple of eight.
  return new Set(rows.flatMap((row) => [...new Float64Array(new Uint8Array(row).buffer)]));
}

export function keepKnown(db: Db, prints: readonly number[], now: number): void {
  db.prepare('DELETE FROM known_adverts WHERE found_at <= ?').run(now - KNOWN_FOR_MS);
  if (prints.length === 0) return;
  const bytes = Buffer.from(Float64Array.from(prints).buffer);
  db.prepare('INSERT INTO known_adverts (found_at, prints) VALUES (?, ?)').run(now, bytes);
}
