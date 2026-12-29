/**
 * Songs a person played elsewhere, from the exports Spotify and YouTube give of their history. Each play
 * carries the import it came by, so an import can be taken out again whole. A play is one song of one
 * service at one moment, so reading the same export twice adds nothing.
 *
 * Songs played in Airwyrm are kept here too, as one import that grows, so they can be taken out the same way.
 */
import type { MediaRef } from '@auralis/schema';
import { z } from 'zod';
import { searchFold, titleKey } from '../text/fold.js';
import type { Db } from './connection.js';

export type HistorySource = 'spotify' | 'youtube' | 'airwyrm';

export interface ImportedPlay {
  /** The song's id at the service: a Spotify track id, or a YouTube one. Its ref's key for Airwyrm. */
  trackId: string;
  title: string;
  artist: string;
  /** Null, or left out, where the service does not say. */
  album?: string | null;
  at: number;
  /** Null where the export does not say. */
  playedMs: number | null;
  skipped: boolean;
  /** Whether it was planned here as it played, and so counted by its upstream too. */
  planned?: boolean;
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

/** Adds the plays not held yet to an import, and says how many those were. */
function addPlays(
  db: Db,
  to: { id: number; userId: string; source: HistorySource },
  plays: readonly ImportedPlay[],
): number {
  const write = db.prepare(
    `INSERT INTO imported_plays
       (user_id, source, at, track_id, title, artist, song, played_ms, skipped, planned, import_id,
        album)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT DO NOTHING`,
  );
  let added = 0;
  for (const play of plays) {
    const { trackId, title, artist, at, playedMs, skipped, planned = false, album = null } = play;
    const row = [
      to.userId,
      to.source,
      at,
      trackId,
      title,
      artist,
      songKey(title, artist),
      playedMs,
    ];
    added += write.run(...row, skipped ? 1 : 0, planned ? 1 : 0, to.id, album).changes;
  }
  return added;
}

/** Keeps songs a person played in Airwyrm. One told before adds nothing. */
export function keepAirwyrmPlays(
  db: Db,
  userId: string,
  plays: readonly ImportedPlay[],
  now: number,
): void {
  if (plays.length === 0) return;
  const source = 'airwyrm';
  db.transaction(() => {
    db.prepare(
      `INSERT INTO play_imports (user_id, source, label, at) VALUES (?, ?, 'Played in Airwyrm', ?)
       ON CONFLICT DO NOTHING`,
    ).run(userId, source, now);
    const { id } = z
      .object({ id: z.number() })
      .parse(
        db
          .prepare('SELECT id FROM play_imports WHERE user_id = ? AND source = ?')
          .get(userId, source),
      );
    addPlays(db, { id, userId, source }, plays);
  })();
}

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
    const added = addPlays(db, { id, userId, source }, plays);
    if (added === 0) {
      db.prepare('DELETE FROM play_imports WHERE id = ?').run(id);
      return null;
    }
    return { id, userId, source, label, at, plays: added };
  })();
}

/** Gives the plays held without an album the one their export names, and says how many got one. */
export function fillAlbums(
  db: Db,
  userId: string,
  source: HistorySource,
  plays: readonly ImportedPlay[],
): number {
  const write = db.prepare(
    `UPDATE imported_plays SET album = ?
     WHERE user_id = ? AND source = ? AND at = ? AND track_id = ? AND album IS NULL`,
  );
  return db.transaction(() =>
    plays.reduce(
      (filled, { album, at, trackId }) =>
        album == null ? filled : filled + write.run(album, userId, source, at, trackId).changes,
      0,
    ),
  )();
}

const importRow = z
  .object({
    id: z.number(),
    user_id: z.string(),
    source: z.enum(['spotify', 'youtube', 'airwyrm']),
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
  source: z.enum(['spotify', 'youtube', 'airwyrm']),
  track_id: z.string(),
  title: z.string(),
  artist: z.string(),
  song: z.string(),
  album: z.string().nullable(),
  at: z.number(),
  played_ms: z.number().nullable(),
  skipped: z.number(),
  planned: z.number(),
});

/** A person's imported plays since `since`. */
export function importedPlays(db: Db, userId: string, since: number) {
  return z
    .array(heardRow)
    .parse(
      db.prepare('SELECT * FROM imported_plays WHERE user_id = ? AND at >= ?').all(userId, since),
    )
    .map(({ track_id: trackId, played_ms: playedMs, skipped, planned, ...row }) => ({
      ...row,
      trackId,
      playedMs,
      skipped: skipped === 1,
      planned: planned === 1,
    }));
}

/** When the last play an export holds was, in milliseconds since the epoch; null without one. */
export function importsEnd(db: Db, userId: string): number | null {
  const row = db
    .prepare(`SELECT max(at) AS last FROM imported_plays WHERE user_id = ? AND source != 'airwyrm'`)
    .get(userId) as { last: number | null };
  return row.last;
}

/** Whether this person is known to have played the song, in any edition, by its id on YouTube or by its name. */
export function heardBefore(
  db: Db,
  userId: string,
): (song: { id: string; title: string; artist: string }) => boolean {
  const rows = db
    .prepare('SELECT DISTINCT title, artist FROM imported_plays WHERE user_id = ?')
    .all(userId) as { title: string; artist: string }[];
  const key = (title: string, artist: string) => `${titleKey(title)}\n${searchFold(artist)}`;
  const heard = new Set(rows.map(({ title, artist }) => key(title, artist)));
  const byId = db.prepare(
    `SELECT 1 FROM imported_plays
     WHERE user_id = ? AND source = 'youtube' AND track_id = ? LIMIT 1`,
  );
  return ({ id, title, artist }) =>
    heard.has(key(title, artist)) || byId.get(userId, id) !== undefined;
}

/** Whether a song of an album is known to have been played from it. */
export function albumsHeard(db: Db, userId: string): (album: string, artist: string) => boolean {
  const rows = db
    .prepare(
      'SELECT DISTINCT album, artist FROM imported_plays WHERE user_id = ? AND album IS NOT NULL',
    )
    .all(userId) as { album: string; artist: string }[];
  const key = (album: string, artist: string) => `${titleKey(album)}\n${searchFold(artist)}`;
  const heard = new Set(rows.map(({ album, artist }) => key(album, artist)));
  return (album, artist) => heard.has(key(album, artist));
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
