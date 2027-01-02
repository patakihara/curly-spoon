/**
 * Moving everything Auralis holds of one item onto another, as when an album's lossless track
 * replaces a kept song, or Audiobookshelf's episode a channel's awaited one: queues, history, autoplay, radio, lists, played marks and items, held
 * progress, library claims, unfollowed shows, requests' results, radio seeds, kept shuffles, and the runs
 * of shows. One call is one transaction.
 *
 * Each place a reference lives is named below, and every other column that could hold one is named
 * with why it is left alone: the library index's own tables, which the index job rewrites from
 * Jellyfin, and what follows them. A test walks the schema and fails on any column of a reference
 * that is in neither list, so a table added later is never missed.
 *
 * Where a row's key holds the reference (a person's claim or mark on an item), a row already on the
 * new item wins and the old one goes: one person holds one claim, one mark, one place per item. Of two
 * places the newest wins.
 */
import type { MediaRef } from '@auralis/schema';
import type { Db } from './connection.js';

/** A column pair holding a reference: its source (null where the table is all of one's) and id. */
export interface RefColumns {
  table: string;
  source: string | null;
  id: string;
  /** Whose every reference in the table is, where no column says. */
  of?: MediaRef['source'];
  /** The pair is in the row's key, so moving it can meet a row already there. */
  keyed?: boolean;
  /** When a row was last told, where the newest of the two is kept, not the one already there. */
  newest?: string;
}

/** Every column pair Auralis keeps a reference in. */
export const REF_COLUMNS: readonly RefColumns[] = [
  { table: 'queue_items', source: 'source', id: 'upstream_id' },
  { table: 'queue_groups', source: 'source', id: 'upstream_id' },
  { table: 'queue_going', source: 'source', id: 'upstream_id' },
  { table: 'play_history', source: 'source', id: 'upstream_id' },
  { table: 'autoplay_picks', source: 'after_source', id: 'after_upstream_id' },
  { table: 'autoplay_picks', source: 'source', id: 'upstream_id' },
  { table: 'radio_tracks', source: 'source', id: 'upstream_id' },
  { table: 'listening_sessions', source: 'radio_seed_source', id: 'radio_seed_id' },
  { table: 'list_items', source: 'source', id: 'upstream_id' },
  { table: 'played_marks', source: 'source', id: 'upstream_id', keyed: true },
  { table: 'held_progress', source: 'source', id: 'item_id', keyed: true, newest: 'updated_at' },
  { table: 'played_items', source: 'source', id: 'item_id', keyed: true },
  { table: 'library_claims', source: 'source', id: 'item_id', keyed: true },
  { table: 'show_unfollows', source: 'source', id: 'item_id', keyed: true },
  { table: 'requests', source: 'result_source', id: 'result_id' },
  { table: 'streamed_seeds', source: null, of: 'jellyfin', id: 'jellyfin_id', keyed: true },
  { table: 'runs', source: null, of: 'abs', id: 'episode_id' },
  { table: 'runs', source: null, of: 'abs', id: 'began_on' },
  { table: 'runs', source: null, of: 'abs', id: 'aside_from' },
  { table: 'late_listens', source: null, of: 'abs', id: 'item_id' },
  { table: 'told_places', source: null, of: 'abs', id: 'item_id', keyed: true },
  { table: 'imported_songs', source: 'source', id: 'id' },
  { table: 'saved_shuffles', source: 'source', id: 'upstream_id', keyed: true },
];

/** Columns holding references inside JSON: a `{source, id}` anywhere in the value. */
export const REF_JSON: readonly { table: string; columns: readonly string[] }[] = [
  { table: 'queue_groups', columns: ['taken_out'] },
  { table: 'listening_sessions', columns: ['spoken_radio'] },
];

