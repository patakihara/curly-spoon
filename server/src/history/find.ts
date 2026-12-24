/**
 * Finds a song played elsewhere here, by the ids the service it was played at gave it.
 *
 * 1. The household's own track of its title and artist, with nothing asked.
 * 2. Played at YouTube: the video it was, where that is an official song. An upload is looked for by name.
 * 3. Played at Spotify: what MusicBrainz links to YouTube, for the recording found by its ISRC (one ask
 *    gives the links too), by its Spotify address, then by title, artist and length. A link may be to a
 *    video with a long intro, so only an official song as long as what was played is taken.
 * 4. YouTube Music's own search, by the rules of a playlist's import (music/import/resolve.ts).
 *
 * Whoever is away is asked in a later run: being busy never counts as having nothing. Till then a song
 * keeps what it was found as before. YouTube Music refuses an address that asks too fast, so a run
 * stops at its first failure, and a refusal leaves it alone for `YOUTUBE_REST_MS`.
 */
import type { MediaRef } from '@auralis/schema';
import { AdapterError } from '../adapters/http/fetch.js';
import type { MusicBrainzClient } from '../adapters/musicbrainz/client.js';
import type { LinkedRecording } from '../adapters/musicbrainz/schemas.js';
import type { SpotifyTrack } from '../adapters/spotify/schemas.js';
import type { YtSong } from '../adapters/ytmusic/client.js';
import type { JobLog } from '../jobs/schedule.js';
import { householdRef } from '../music/catalogue.js';
import { failedRule, nameQuery, type TrackToMatch, withinLength } from '../music/import/match.js';
import { resolveTrack } from '../music/import/resolve.js';
import type { Db } from '../store/connection.js';
import {
  askedAgain,
  type FoundBy,
  type HowFound,
  importedSong,
  playedAs,
  rememberSong,
  songFound,
} from '../store/importedPlays.js';
import { streamedTrack } from '../store/streamedTracks.js';
import { StepUnavailable } from '../requests/steps.js';

/** How long YouTube Music is left alone once it refuses. */
export const YOUTUBE_REST_MS = 3 * 60 * 60_000;
/** How many songs found before are looked for again in one run. */
export const MOST_AGAIN = 20;
/** After how many songs in a row MusicBrainz was busy for it is left until the next run. */
const BUSY_IN_A_ROW = 3;
/** How many of one route's recordings are looked up, and how many links are tried in all. */
const MOST_RECORDINGS = 2;
const MOST_LINKS = 3;
const REFUSED = new Set([403, 429]);

export interface ElsewhereSong {
  /** Its key in the imported plays. */
  song: string;
  title: string;
  artist: string;
}

export interface SongFinderDeps {
  db: Db;
  now: () => number;
  log: JobLog;
  /** YouTube Music, each ask behind the last; whatever it throws ends the run. */
  youtube: {
    available: () => boolean;
    search: (query: string) => Promise<YtSong[]>;
    song: (id: string) => Promise<YtSong | null>;
  };
  /** What Spotify says of a track; null when it knows none. */
  spotify: (id: string) => Promise<SpotifyTrack | null>;
  /** Null where MusicBrainz is switched off. */
  musicBrainz: Pick<
    MusicBrainzClient,
    'recordingsOfIsrc' | 'recordingsLinkedTo' | 'recording' | 'searchRecordings'
  > | null;
}

/** YouTube Music did not answer. */
class YoutubeAway extends Error {
  constructor(readonly refused: boolean) {
    super('YouTube Music did not answer');
  }
}

const WATCH = /^https?:\/\/(?:(?:www|m|music)\.)?youtube\.com\/watch\?(?:.*&)?v=([\w-]{11})(?:&|$)/;
const SHORT = /^https?:\/\/youtu\.be\/([\w-]{11})(?:\?|$)/;

/** The videos addresses name, YouTube Music's first, as those are songs. */
export function videosOf(links: readonly string[]): string[] {
  const music = (link: string) => (link.includes('//music.youtube.com/') ? 0 : 1);
  const ids = [...links]
    .sort((a, b) => music(a) - music(b))
    .flatMap((link) => WATCH.exec(link)?.[1] ?? SHORT.exec(link)?.[1] ?? []);
  return [...new Set(ids)];
}

type Found = { row: YtSong; by: FoundBy; recording: string };

export class SongFinder {
  private youtubeRestsUntil = Number.NEGATIVE_INFINITY;
  private asking = true;
  private spotifyAway = false;
  private busyInARow = 0;

  constructor(private readonly deps: SongFinderDeps) {}

  /** A new run: whoever was away may be asked again. */
  begin(): void {
    this.asking = true;
    this.spotifyAway = false;
    this.busyInARow = 0;
  }

  /** Whether YouTube Music may be asked. */
  ready(): boolean {
    return (
      this.asking && this.deps.now() >= this.youtubeRestsUntil && this.deps.youtube.available()
    );
  }

