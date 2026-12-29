/**
 * A set whose discs Jellyfin holds as albums of their own ("Fugazi (CD 1)", "Fugazi (Bonus CD)") as the one
 * album it is: the same title but for the disc, the same artists, and no disc twice. It goes by its first
 * disc's ref, so that ref means all of it wherever an album is listed, opened or played; another disc's own
 * ref still means that disc.
 */
import { discTitle } from '../adapters/jellyfin/discs.js';
import { albumTracks, type StoredRow, topLevelOfKind } from '../libraryIndex/store.js';
import type { Db } from '../store/connection.js';
import { searchFold } from '../text/fold.js';

export interface WholeAlbum {
  /** The album, or a set's first disc. */
  row: StoredRow;
  title: string;
  /** The album its cover is of: a set's first disc with one. Null when none has. */
  cover: StoredRow | null;
  /** Seconds, all its discs together; null where one's is not known. */
  duration: number | null;
  /** Its songs in order, each with the disc it is on. */
  tracks: () => { row: StoredRow; disc: number | null }[];
}

interface Disc {
  row: StoredRow;
  title: string;
  disc: number;
}

const keyOf = (row: StoredRow, title: string) =>
  [title, ...row.creators.filter((c) => c.role === 'album-artist').map((c) => c.name)]
    .map(searchFold)
    .join('\n');

/** The discs of each set the household has, in their order, by every disc's id. */
function setsOf(db: Db): Map<string, Disc[]> {
  const named = new Map<string, Disc[]>();
  for (const row of topLevelOfKind(db, 'album')) {
    const disc = discTitle(row.title);
    if (disc === null) continue;
    const key = keyOf(row, disc.title);
    named.set(key, [...(named.get(key) ?? []), { row, ...disc }]);
  }
  const sets = new Map<string, Disc[]>();
  for (const discs of named.values()) {
    if (discs.length < 2 || new Set(discs.map(({ disc }) => disc)).size < discs.length) continue;
    discs.sort((a, b) => a.disc - b.disc);
    for (const { row } of discs) sets.set(row.id, discs);
  }
  return sets;
}

function wholeOf(db: Db, row: StoredRow, discs: Disc[] | undefined): WholeAlbum {
  if (discs === undefined) {
    const tracks = () => albumTracks(db, row.id).map((one) => ({ row: one, disc: one.disc }));
    const { title, duration } = row;
    return { row, title, cover: row.hasArt ? row : null, duration, tracks };
  }
  const first = discs[0]!;
  return {
    row: first.row,
    title: first.title,
    cover: discs.find((one) => one.row.hasArt)?.row ?? null,
    duration: discs.reduce<number | null>(
      (sum, one) => (sum === null || one.row.duration === null ? null : sum + one.row.duration),
      0,
    ),
    tracks: () =>
      discs.flatMap(({ row: { id }, disc }, i) => {
        // A bonus disc has no number of its own.
        const at = Number.isFinite(disc) ? disc : (discs[i - 1]?.disc ?? 0) + 1;
        return albumTracks(db, id).map((one) => ({ row: one, disc: at }));
      }),
  };
}

/** What the album `row` names: the whole set where it is the first disc of one. */
export function wholeAlbum(db: Db, row: StoredRow): WholeAlbum {
  const discs = discTitle(row.title) === null ? undefined : setsOf(db).get(row.id);
  return wholeOf(db, row, discs?.[0]?.row.id === row.id ? discs : undefined);
}

/** The albums `rows` are or belong to, each once, where its first is. */
export function wholeAlbums(db: Db, rows: readonly StoredRow[]): WholeAlbum[] {
  const sets = setsOf(db);
  const seen = new Set<string>();
  return rows.flatMap((row) => {
    const whole = wholeOf(db, row, sets.get(row.id));
    if (seen.has(whole.row.id)) return [];
    seen.add(whole.row.id);
    return [whole];
  });
}
