/**
 * Whether the library holds a Spotify track, by the rules a YouTube Music row is matched by
 * (match.ts): the index's Jellyfin tracks of its title, their artists their creators and their
 * album their parent, of those the person may open. Asks nothing upstream but, once a title is
 * found, which libraries the person may open.
 */
import { indexedRow, type StoredRow } from '../../libraryIndex/store.js';
import type { Db } from '../../store/connection.js';
import { titleKey } from '../../text/fold.js';
import { bestRow, titleKeys, type TrackToMatch } from './match.js';

/** The ids of the index's Jellyfin tracks by `titleKey`. */
function byTitle(db: Db): Map<string, string[]> {
  const rows = db
    .prepare<[], { upstream_id: string; title: string }>(
      `SELECT upstream_id, title FROM index_items
       WHERE source = 'jellyfin' AND kind = 'track' ORDER BY upstream_id`,
    )
    .iterate();
  const found = new Map<string, string[]>();
  for (const { upstream_id: id, title } of rows) {
    const key = titleKey(title);
    const ids = found.get(key);
    if (ids === undefined) found.set(key, [id]);
    else ids.push(id);
  }
  return found;
}

/**
 * Finds a track in the library as it is when first asked, for one import's run: the Jellyfin id of
 * the best match, or null. `opens` is asked once, when a title is first found.
 */
export function librarySongs(
  db: Db,
  opens: () => Promise<(row: StoredRow) => boolean>,
): (track: TrackToMatch) => Promise<string | null> {
  let titles: Map<string, string[]> | null = null;
  let mayOpen: ((row: StoredRow) => boolean) | null = null;
  return async (track) => {
    titles ??= byTitle(db);
    const held = titles;
    const ids = new Set(titleKeys(track.title).flatMap((key) => held.get(key) ?? []));
    if (ids.size === 0) return null;
    mayOpen ??= await opens();
    const open = mayOpen;
    const rows = [...ids].flatMap((id) => {
      const row = indexedRow(db, 'jellyfin', id);
      if (row === undefined || !open(row)) return [];
      const album = row.parentId === null ? undefined : indexedRow(db, 'jellyfin', row.parentId);
      const artists = row.creators.filter((c) => c.role === 'artist').map((c) => c.name);
      const { title, duration } = row;
      return [{ id, title, artists, album: album?.title ?? null, duration }];
    });
    return bestRow(track, rows)?.id ?? null;
  };
}
