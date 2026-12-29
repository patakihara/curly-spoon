/**
 * Which song a Spotify track is, from the rows of a YouTube Music search (`matchSpotifyTrack`) or the
 * library's tracks of its title (`bestRow`, library.ts). Neither names an ISRC, so a row is the track
 * when all three rules hold:
 *
 * 1. **title**: the row's `titleKey` is the track's, or, failing that, a bracket's other name in the
 *    track's title (`Bang a Gong (Get It On)`, listed as `Get It On`);
 * 2. **artist**: one of the row's artists folds (`foldName`, a leading `The` dropped) to one of the
 *    track's, or, for names in
 *    another script (`米津玄師`, `Kenshi Yonezu`), the album's `titleKey` is the track's and the
 *    length is within 2 s;
 * 3. **length**: within `MATCH_LENGTH_MS` (4 s, M3.keep's tolerance); or, when the row's first
 *    artist folds to the track's first artist and its title names no other take (`Live`,
 *    `Classic Version`, `Extended Mix`) than the track's, within `REMASTER_LENGTH_MS` (15 s) or
 *    `REMASTER_LENGTH_SHARE` (8%) of the track, whichever is larger: a remaster or an edit.
 *
 * With either length unknown (a track known only from a Spotify export, a library track with none), rule
 * 3 cannot hold, so the others are stricter: the artist must be one of the track's, album or not, and
 * the two titles must name the same take.
 *
 * Of the rows that pass, the best is one within 4 s, then the one on the track's album, then an album's track (`ATV`)
 * over an official video (`OMV`), then the nearer length, then YouTube Music's order. Only the
 * first `MATCH_ROWS` rows of an answer are weighed. No row passing, the nearest is the one that got
 * furthest through the rules, and it says which rule it failed; it is never added.
 */
import type { YtSong } from '../../adapters/ytmusic/client.js';
import type { SpotifyTrack } from '../../adapters/spotify/schemas.js';
import { foldName, plainTitle, searchFold, titleKey } from '../../text/fold.js';

/** How far a track's length may be from the song's and still be it. */
export const MATCH_LENGTH_MS = 4_000;
/** How far a row on the track's album, with no artist in common, may be from its length. */
export const SAME_ALBUM_LENGTH_MS = 2_000;
/** How far a remaster by the same first artist may be from the track's length, at least. */
export const REMASTER_LENGTH_MS = 15_000;
/** How far, as a share of the track's length, when that is more. */
export const REMASTER_LENGTH_SHARE = 0.08;
/** Words in a title that name another take of the song than its remaster. */
const TAKE =
  /\b(?:live|version|mix|remix|edit|acoustic|demo|instrumental|re-?recorded|unplugged)\b/g;
/** Words in a bracket that make it a note on the take, not another name of the song. */
const NOTE =
  /\b(?:feat|ft|with|from|remaster(?:ed)?|live|version|mix|remix|edit|acoustic|demo|instrumental|mono|stereo|pts?|parts?|soundtrack)\b|\d{4}/;
/** A bracket's words: "(Get It On)". */
const BRACKET = /[([{]([^)\]}]*)[)\]}]/g;
/** How many rows of one search answer are weighed (rows 2 to 4 were the alternatives, live). */
export const MATCH_ROWS = 5;

/** A Spotify track to match: its length null when only a Spotify export names it. */
export type TrackToMatch = Omit<SpotifyTrack, 'durationMs'> & { durationMs: number | null };

/** What of a song the rules weigh: a YouTube Music row, or a library track. */
export interface MatchRow {
  title: string;
  artists: string[];
  album: string | null;
  /** Seconds; null where unknown. */
  duration: number | null;
  type?: YtSong['type'];
}

export type MatchRule = 'title' | 'artist' | 'length';

/** A row seen and not taken, as an unmatched track's report names it. */
export interface NearRow {
  id: string;
  title: string;
  artists: string[];
  album: string | null;
  /** Seconds. */
  duration: number;
  failed: MatchRule;
}

export type TrackMatch = { match: YtSong } | { match: null; near: NearRow | null };

/** The first query: the title as written, its brackets and edition dropped, and the first artist. */
export function nameQuery(track: Pick<TrackToMatch, 'title' | 'artists'>): string {
  return [plainTitle(track.title), track.artists[0] ?? ''].join(' ').trim();
}

/** An artist's name for comparing: folded, a leading "The" dropped. */
const artistKey = (name: string) => foldName(name).replace(/^the\s+/, '');

/** The track's title, then each bracket in it that names the song another way. */
export function titleKeys(title: string): string[] {
  const others = [...title.matchAll(BRACKET)]
    .map((m) => m[1]!.trim())
    .filter((inside) => inside !== '' && !NOTE.test(searchFold(inside)));
  return [titleKey(title), ...others.map(titleKey)];
}

