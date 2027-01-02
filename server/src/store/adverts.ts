/**
 * The adverts found in each podcast file, by where the file is (migration 90). They hold for that very filling of it:
 * one filled again, or by another fetch, has other adverts and another size or time.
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
