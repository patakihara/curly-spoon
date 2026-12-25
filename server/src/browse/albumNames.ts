/**
 * Which plays are of one album. An export names each song's own artist, never its album's, so the plays of
 * a musical, a soundtrack or a compilation come under as many artists as sing on it. Two artists' plays of
 * one album title are of one album where:
 *
 * - the library's album of that title holds at least half the songs played of each of them;
 * - or the songs streamed have the same cover;
 * - or such songs were played one right after another, at least twice over, and the library has no album
 *   that either is of. Once can be chance: many an artist has a "Greatest Hits".
 */
import { z } from 'zod';
import { discTitle } from '../adapters/jellyfin/discs.js';
import type { Db } from '../store/connection.js';
import { searchFold, titleKey } from '../text/fold.js';

/** How often songs of a title must follow one another, and within how long, to be of one album. */
const FOLLOWED_LEAST = 2;
const FOLLOWED_MS = 30 * 60_000;

/** An album, or a song, by its title and an artist, whichever edition it is. */
export const keyOf = (title: string, artist: string) => `${titleKey(title)}\n${searchFold(artist)}`;

/** An album of the library's, or one disc of a set. */
interface HeldAlbum {
  id: string;
  title: string;
  artist: string;
}

const heldRow = z.object({ id: z.string(), title: z.string(), artist: z.string() });
const trackRow = z.object({ album: z.string(), title: z.string() });

/** The library's albums by title and artist, the discs of a set together and in their order. */
export function libraryAlbums(db: Db): Map<string, HeldAlbum[]> {
  const discOf = ({ title }: HeldAlbum) => discTitle(title)?.disc ?? 0;
  const albums = new Map<string, HeldAlbum[]>();
  const rows = db
    .prepare(
      `SELECT upstream_id AS id, title, coalesce(json_extract(creators, '$[0].name'), '') AS artist
       FROM index_items WHERE source = 'jellyfin' AND kind = 'album' AND parent_id IS NULL`,
    )
    .all();
  for (const album of z.array(heldRow).parse(rows)) {
    const key = keyOf(album.title, album.artist);
    albums.set(key, [...(albums.get(key) ?? []), album]);
  }
  for (const discs of albums.values()) {
    discs.sort((a, b) => {
      const [one, other] = [discOf(a), discOf(b)];
      return one === other ? 0 : one - other;
    });
  }
  return albums;
}

const songRow = z.object({ album: z.string(), artist: z.string(), title: z.string() });
const coverRow = z.object({ album: z.string(), artist: z.string(), art: z.string() });
const followedRow = z.object({
  album: z.string(),
  artist: z.string(),
  before: z.string(),
  times: z.number(),
});

export interface AlbumName {
  /** One album, whichever artist and edition of it a play names. */
  key: string;
  /** The library's name for its artist, where the library has the album. */
  artist: string | null;
}

export type AlbumNames = (title: string, artist: string) => AlbumName;