  /** What a song is here, looked for when it never was. */
  async find(song: ElsewhereSong): Promise<MediaRef | null> {
    const { db, now } = this.deps;
    const known = importedSong(db, song.song, now());
    return known === undefined ? this.look(song) : known;
  }

  /**
   * Looks again for the songs found by their title alone, or while someone was away: at most
   * `MOST_AGAIN`, those asked about longest ago first, so that a busy MusicBrainz holds up no other song.
   */
  async improve(
    songs: readonly ElsewhereSong[],
    stopped: () => boolean = () => false,
  ): Promise<void> {
    const { db, now } = this.deps;
    const left = [...new Map(songs.map((song) => [song.song, song])).values()]
      .flatMap((song) => {
        const found = songFound(db, song.song, now());
        return found === null || found.settled ? [] : [{ song, askedAt: found.askedAt }];
      })
      .sort((a, b) => a.askedAt - b.askedAt)
      .slice(0, MOST_AGAIN);
    for (const { song } of left) if (this.ready() && !stopped()) await this.look(song);
  }

  private async look(song: ElsewhereSong): Promise<MediaRef | null> {
    const { db, now, log } = this.deps;
    const before = songFound(db, song.song, now());
    if (!this.ready()) return before?.ref ?? null;
    try {
      const found = await this.match(song, before);
      if (found === null) {
        askedAgain(db, song.song, now());
        return before?.ref ?? null;
      }
      const { ref, ...how } = found;
      rememberSong(db, song.song, ref, now(), how);
      return ref;
    } catch (error) {
      this.asking = false;
      if (error instanceof YoutubeAway && error.refused) {
        this.youtubeRestsUntil = now() + YOUTUBE_REST_MS;
      }
      const reason = error instanceof Error ? error.message : 'unknown';
      log.error({ reason }, 'songs played elsewhere: no more are looked for in this run');
      return before?.ref ?? null;
    }
  }

  /** What the song is and how it was found; null to keep what it was found as before. */
  private async match(
    { song, title, artist }: ElsewhereSong,
    before: ReturnType<typeof songFound>,
  ): Promise<(HowFound & { ref: MediaRef | null }) | null> {
    const { db } = this.deps;
    const own = householdRef(db, { title, artists: [artist] });
    if (own !== null) {
      return {
        ref: own,
        by: 'library',
        recording: null,
        type: null,
        exact: false,
        unasked: null,
      };
    }
    const played = playedAs(db, song);
    if (played.youtube !== undefined) {
      const row = await this.song(played.youtube.id);
      if (row !== null) return this.is(row, { by: 'ownId', recording: null, exact: true });
    }

    const { track, away } = await this.track(played.spotify?.id, {
      title,
      artists: [artist],
      album: played.spotify?.album ?? null,
      durationMs: null,
      isrc: null,
    });
    // Without its length, what is found now is a stopgap, and worse than what is held.
    if (away && before !== null) return null;

    const linked = await this.linked(track, played.spotify?.id);
    if (linked.found !== null) {
      const { row, by, recording } = linked.found;
      return this.is(row, { by, recording, exact: isExact(track, row) });
    }
    const recording = linked.recording;
    const unasked = away ? 'spotify' : linked.busy ? 'musicbrainz' : null;
    if (before?.by != null && before.unasked === 'musicbrainz') {
      // YouTube Music's answer is held already; only MusicBrainz was left to ask.
      return linked.busy ? null : { ...before, by: before.by, recording, unasked: null };
    }

    // What each query listed, the name's first.
    const listed: { query: string; rows: YtSong[] }[] = [];
    const { youtubeId } = await resolveTrack(
      {
        db,
        clock: this.deps,
        search: async (query) => {
          const rows = await this.search(query);
          listed.push({ query, rows });
          return rows;
        },
        track: this.deps.spotify,
      },
      played.spotify?.id ?? song,
      track,
    );
    const row = youtubeId === null ? undefined : streamedTrack(db, youtubeId);
    if (row === undefined) {
      return { ref: null, by: 'none', recording, type: null, exact: false, unasked };
    }
    // An import may have matched the track before, with nothing asked now.
    const from = listed.find(({ rows }) => rows.some(({ id }) => id === row.id));
    const by = from !== undefined && from.query === track.isrc ? 'searchIsrc' : 'search';
    const type = from?.rows.find(({ id }) => id === row.id)?.type ?? null;
    return this.is({ ...row, type }, { by, recording, exact: isExact(track, row) }, unasked);
  }

  /** A streamed song, or the household's own track of it. */
  private is(
    row: Pick<YtSong, 'id' | 'title' | 'artists'> & Pick<HowFound, 'type'>,
    how: Omit<HowFound, 'unasked' | 'type'>,
    unasked: HowFound['unasked'] = null,
  ) {
    const ref = householdRef(this.deps.db, row) ?? { source: 'ytmusic' as const, id: row.id };
    return { ref, ...how, type: ref.source === 'ytmusic' ? row.type : null, unasked };
  }

