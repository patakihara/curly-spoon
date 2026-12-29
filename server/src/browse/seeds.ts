/**
 * Where a person's Browse starts from: what they listened to, by how much and how lately, on
 * Audiobookshelf, on Jellyfin, in Auralis, and before that on Spotify and YouTube Music. A listen
 * counts half as much every sixty days. What was played here comes first, for up to half the places.
 * How much was heard of a song played here is known, so that is what counts, and what its
 * upstream and the listening session counted of the same play does not.
 * Someone who has played no music starts from one album of each artist the household holds, marked so.
 */
import { type MediaRef, mediaRefKey, parseMediaRefKey } from '@auralis/schema';
import type { PlayedTrack } from '../adapters/jellyfin/client.js';
import { albumTracks, indexedRow, topLevelOf, topLevelOfKind } from '../libraryIndex/store.js';
import { type BrowseMedium, type Seed, seedsOf } from '../store/browse.js';
import type { Db } from '../store/connection.js';
import { type importedPlays, songKey } from '../store/importedPlays.js';
import type { UserPlay } from '../store/listeningSessions.js';
import { streamedTrack } from '../store/streamedTracks.js';
import { searchFold } from '../text/fold.js';
import type { Heard } from '../upstream/reach.js';

/** The most seeds of one medium. */
export const MOST_SEEDS = 12;
const HALF_LIFE_MS = 60 * 24 * 60 * 60_000;
/** How far back a listen elsewhere still counts for anything. */
export const IMPORTED_SINCE_MS = 10 * HALF_LIFE_MS;
/** The least a song played elsewhere was heard to count, and what one skipped after that counts. */
export const HEARD_LEAST_MS = 30_000;
export const SKIPPED_WEIGHT = 0.5;

type HeardPlay = ReturnType<typeof importedPlays>[number];

export interface Listened {
  heard: readonly Heard[];
  tracks: readonly PlayedTrack[];
  plays: readonly UserPlay[];
  /** Songs played here, with how much of each was heard. */
  here: readonly HeardPlay[];
  /** Songs played elsewhere, as what they are here. */
  imported: readonly { ref: MediaRef; weight: number }[];
}

const weight = (count: number, at: number | null, now: number) =>
  count * 0.5 ** (Math.max(0, now - (at ?? 0)) / HALF_LIFE_MS);

/** The heaviest first, one of each group. */
class Tally {
  private readonly items = new Map<
    string,
    { seed: string; group: string; title: string; weight: number }
  >();

  /** `key` is what makes two listens the same thing, whichever `ref` each was to. */
  add(key: string, ref: MediaRef, title: string, group: string, more: number): void {
    const held = this.items.get(key);
    if (held === undefined)
      this.items.set(key, { seed: mediaRefKey(ref), group, title, weight: more });
    else held.weight += more;
  }

  /** `first` are seeds that come before any other, whatever they weigh. */
  seeds(heard: boolean, first: readonly Seed[] = []): Seed[] {
    const groups = new Set<string>();
    const before = ({ seed }: { seed: string }) => (first.some((one) => one.seed === seed) ? 0 : 1);
    return [...this.items]
      .sort(([, a], [, b]) => before(a) - before(b) || b.weight - a.weight)
      .filter(([, { group }]) => !groups.has(group) && groups.add(group))
      .slice(0, MOST_SEEDS)
      .map(([, { seed, title }]) => ({ seed, title, heard }));
  }
}

/** A song's title, first artist and length in seconds, wherever it is from. */
export function songOf(
  db: Db,
  ref: MediaRef,
): { title: string; artist: string; duration: number | null } | null {
  if (ref.source === 'ytmusic') {
    const song = streamedTrack(db, ref.id);
    return song === undefined
      ? null
      : { title: song.title, artist: song.artists[0] ?? '', duration: song.duration };
  }
  const row = indexedRow(db, ref.source, ref.id);
  if (row === undefined || row.kind !== 'track') return null;
  return { title: row.title, artist: row.creators[0]?.name ?? '', duration: row.duration };
}

/** A song played elsewhere, and how much. */
export interface ElsewhereSong {
  song: string;
  title: string;
  artist: string;
  weight: number;
}

/** What one play counts for: nothing when it was hardly heard, and half when it was left early. */
const heardWeight = ({ at, playedMs, skipped }: HeardPlay, now: number) =>
  playedMs !== null && playedMs < HEARD_LEAST_MS
    ? 0
    : weight(skipped ? SKIPPED_WEIGHT : 1, at, now);

