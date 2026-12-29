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
  releaseId: string | null;
  groupId: string | null;
}

/** What an album was looked for by: other tags are another question. */
const askedBy = ({ title, artist, releaseId, groupId }: Coverless) =>
  JSON.stringify([title, artist, releaseId, groupId]);

/** The albums without a cover of Jellyfin's, and not looked for by these tags since `since`. */
export function toCover(db: Db, since: number): Coverless[] {
  const rows = db
    .prepare(
      `SELECT i.upstream_id AS id, i.title, json_extract(i.creators, '$[0].name') AS artist,
         (SELECT value FROM index_ids x WHERE x.source = i.source AND x.upstream_id = i.upstream_id
           AND x.scheme = 'musicbrainz_album') AS releaseId,
         (SELECT value FROM index_ids x WHERE x.source = i.source AND x.upstream_id = i.upstream_id
           AND x.scheme = 'musicbrainz_release_group') AS groupId,
         c.asked_by, c.asked_at, c.image IS NOT NULL AS found
       FROM index_items i
       LEFT JOIN album_covers c ON c.source = i.source AND c.album_id = i.upstream_id
       WHERE i.source = 'jellyfin' AND i.kind = 'album' AND i.has_art = 0
       ORDER BY i.upstream_id`,
    )
    .all() as (Coverless & { asked_by: string | null; asked_at: number | null; found: 0 | 1 })[];
  return rows.flatMap(({ asked_by, asked_at, found, ...album }) => {
    const isAnswered = asked_by === askedBy(album) && (found === 1 || (asked_at ?? 0) > since);
    return isAnswered ? [] : [album];
  });
}

/** Keeps what was found for an album, null for nothing; one the index has let go of is left alone. */
export function keepCover(db: Db, album: Coverless, cover: AlbumCover | null, now: number): void {
  db.prepare(
    `INSERT OR REPLACE INTO album_covers (source, album_id, asked_by, asked_at, mime, image)
     SELECT source, upstream_id, ?, ?, ?, ? FROM index_items
     WHERE source = 'jellyfin' AND upstream_id = ?`,
  ).run(askedBy(album), now, cover?.mime ?? null, cover?.bytes ?? null, album.id);
}