  /** The Spotify track, else what its play names of it. */
  private async track(
    id: string | undefined,
    named: TrackToMatch,
  ): Promise<{ track: TrackToMatch; away: boolean }> {
    if (id === undefined) return { track: named, away: false };
    if (!this.spotifyAway) {
      try {
        return { track: (await this.deps.spotify(id)) ?? named, away: false };
      } catch {
        this.spotifyAway = true;
      }
    }
    return { track: named, away: true };
  }

  /** What MusicBrainz links to YouTube, and the recording the track is there. */
  private async linked(
    track: TrackToMatch,
    spotifyId: string | undefined,
  ): Promise<{ found: Found | null; recording: string | null; busy: boolean }> {
    const nothing = { found: null, recording: null, busy: false };
    // Only a Spotify track has a length or an address to go by.
    if (this.deps.musicBrainz === null || spotifyId === undefined) return nothing;
    if (this.busyInARow >= BUSY_IN_A_ROW) return { ...nothing, busy: true };
    let recording: string | null = null;
    try {
      const seen = new Set<string>();
      let tried = 0;
      for await (const [by, one] of this.recordings(track, spotifyId, seen)) {
        const unknown = one.length === null || track.durationMs === null;
        const fits = !unknown && Math.abs(one.length! - track.durationMs!) <= 4_000;
        // Another mix of the song may carry the same ISRC.
        if (!unknown && !fits) continue;
        if (fits) recording ??= one.id;
        for (const video of videosOf(one.links)) {
          if (tried >= MOST_LINKS) break;
          tried += 1;
          const row = await this.song(video);
          if (row !== null && isTrack(track, row)) {
            this.busyInARow = 0;
            return { found: { row, by, recording: one.id }, recording: one.id, busy: false };
          }
        }
      }
      this.busyInARow = 0;
      return { found: null, recording, busy: false };
    } catch (error) {
      if (!(error instanceof StepUnavailable)) throw error;
      this.busyInARow += 1;
      return { found: null, recording, busy: true };
    }
  }

  /** The recordings the track may be, each once, by the route that takes the fewest asks first. */
  private async *recordings(
    track: TrackToMatch,
    spotifyId: string,
    seen: Set<string>,
  ): AsyncGenerator<[FoundBy, LinkedRecording]> {
    const musicBrainz = this.deps.musicBrainz!;
    if (track.isrc !== null) {
      for (const one of await musicBrainz.recordingsOfIsrc(track.isrc)) {
        seen.add(one.id);
        yield ['isrc', one];
      }
    }
    const unseen = async function* (by: FoundBy, ids: string[]) {
      for (const id of ids.filter((one) => !seen.has(one)).slice(0, MOST_RECORDINGS)) {
        seen.add(id);
        const one = await musicBrainz.recording(id);
        if (one !== null) yield [by, one] as [FoundBy, LinkedRecording];
      }
    };
    const address = `https://open.spotify.com/track/${spotifyId}`;
    yield* unseen('spotifyLink', await musicBrainz.recordingsLinkedTo(address));
    if (track.durationMs === null) return;
    const { recordings } = await musicBrainz.searchRecordings({
      title: nameQuery({ title: track.title, artists: [] }),
      artist: track.artists[0] ?? '',
      fromMs: track.durationMs - 4_000,
      toMs: track.durationMs + 4_000,
    });
    const named = recordings.filter(
      ({ title, artistCredit }) =>
        failedRule(track, {
          title,
          artists: artistCredit.map(({ name }) => name),
          album: null,
          duration: track.durationMs! / 1000,
        }) === null,
    );
    yield* unseen(
      'musicBrainzName',
      named.map(({ id }) => id),
    );
  }

  private search = (query: string) => this.asked(() => this.deps.youtube.search(query));
  private song = (id: string) => this.asked(() => this.deps.youtube.song(id));

  private async asked<T>(ask: () => Promise<T>): Promise<T> {
    if (!this.deps.youtube.available()) throw new YoutubeAway(false);
    try {
      return await ask();
    } catch (error) {
      const status = error instanceof AdapterError ? error.status : undefined;
      throw new YoutubeAway(status !== undefined && REFUSED.has(status));
    }
  }
}

/** The row is as long as the track, both lengths known. */
const isExact = (
  track: TrackToMatch,
  row: Pick<YtSong, 'title' | 'artists' | 'album' | 'duration'>,
) => track.durationMs !== null && withinLength(track, row);

/** A linked song is the track by its length, or by its name where no length is known. */
const isTrack = (track: TrackToMatch, row: YtSong) =>
  track.durationMs === null ? failedRule(track, row) === null : withinLength(track, row);