/** The songs played most and latest elsewhere, one of each artist: twice the seeds, as some are not found. */
export function heaviestElsewhere(plays: readonly HeardPlay[], now: number): ElsewhereSong[] {
  const songs = new Map<string, ElsewhereSong>();
  for (const play of plays) {
    const more = heardWeight(play, now);
    if (more === 0) continue;
    const { song, title, artist } = play;
    const held = songs.get(song);
    if (held === undefined) songs.set(song, { song, title, artist, weight: more });
    else held.weight += more;
  }
  const artists = new Set<string>();
  return [...songs.values()]
    .sort((a, b) => b.weight - a.weight)
    .filter(({ artist }) => {
      const key = searchFold(artist);
      return !artists.has(key) && artists.add(key);
    })
    .slice(0, 2 * MOST_SEEDS);
}

/** Takes the plays known of songs here off what another counter says, each once. */
function toldPlays(db: Db, here: readonly HeardPlay[]) {
  const told = new Map<string, number>();
  for (const { song, planned } of here) if (planned) told.set(song, (told.get(song) ?? 0) + 1);
  /** What is left of `times` plays of `ref`. */
  return (ref: MediaRef, times: number): number => {
    const song = songOf(db, ref);
    const key = song === null ? '' : songKey(song.title, song.artist);
    const off = Math.min(times, told.get(key) ?? 0);
    if (off > 0) told.set(key, told.get(key)! - off);
    return times - off;
  };
}

function musicSeeds(db: Db, { tracks, plays, here, imported }: Listened, now: number): Seed[] {
  const tally = new Tally();
  const count = (ref: MediaRef, more: number) => {
    const song = songOf(db, ref);
    if (song === null) return;
    const { title, artist } = song;
    tally.add(songKey(title, artist), ref, title, searchFold(artist), more);
  };
  const add = (ref: MediaRef, times: number, at: number | null) =>
    count(ref, weight(times, at, now));
  const untoldTracks = toldPlays(db, here);
  for (const { id, plays: times, playedAt } of tracks) {
    const ref: MediaRef = { source: 'jellyfin', id };
    const left = untoldTracks(ref, Math.max(1, times));
    if (left > 0) add(ref, left, playedAt);
  }
  const untoldPlays = toldPlays(db, here);
  for (const { ref, queue, playedAt } of plays) {
    if (queue === 'music' && untoldPlays(ref, 1) > 0) add(ref, 1, playedAt);
  }
  for (const play of here) {
    const ref = parseMediaRefKey(play.trackId);
    const more = heardWeight(play, now);
    if (ref !== null && more > 0) count(ref, more);
  }
  const first = tally.seeds(true).slice(0, MOST_SEEDS / 2);
  for (const { ref, weight: more } of imported) count(ref, more);
  const heard = tally.seeds(true, first);
  if (heard.length > 0) return heard;

  const owned = new Tally();
  for (const album of topLevelOfKind(db, 'album')) {
    const track = albumTracks(db, album.id)[0];
    if (track === undefined) continue;
    const artist = searchFold(album.creators[0]?.name ?? '');
    const ref: MediaRef = { source: 'jellyfin', id: track.id };
    owned.add(track.id, ref, album.title, artist, album.year ?? 0);
  }
  return owned.seeds(false);
}

/** Books and shows, from what Audiobookshelf says was begun; an episode counts for its show. */
function spokenSeeds(db: Db, { heard }: Listened, kind: 'book' | 'show', now: number): Seed[] {
  const tally = new Tally();
  for (const { id, updatedAt } of heard) {
    const top = topLevelOf(db, { source: 'abs', id });
    const row = indexedRow(db, top.source, top.id);
    if (row?.kind !== kind) continue;
    const key = mediaRefKey(top);
    tally.add(key, top, row.title, key, weight(1, updatedAt, now));
  }
  return tally.seeds(true);
}

export function seedsFrom(db: Db, listened: Listened, now: number): Record<BrowseMedium, Seed[]> {
  return {
    music: musicSeeds(db, listened, now),
    books: spokenSeeds(db, listened, 'book', now),
    podcasts: spokenSeeds(db, listened, 'show', now),
  };
}

/** The artists of the songs a person's shelves start from, whose other albums are worth a shelf. */
export function albumArtists(db: Db, userId: string): string[] {
  const artists = seedsOf(db, userId, 'music').flatMap(({ seed, heard }) => {
    const ref = heard ? parseMediaRefKey(seed) : null;
    return (ref === null ? null : songOf(db, ref))?.artist || [];
  });
  return [...new Set(artists)];
}