/** The whole title for comparing, a dash's note written as a bracket: "Song - Ao Vivo", "Song (Ao Vivo)". */
export const wholeTitle = (title: string) => searchFold(title).replace(/\s+-\s+(.+)$/, ' ($1)');

/** Every name the track's artists go by: "Yusuf / Cat Stevens" is one artist under two. */
const artistKeys = (artists: readonly string[]) =>
  new Set(artists.flatMap((name) => [name, ...name.split(' / ')]).map(artistKey));

/** How far the two lengths are apart, in milliseconds; null when either is unknown. */
const lengthGap = (track: TrackToMatch, row: MatchRow): number | null =>
  row.duration === null || track.durationMs === null
    ? null
    : Math.abs(row.duration * 1000 - track.durationMs);

/** The row is within `MATCH_LENGTH_MS` of the track, or no length says otherwise. */
export const withinLength = (track: TrackToMatch, row: MatchRow) =>
  (lengthGap(track, row) ?? 0) <= MATCH_LENGTH_MS;

const sameAlbum = (track: TrackToMatch, row: MatchRow) =>
  track.album !== null && row.album !== null && titleKey(track.album) === titleKey(row.album);

const takes = (title: string) => new Set(searchFold(title).match(TAKE) ?? []);

const sameTakes = (a: string, b: string) => {
  const [ours, theirs] = [takes(a), takes(b)];
  return ours.size === theirs.size && [...ours].every((take) => theirs.has(take));
};

/** A remaster: the same first artist, and no take named in the row's title but the track's own. */
function looseLength(track: TrackToMatch, row: MatchRow, gap: number): boolean {
  const [ours, theirs] = [track.artists[0], row.artists[0]];
  if (ours === undefined || theirs === undefined || artistKey(ours) !== artistKey(theirs))
    return false;
  const named = takes(track.title);
  if ([...takes(row.title)].some((take) => !named.has(take))) return false;
  return gap <= Math.max(REMASTER_LENGTH_MS, REMASTER_LENGTH_SHARE * (track.durationMs ?? 0));
}

/** The first rule the row fails, or null when it is the track. */
export function failedRule(track: TrackToMatch, row: MatchRow): MatchRule | null {
  const title =
    titleKeys(track.title).includes(titleKey(row.title)) ||
    wholeTitle(track.title) === wholeTitle(row.title);
  if (!title) return 'title';
  const gap = lengthGap(track, row);
  const ours = artistKeys(track.artists);
  const artist =
    row.artists.some((name) => ours.has(artistKey(name))) ||
    (sameAlbum(track, row) && gap !== null && gap <= SAME_ALBUM_LENGTH_MS);
  if (!artist) return 'artist';
  if (gap === null) return sameTakes(track.title, row.title) ? null : 'title';
  if (gap > MATCH_LENGTH_MS && !looseLength(track, row, gap)) return 'length';
  return null;
}

const RULE_ORDER: readonly MatchRule[] = ['title', 'artist', 'length'];

/** The best of the rows that are the track, by the order above; null when none is. */
export function bestRow<R extends MatchRow>(track: TrackToMatch, rows: readonly R[]): R | null {
  const rank = (row: R, place: number) => {
    const gap = lengthGap(track, row);
    return [
      gap !== null && gap <= MATCH_LENGTH_MS ? 0 : 1,
      sameAlbum(track, row) ? 0 : 1,
      row.type === 'ATV' ? 0 : 1,
      gap ?? Number.POSITIVE_INFINITY,
      place,
    ];
  };
  const passing = rows
    .map((row, place) => ({ row, rank: rank(row, place) }))
    .filter(({ row }) => failedRule(track, row) === null);
  if (passing.length === 0) return null;
  return passing.reduce((a, b) => {
    const n = a.rank.findIndex((value, at) => value !== b.rank[at]);
    return n === -1 || a.rank[n]! < b.rank[n]! ? a : b;
  }).row;
}

export function matchSpotifyTrack(track: TrackToMatch, rows: readonly YtSong[]): TrackMatch {
  const listed = rows.slice(0, MATCH_ROWS);
  const match = bestRow(track, listed);
  if (match !== null) return { match };
  const weighed = listed.map((row) => ({ row, failed: failedRule(track, row) }));
  const furthest = weighed.reduce<(typeof weighed)[number] | null>((best, w) => {
    if (best === null) return w;
    const depth = (x: typeof w) => RULE_ORDER.indexOf(x.failed!);
    return depth(w) > depth(best) ? w : best;
  }, null);
  if (furthest === null) return { match: null, near: null };
  const { id, title, artists, album, duration } = furthest.row;
  return { match: null, near: { id, title, artists, album, duration, failed: furthest.failed! } };
}
