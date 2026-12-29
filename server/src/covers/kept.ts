/**
 * The covers found for the library's albums Jellyfin has none for (job.ts). One counts only while Jellyfin
 * has none: its own always wins. It goes with its album when the index lets the album go.
 */
import type { Db } from '../store/connection.js';
import { statement } from '../store/statements.js';

export interface AlbumCover {
  mime: string;
  bytes: Buffer;
}

/** Whether a cover was found for this Jellyfin album. */
export function hasCover(db: Db, albumId: string): boolean {
  const read = statement(db, 'SELECT 1 FROM album_covers WHERE album_id = ? AND image IS NOT NULL');
  return read.get(albumId) !== undefined;
}

/** The cover to serve for this Jellyfin album in place of its own; null where it has its own, or none. */
export function coverFor(db: Db, albumId: string): AlbumCover | null {
  const read = statement(
    db,
    `SELECT c.mime, c.image FROM album_covers c
     JOIN index_items i ON i.source = c.source AND i.upstream_id = c.album_id
     WHERE c.album_id = ? AND c.image IS NOT NULL AND i.has_art = 0`,
  );
  const row = read.get(albumId) as { mime: string; image: Buffer } | undefined;
  return row === undefined ? null : { mime: row.mime, bytes: row.image };
}

/** An album to look for a cover for, as far as its tags name it. */
export interface Coverless {
  id: string;
  title: string;
  artist: string | null;
  year: number | null;
  releaseId: string | null;
  groupId: string | null;
}

/** What an album was looked for by: other tags are another question. */
const askedBy = ({ title, artist, year, releaseId, groupId }: Coverless) =>
  JSON.stringify([title, artist, year, releaseId, groupId]);

/**
 * The albums without a cover of Jellyfin's to look for by the tags they have: never looked for, not found
 * since `since`, or failed, but not since `failedSince`. The longest waiting come first, so that no album that always
 * fails keeps the others waiting.
 */
export function toCover(
  db: Db,
  { since, failedSince }: { since: number; failedSince: number },
): Coverless[] {
  const rows = db
    .prepare(
      `SELECT i.upstream_id AS id, i.title, i.year, json_extract(i.creators, '$[0].name') AS artist,
         (SELECT value FROM index_ids x WHERE x.source = i.source AND x.upstream_id = i.upstream_id
           AND x.scheme = 'musicbrainz_album') AS releaseId,
         (SELECT value FROM index_ids x WHERE x.source = i.source AND x.upstream_id = i.upstream_id
           AND x.scheme = 'musicbrainz_release_group') AS groupId,
         c.asked_by, c.asked_at, c.failed, c.image IS NOT NULL AS found
       FROM index_items i
       LEFT JOIN album_covers c ON c.source = i.source AND c.album_id = i.upstream_id
       WHERE i.source = 'jellyfin' AND i.kind = 'album' AND i.has_art = 0
       ORDER BY c.asked_at NULLS FIRST, i.upstream_id`,
    )
    .all() as (Coverless & {
    asked_by: string | null;
    asked_at: number | null;
    failed: 0 | 1 | null;
    found: 0 | 1;
  })[];
  return rows.flatMap(({ asked_by, asked_at, failed, found, ...album }) => {
    const waits = failed === 1 ? asked_at! > failedSince : found === 1 || (asked_at ?? 0) > since;
    const isAnswered = asked_by === askedBy(album) && waits;
    return isAnswered ? [] : [album];
  });
}

/**
 * Keeps what was found for an album: a cover, null for nothing, or that asking `failed`. A cover it has
 * stays while asking fails, and goes where its tags now name an album without one. One the index has let go of is left alone.
 */
export function keepCover(
  db: Db,
  album: Coverless,
  found: AlbumCover | null | 'failed',
  now: number,
): void {
  const cover = found === 'failed' ? null : found;
  db.prepare(
    `INSERT INTO album_covers (source, album_id, asked_by, asked_at, failed, mime, image)
     SELECT source, upstream_id, ?, ?, ?, ?, ? FROM index_items
     WHERE source = 'jellyfin' AND upstream_id = ?
     ON CONFLICT (album_id) DO UPDATE SET asked_by = excluded.asked_by, asked_at = excluded.asked_at,
       failed = excluded.failed,
       mime = CASE WHEN excluded.failed THEN mime ELSE excluded.mime END,
       image = CASE WHEN excluded.failed THEN image ELSE excluded.image END`,
  ).run(
    askedBy(album),
    now,
    found === 'failed' ? 1 : 0,
    cover?.mime ?? null,
    cover?.bytes ?? null,
    album.id,
  );
}
