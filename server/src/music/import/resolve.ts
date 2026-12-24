/**
 * A Spotify playlist's entries resolved, in order, each to a song of the person's library, else a
 * YouTube Music song, or an unmatched entry with its reason and place (`resolveEntries`).
 *
 * - A track Spotify gives no metadata for is known by what its entry names (`named`, from an export
 *   file), its length unknown. A song in the library (`library`) is taken with no search, and is
 *   never kept in `spotify_matches`, which everyone shares; nor is what a file's own words matched.
 * - A track is searched by its name and first artist (`nameQuery`); only when that finds no match,
 *   or only a remaster more than 4 s off, and the track has an ISRC is the ISRC searched alone. A
 *   row within 4 s from the ISRC wins over the name query's remaster. No third query.
 * - A match's row is written to `streamed_tracks`, as search writes it, so it may stream.
 * - What a track resolved to is kept in `spotify_matches`: a match 30 days, no match 7 days. A
 *   kept track asks nothing.
 * - Searches go one at a time, each starting at least `IMPORT_SEARCH_GAP_MS` after the last ended
 *   (`pacedSearch`), apart from the search route's own.
 * - Unmatched reasons: `noMatch` (searched, nothing passed; the nearest row and the rule it failed
 *   are kept), `notASong` (an episode or a local file), `unavailable` (Spotify has no metadata, nor the entry a name) and
 *   `listFull` (past `LIST_ENTRIES_MAX`, never read or searched).
 */
import { LIST_ENTRIES_MAX, type MediaRef } from '@auralis/schema';
import { z } from 'zod';
import type { Clock } from '../../adapters/musicbrainz/client.js';
import type { SpotifyEntry } from '../../adapters/spotify/client.js';
import type { SpotifyTrack } from '../../adapters/spotify/schemas.js';
import type { YtSong } from '../../adapters/ytmusic/client.js';
import type { Db } from '../../store/connection.js';
import { rememberTracks, streamedTrack } from '../../store/streamedTracks.js';
import {
  matchSpotifyTrack,
  nameQuery,
  type NearRow,
  type TrackToMatch,
  withinLength,
} from './match.js';

/** The least time from one import search's end to the next one's start. */
export const IMPORT_SEARCH_GAP_MS = 2_000;
/** How long a match is kept. */
export const MATCH_KEPT_MS = 30 * 24 * 60 * 60 * 1000;
/** How long a track that matched nothing is kept as such. */
export const NO_MATCH_KEPT_MS = 7 * 24 * 60 * 60 * 1000;

export type UnmatchedReason = 'noMatch' | 'notASong' | 'unavailable' | 'listFull';

export interface Unmatched {
  position: number;
  reason: UnmatchedReason;
  uri: string;
  /** What Spotify, or the export file, names; null where neither was read. */
  title: string | null;
  artists: string[];
  album: string | null;
  durationMs: number | null;
  /** For `noMatch`: the row that got furthest, never added. */
  near: NearRow | null;
}

export type Resolved =
  | { position: number; uri: string; song: MediaRef; unmatched: null }
  | { position: number; uri: string; song: null; unmatched: Unmatched };

/** An entry to resolve; one from an export file with what the file names it. */
export type ImportEntry = SpotifyEntry & {
  named?: Pick<SpotifyTrack, 'title' | 'artists' | 'album'>;
};

export interface ResolveDeps {
  db: Db;
  clock: Pick<Clock, 'now'>;
  /** YouTube Music's song search, paced (`pacedSearch`). */
  search: (query: string) => Promise<YtSong[]>;
  /** The track's Spotify metadata, or null when Spotify has none. */
  track: (id: string) => Promise<SpotifyTrack | null>;
  /** The Jellyfin id of the person's own copy of the track, or null. */
  library?: (track: TrackToMatch) => Promise<string | null>;
}

/** Runs asks one at a time, each at least `gapMs` after the last one ended. */
export function pacer(
  clock: Clock,
  gapMs = IMPORT_SEARCH_GAP_MS,
): <T>(ask: () => Promise<T>) => Promise<T> {
  let tail: Promise<unknown> = Promise.resolve();
  let lastEnded = Number.NEGATIVE_INFINITY;
  return (ask) => {
    const run = async () => {
      const wait = lastEnded + gapMs - clock.now();
      if (wait > 0) await clock.sleep(wait);
      try {
        return await ask();
      } finally {
        lastEnded = clock.now();
      }
    };
    const turn = tail.then(run, run);
    tail = turn.catch(() => undefined);
    return turn;
  };
}

/** `search`, paced. */
export function pacedSearch(
  search: (query: string) => Promise<YtSong[]>,
  clock: Clock,
): (query: string) => Promise<YtSong[]> {
  const paced = pacer(clock);
  return (query) => paced(() => search(query));
}

const nearSchema = z
  .object({
    id: z.string(),
    title: z.string(),
    artists: z.array(z.string()),
    album: z.string().nullable(),
    duration: z.number(),
    failed: z.enum(['title', 'artist', 'length']),
  })
  .nullable();

