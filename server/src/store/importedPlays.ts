/**
 * Songs a person played elsewhere, from the exports Spotify and YouTube give of their history. Each play
 * carries the import it came by, so an import can be taken out again whole. A play is one song of one
 * service at one moment, so reading the same export twice adds nothing.
 */
import type { MediaRef } from '@auralis/schema';
import { z } from 'zod';
import { searchFold } from '../text/fold.js';
import type { Db } from './connection.js';

export type HistorySource = 'spotify' | 'youtube';

export interface ImportedPlay {
  /** The song's id at the service: a Spotify track id, or a YouTube one. */
  trackId: string;
  title: string;
  artist: string;
  at: number;
  /** Null where the export does not say. */
  playedMs: number | null;
  skipped: boolean;
}

export interface PlayImport {
  id: number;
  userId: string;
  source: HistorySource;
  label: string;
  at: number;
  plays: number;
}

/** One song by one artist, whatever the service calls it by. */
export const songKey = (title: string, artist: string) =>
  `${searchFold(title)}\n${searchFold(artist)}`;

/** Adds the plays not held yet. Null when there were none, and then nothing is written. */
export function importPlays(
  db: Db,
  from: { userId: string; source: HistorySource; label: string; at: number },
  plays: readonly ImportedPlay[],
): PlayImport | null {
  const { userId, source, label, at } = from;
  return db.transaction(() => {
    const id = Number(
      db
        .prepare('INSERT INTO play_imports (user_id, source, label, at) VALUES (?, ?, ?, ?)')
        .run(userId, source, label, at).lastInsertRowid,
    );
    const write = db.prepare(
      `INSERT INTO imported_plays
         (user_id, source, at, track_id, title, artist, song, played_ms, skipped, import_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT DO NOTHING`,
    );
    let added = 0;
    for (const { trackId, title, artist, at: playedAt, playedMs, skipped } of plays) {
      const song = songKey(title, artist);
      const row = [userId, source, playedAt, trackId, title, artist, song, playedMs];
      added += write.run(...row, skipped ? 1 : 0, id).changes;
    }
    if (added === 0) {
      db.prepare('DELETE FROM play_imports WHERE id = ?').run(id);
      return null;
    }
    return { id, userId, source, label, at, plays: added };
  })();
}

const importRow = z
  .object({
    id: z.number(),
    user_id: z.string(),
    source: z.enum(['spotify', 'youtube']),
    label: z.string(),
    at: z.number(),
    plays: z.number(),
  })
  .transform(({ user_id: userId, ...row }): PlayImport => ({ ...row, userId }));

export function listPlayImports(db: Db): PlayImport[] {
  return z.array(importRow).parse(
    db
      .prepare(
        `SELECT play_imports.*, (SELECT count(*) FROM imported_plays WHERE import_id = id) AS plays
         FROM play_imports ORDER BY id`,
      )
      .all(),
  );
}

/**
 * Takes out an import, every play that came by it, and what is kept of songs no one's import names any
 * more. False when there is none by that id.
 */
export function removePlayImport(db: Db, id: number): boolean {
  return db.transaction(() => {
    const removed = db.prepare('DELETE FROM play_imports WHERE id = ?').run(id).changes === 1;
    db.prepare(
      'DELETE FROM imported_songs WHERE song NOT IN (SELECT song FROM imported_plays)',
    ).run();
    return removed;
  })();
}

const yearRow = z.object({ source: z.string(), year: z.string(), plays: z.number() });

export function importedYears(db: Db, userId: string): z.infer<typeof yearRow>[] {
  return z.array(yearRow).parse(
    db
      .prepare(
        `SELECT source, strftime('%Y', at / 1000, 'unixepoch') AS year, count(*) AS plays
         FROM imported_plays WHERE user_id = ? GROUP BY source, year ORDER BY source, year`,
      )
      .all(userId),
  );
}

const heardRow = z.object({
  source: z.enum(['spotify', 'youtube']),
  track_id: z.string(),
  title: z.string(),
  artist: z.string(),
  song: z.string(),
  at: z.number(),
  played_ms: z.number().nullable(),
  skipped: z.number(),
});

/** A person's imported plays since `since`. */
export function importedPlays(db: Db, userId: string, since: number) {
  return z
    .array(heardRow)
    .parse(
      db.prepare('SELECT * FROM imported_plays WHERE user_id = ? AND at >= ?').all(userId, since),
    )
    .map(({ track_id: trackId, played_ms: playedMs, skipped, ...row }) => ({
      ...row,
      trackId,
      playedMs,
      skipped: skipped === 1,
    }));
}

/** Whether this person is known to have played the song, by its id on YouTube or by its name. */
export function heardBefore(
  db: Db,
  userId: string,
): (song: { id: string; title: string; artist: string }) => boolean {
  const byName = db.prepare('SELECT 1 FROM imported_plays WHERE user_id = ? AND song = ? LIMIT 1');
  const byId = db.prepare(
    `SELECT 1 FROM imported_plays
     WHERE user_id = ? AND source = 'youtube' AND track_id = ? LIMIT 1`,
  );
  return ({ id, title, artist }) =>
    byName.get(userId, songKey(title, artist)) !== undefined || byId.get(userId, id) !== undefined;
}

/** How long until a song nothing was found for is looked for again. */
const LOOK_AGAIN_MS = 30 * 24 * 60 * 60_000;

/** What an imported song is here: null when it was not found, undefined when it is to be looked for. */
export function importedSong(db: Db, song: string, now: number): MediaRef | null | undefined {
  const row = z
    .object({
      source: z.enum(['jellyfin', 'ytmusic']).nullable(),
      id: z.string().nullable(),
      asked_at: z.number(),
    })
    .optional()
    .parse(db.prepare('SELECT source, id, asked_at FROM imported_songs WHERE song = ?').get(song));
  if (row === undefined) return undefined;
  const { source, id } = row;
  if (source !== null && id !== null) return { source, id };
  return now - row.asked_at < LOOK_AGAIN_MS ? null : undefined;
}

export function rememberSong(db: Db, song: string, ref: MediaRef | null, now: number): void {
  db.prepare(
    `INSERT OR REPLACE INTO imported_songs (song, source, id, asked_at) VALUES (?, ?, ?, ?)`,
  ).run(song, ref?.source ?? null, ref?.id ?? null, now);
}