/** Says which album a person's play is of, by the album title and the artist it names. */
export function albumNames(db: Db, userId: string): AlbumNames {
  const library = libraryAlbums(db);
  const joined = new Map<string, string>();
  const find = (key: string): string => {
    const to = joined.get(key);
    return to === undefined ? key : find(to);
  };
  /** The library's key leads; else the first by name, so that it is the same whatever was played since. */
  const join = (a: string, b: string) => {
    const [one, other] = [find(a), find(b)].sort((x, y) =>
      library.has(x) === library.has(y) ? (x < y ? -1 : 1) : library.has(x) ? -1 : 1,
    ) as [string, string];
    if (one !== other && !library.has(other)) joined.set(other, one);
  };

  const tracks = new Map<string, string[]>();
  for (const { album, title } of z.array(trackRow).parse(
    db
      .prepare(
        `SELECT parent_id AS album, title FROM index_items
         WHERE source = 'jellyfin' AND kind = 'track' AND parent_id IS NOT NULL`,
      )
      .all(),
  )) {
    tracks.set(album, [...(tracks.get(album) ?? []), titleKey(title)]);
  }
  const byTitle = new Map<string, { key: string; songs: Set<string> }[]>();
  for (const [key, discs] of library) {
    const title = titleKey(discs[0]!.title);
    const songs = new Set(discs.flatMap(({ id }) => tracks.get(id) ?? []));
    byTitle.set(title, [...(byTitle.get(title) ?? []), { key, songs }]);
  }
  const titles = (
    db
      .prepare('SELECT DISTINCT album FROM imported_plays WHERE user_id = ? AND album IS NOT NULL')
      .pluck()
      .all(userId) as string[]
  ).filter((album) => byTitle.has(titleKey(album)));
  const playedOf = new Map<string, { title: string; songs: Set<string> }>();
  for (const { album, artist, title } of z.array(songRow).parse(
    db
      .prepare(
        `SELECT DISTINCT album, artist, title FROM imported_plays
         WHERE user_id = ? AND album IN (SELECT value FROM json_each(?))`,
      )
      .all(userId, JSON.stringify(titles)),
  )) {
    const key = keyOf(album, artist);
    const played = playedOf.get(key) ?? { title: titleKey(album), songs: new Set() };
    playedOf.set(key, played);
    played.songs.add(titleKey(title));
  }
  for (const [key, { title, songs }] of playedOf) {
    if (library.has(key)) continue;
    const shared = (of: Set<string>) => [...songs].filter((song) => of.has(song)).length;
    const [best] = byTitle
      .get(title)!
      .map((album) => ({ key: album.key, held: shared(album.songs) }))
      .sort((a, b) => b.held - a.held);
    if (best !== undefined && best.held * 2 >= songs.size) join(best.key, key);
  }

  const covers = z.array(coverRow).parse(
    db
      .prepare(
        `SELECT DISTINCT t.album, coalesce(json_extract(t.artists, '$[0]'), '') AS artist, t.art_url AS art
         FROM imported_plays p CROSS JOIN streamed_tracks t ON t.id = substr(p.track_id, 9)
         WHERE p.user_id = ? AND p.source = 'airwyrm' AND p.track_id LIKE 'ytmusic:%' AND t.album IS NOT NULL AND t.art_url IS NOT NULL`,
      )
      .all(userId),
  );
  const firstWith = new Map<string, string>();
  for (const { album, artist, art } of covers) {
    // What follows the "=" is only the size asked for.
    const cover = `${titleKey(album)}\n${art.replace(/=[^=/]*$/, '')}`;
    const key = keyOf(album, artist);
    const first = firstWith.get(cover);
    if (first === undefined) firstWith.set(cover, key);
    else join(first, key);
  }

  const followed = z.array(followedRow).parse(
    db
      .prepare(
        `SELECT album, artist, before, count(*) AS times FROM (
           SELECT album, artist, at, lag(album) OVER played AS album_before,
             lag(artist) OVER played AS before, lag(at) OVER played AS at_before
           FROM imported_plays WHERE user_id = ? WINDOW played AS (PARTITION BY source ORDER BY at)
         ) WHERE album = album_before AND artist != before AND at - at_before <= ?
         GROUP BY album, artist, before`,
      )
      .all(userId, FOLLOWED_MS),
  );
  const times = new Map<string, number>();
  for (const { album, times: n } of followed) times.set(album, (times.get(album) ?? 0) + n);
  for (const { album, artist, before } of followed) {
    const [one, other] = [keyOf(album, artist), keyOf(album, before)];
    if (times.get(album)! < FOLLOWED_LEAST) continue;
    if (!library.has(find(one)) && !library.has(find(other))) join(one, other);
  }

  return (title, artist) => {
    const key = find(keyOf(title, artist));
    return { key, artist: library.get(key)?.[0]?.artist ?? null };
  };
}
