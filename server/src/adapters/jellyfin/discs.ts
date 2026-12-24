/**
 * An album's songs by disc. Many a set keeps each disc in a folder of its own ("CD 2 - Live"), and its
 * songs often carry no disc number. Then the folder says it: by the number in its name, else, where no
 * song of the album has a disc, by its place among the album's folders.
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
  const discs = new Map(
    folders.map((folder, i) => {
      const named = DISC.exec(nameOf(folder))?.[1];
      return [folder, named !== undefined ? Number(named) : unnumbered ? i + 1 : null];
    }),
  );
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