/** Columns that look like a reference's and are left alone, each with why. */
export const NOT_REFS: Readonly<Record<string, string>> = {
  'index_items.source': 'the index itself, rewritten from Jellyfin by the index job',
  'index_ids.source': 'the index’s ids, rewritten with their item',
  'index_sync.source': 'the index’s sync state, rewritten with their item',
  'search_items.source': 'Search’s copy of the index, rewritten with its item',
  'album_covers.source': 'always Jellyfin; a cover is dropped with its album',
  'lyrics.source': 'resolved for one indexed item and version, and dropped with it',
  'index_runs.source': 'which upstream an index run read, not an item',
  'extractor_versions.source': 'where an extractor version came from, not an item',
  'users.role_source': 'where a person’s role came from, not an item',
  'browse_candidates.source': 'the service that named a candidate, not an item’s source',
  'list_imports.source': 'the service a list was imported from, not an item',
  'play_imports.source': 'the service a history was exported from, not an item',
  'feed_episodes.id': 'the episode itself, which no upstream has and nothing takes the place of',
  'awaited_episodes.id':
    'the id an episode had before Audiobookshelf had it, kept as what it is now is looked up by it',
  'imported_plays.source': 'the service a song was played on, its id being that service’s own',
};

/** One item becoming another. */
export interface RefMove {
  from: MediaRef;
  to: MediaRef;
}

/** Each `{source, id}` in a JSON value naming `from`, made `to`; null when nothing changed. */
function movedJson(text: string, moves: readonly RefMove[]): string | null {
  let changed = false;
  const walk = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(walk);
    if (value === null || typeof value !== 'object') return value;
    const object = Object.fromEntries(
      Object.entries(value).map(([key, inner]) => [key, walk(inner)]),
    ) as Record<string, unknown>;
    const move = moves.find(({ from }) => object.source === from.source && object.id === from.id);
    if (move === undefined) return object;
    changed = true;
    return { ...object, source: move.to.source, id: move.to.id };
  };
  const moved = JSON.stringify(walk(JSON.parse(text)));
  return changed ? moved : null;
}

/** Moves every reference to each `from` onto its `to`, in one transaction. */
export function moveRefs(db: Db, moves: readonly RefMove[]): void {
  db.transaction(() => {
    for (const { from, to } of moves) {
      for (const { table, source, of, id, keyed, newest } of REF_COLUMNS) {
        if (source === null && from.source !== of) continue;
        const match =
          source === null ? `${id} = @fromId` : `${source} = @fromSource AND ${id} = @fromId`;
        const set = source === null ? `${id} = @toId` : `${source} = @toSource, ${id} = @toId`;
        const values = {
          fromSource: from.source,
          fromId: from.id,
          toSource: to.source,
          toId: to.id,
        };
        const params = Object.fromEntries(
          Object.entries(values).filter(([name]) => match.includes(name) || set.includes(name)),
        );
        if (newest !== undefined) {
          db.prepare(
            `DELETE FROM ${table} WHERE ${source} = @toSource AND ${id} = @toId AND ${newest} <
               (SELECT old.${newest} FROM ${table} old WHERE old.user_id = ${table}.user_id
                AND old.${source} = @fromSource AND old.${id} = @fromId)`,
          ).run(values);
        }
        db.prepare(`UPDATE${keyed ? ' OR IGNORE' : ''} ${table} SET ${set} WHERE ${match}`).run(
          params,
        );
        if (keyed) db.prepare(`DELETE FROM ${table} WHERE ${match}`).run(params);
      }
    }
    for (const { table, columns } of REF_JSON) {
      for (const column of columns) {
        const rows = db
          .prepare(`SELECT rowid, ${column} AS value FROM ${table} WHERE ${column} IS NOT NULL`)
          .all() as { rowid: number; value: string }[];
        for (const { rowid, value } of rows) {
          const moved = movedJson(value, moves);
          if (moved !== null) {
            db.prepare(`UPDATE ${table} SET ${column} = ? WHERE rowid = ?`).run(moved, rowid);
          }
        }
      }
    }
  })();
}
