/**
 * An album's songs by disc. Many a set keeps each disc in a folder of its own ("CD 2 - Live"), and its
 * songs often carry no disc number. Then the folder says it: by the number in its name, else, where no
 * song of the album has a disc, by its place among the album's folders, a bonus disc after the others.
 *
 * Jellyfin can also make each disc's folder an album of its own, titled "Fugazi (CD 1)" and "Fugazi (Bonus
 * CD)". Such titles say so themselves, which is what `discTitle` reads.
 */

interface Song {
  AlbumId?: string | null | undefined;
  Path?: string | null | undefined;
  IndexNumber?: number | null | undefined;
  ParentIndexNumber?: number | null | undefined;
}

const DISC = /^(?:cd|dis[ck]|vol(?:ume)?)[\s._-]*0*(\d{1,2})(?!\d)/i;
const byName = new Intl.Collator('en', { numeric: true }).compare;

const folderOf = (path: string) => path.replace(/[\\/][^\\/]*$/, '');
const nameOf = (folder: string) => /[^\\/]*$/.exec(folder)![0];

/** The songs of `albumId` alone, as an album inside its folder keeps its own, in disc and track order. */
export function inDiscs<T extends Song>(albumId: string, songs: readonly T[]): T[] {
  const own = songs.filter(({ AlbumId }) => AlbumId == null || AlbumId === albumId);
  const folders = [...new Set(own.flatMap(({ Path }) => (Path ? [folderOf(Path)] : [])))].sort(
    byName,
  );
  const unnumbered = own.every(({ ParentIndexNumber }) => ParentIndexNumber == null);
  const named = new Map(
    folders.flatMap((folder) => {
      const disc = DISC.exec(nameOf(folder))?.[1];
      return disc === undefined ? [] : [[folder, Number(disc)] as const];
    }),
  );
  const rest = folders.filter((folder) => !named.has(folder));
  const after = Math.max(0, ...named.values()) + 1;
  const discs = new Map([
    ...named,
    ...(unnumbered ? rest.map((folder, i) => [folder, after + i] as const) : []),
  ]);
  const placed = own.map((song) => {
    const disc =
      folders.length > 1 && song.ParentIndexNumber == null && song.Path
        ? discs.get(folderOf(song.Path))
        : null;
    return disc == null ? song : { ...song, ParentIndexNumber: disc };
  });
  // The sort is stable, so songs with neither number keep Jellyfin's order.
  const last = Number.POSITIVE_INFINITY;
  return placed.sort(
    (a, b) =>
      (a.ParentIndexNumber ?? 1) - (b.ParentIndexNumber ?? 1) ||
      ((a.IndexNumber ?? last) === (b.IndexNumber ?? last)
        ? 0
        : (a.IndexNumber ?? last) - (b.IndexNumber ?? last)),
  );
}

const DISC_TITLE = /^(.+?)\s*[([](?:(?:cd|dis[ck])[\s._-]*0*(\d{1,2})|bonus (?:cd|dis[ck]))[)\]]$/i;

/** The album and the disc an album's title names itself as; a bonus disc is the last. Null for any other. */
export function discTitle(title: string): { title: string; disc: number } | null {
  const [, whole, disc] = DISC_TITLE.exec(title.trim()) ?? [];
  if (whole === undefined) return null;
  return { title: whole, disc: disc === undefined ? Number.POSITIVE_INFINITY : Number(disc) };
}