const keptSchema = z.object({
  youtube_id: z.string().nullable(),
  near: z.string().transform((text) => nearSchema.parse(JSON.parse(text))),
});

type Kept = { youtubeId: string } | { youtubeId: null; near: NearRow | null };

function kept(db: Db, now: number, id: string): Kept | undefined {
  const row = db
    .prepare(
      `SELECT youtube_id, near FROM spotify_matches WHERE spotify_track_id = ?
       AND at > CASE WHEN youtube_id IS NULL THEN ? ELSE ? END`,
    )
    .get(id, now - NO_MATCH_KEPT_MS, now - MATCH_KEPT_MS);
  if (row === undefined) return undefined;
  const { youtube_id: youtubeId, near } = keptSchema.parse(row);
  // A match whose song is no longer streamable is searched again.
  if (youtubeId !== null) return streamedTrack(db, youtubeId) ? { youtubeId } : undefined;
  return { youtubeId: null, near };
}

function keep(db: Db, now: number, id: string, found: Kept): void {
  db.transaction(() => {
    db.prepare(
      `DELETE FROM spotify_matches
       WHERE at <= CASE WHEN youtube_id IS NULL THEN ? ELSE ? END`,
    ).run(now - NO_MATCH_KEPT_MS, now - MATCH_KEPT_MS);
    db.prepare(
      `INSERT INTO spotify_matches (spotify_track_id, youtube_id, reason, near, at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (spotify_track_id) DO UPDATE SET
         youtube_id = excluded.youtube_id, reason = excluded.reason, near = excluded.near,
         at = excluded.at`,
    ).run(
      id,
      found.youtubeId,
      found.youtubeId === null ? 'noMatch' : 'matched',
      JSON.stringify(found.youtubeId === null ? found.near : null),
      now,
    );
  })();
}

/**
 * One Spotify track resolved: kept, or searched by name, then by ISRC. With no length, the track is
 * only a file's word for it, so what it matched is not kept.
 */
export async function resolveTrack(
  deps: ResolveDeps,
  id: string,
  track: TrackToMatch,
): Promise<Kept> {
  const { db, clock } = deps;
  const settle = (found: Kept): Kept => {
    if (track.durationMs !== null) keep(db, clock.now(), id, found);
    return found;
  };
  const matched = (row: YtSong) => {
    rememberTracks(db, [row], clock.now());
    return settle({ youtubeId: row.id });
  };
  const known = kept(db, clock.now(), id);
  if (known) return known;
  const queries = [nameQuery(track), ...(track.isrc === null ? [] : [track.isrc])];
  let near: NearRow | null = null;
  let remaster: YtSong | null = null;
  for (const [n, query] of queries.entries()) {
    const found = matchSpotifyTrack(track, await deps.search(query));
    if (found.match !== null && (remaster === null || withinLength(track, found.match))) {
      if (!withinLength(track, found.match) && n < queries.length - 1) {
        remaster = found.match;
        continue;
      }
      return matched(found.match);
    }
    // The name query's nearest row says more than the ISRC's, unless it found none.
    if (found.match === null && (n === 0 || near === null)) near = found.near;
  }
  if (remaster !== null) return matched(remaster);
  return settle({ youtubeId: null, near });
}

function unmatched(
  entry: SpotifyEntry,
  reason: UnmatchedReason,
  track: TrackToMatch | null = null,
  near: NearRow | null = null,
): Resolved {
  return {
    position: entry.position,
    uri: entry.uri,
    song: null,
    unmatched: {
      position: entry.position,
      reason,
      uri: entry.uri,
      title: track?.title ?? null,
      artists: track?.artists ?? [],
      album: track?.album ?? null,
      durationMs: track?.durationMs ?? null,
      near,
    },
  };
}

/** Each entry resolved, in the playlist's order, as it resolves. */
export async function* resolveEntries(
  deps: ResolveDeps,
  entries: readonly ImportEntry[],
): AsyncGenerator<Resolved> {
  for (const entry of entries) {
    const { position, uri } = entry;
    if (position >= LIST_ENTRIES_MAX) yield unmatched(entry, 'listFull');
    else if (entry.kind === 'notASong') yield unmatched(entry, 'notASong');
    else {
      const track: TrackToMatch | null =
        (await deps.track(entry.id)) ??
        (entry.named === undefined ? null : { ...entry.named, durationMs: null, isrc: null });
      if (track === null) {
        yield unmatched(entry, 'unavailable');
        continue;
      }
      const own = (await deps.library?.(track)) ?? null;
      if (own !== null) {
        yield { position, uri, song: { source: 'jellyfin', id: own }, unmatched: null };
        continue;
      }
      const found = await resolveTrack(deps, entry.id, track);
      yield found.youtubeId === null
        ? unmatched(entry, 'noMatch', track, found.near)
        : {
            position,
            uri,
            song: { source: 'ytmusic', id: found.youtubeId },
            unmatched: null,
          };
    }
  }
}
