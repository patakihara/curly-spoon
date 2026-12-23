/**
 * Where a person's Browse starts from: what they listened to, by how much and how lately, on
 * Audiobookshelf, on Jellyfin and in Auralis. A listen counts half as much every sixty days. Someone
 * who has played no music starts from one album of each artist the household holds, marked so.
 */
import { type MediaRef, mediaRefKey } from '@auralis/schema';
import type { PlayedTrack } from '../adapters/jellyfin/client.js';
import { albumTracks, indexedRow, topLevelOf, topLevelOfKind } from '../libraryIndex/store.js';
import type { BrowseMedium, Seed } from '../store/browse.js';
import type { Db } from '../store/connection.js';
import type { UserPlay } from '../store/listening.js';
import { streamedTrack } from '../store/streamedTracks.js';
import { searchFold } from '../text/fold.js';
import type { Heard } from '../upstream/reach.js';

/** The most seeds of one medium. */
export const MOST_SEEDS = 12;
const HALF_LIFE_MS = 60 * 24 * 60 * 60_000;

export interface Listened {
  heard: readonly Heard[];
  tracks: readonly PlayedTrack[];
  plays: readonly UserPlay[];
}

const weight = (count: number, at: number | null, now: number) =>
  count * 0.5 ** (Math.max(0, now - (at ?? 0)) / HALF_LIFE_MS);

/** The heaviest first, one of each group. */
class Tally {
  private readonly items = new Map<string, { group: string; title: string; weight: number }>();

  add(ref: MediaRef, title: string, group: string, more: number): void {
    const key = mediaRefKey(ref);
    const held = this.items.get(key);
    if (held === undefined) this.items.set(key, { group, title, weight: more });
    else held.weight += more;
  }

  seeds(heard: boolean): Seed[] {
    const groups = new Set<string>();
    return [...this.items]
      .sort(([, a], [, b]) => b.weight - a.weight)
      .filter(([, { group }]) => !groups.has(group) && groups.add(group))
      .slice(0, MOST_SEEDS)
      .map(([seed, { title }]) => ({ seed, title, heard }));
  }
}

/** A song's title and first artist, wherever it is from. */
function songOf(db: Db, ref: MediaRef): { title: string; artist: string } | null {
  if (ref.source === 'ytmusic') {
    const song = streamedTrack(db, ref.id);
    return song === undefined ? null : { title: song.title, artist: song.artists[0] ?? '' };
  }
  const row = indexedRow(db, ref.source, ref.id);
  if (row === undefined || row.kind !== 'track') return null;
  return { title: row.title, artist: row.creators[0]?.name ?? '' };
}

function musicSeeds(db: Db, { tracks, plays }: Listened, now: number): Seed[] {
  const tally = new Tally();
  const add = (ref: MediaRef, count: number, at: number | null) => {
    const song = songOf(db, ref);
    if (song !== null) tally.add(ref, song.title, searchFold(song.artist), weight(count, at, now));
  };
  for (const { id, plays: count, playedAt } of tracks) {
    add({ source: 'jellyfin', id }, Math.max(1, count), playedAt);
  }
  for (const { ref, queue, playedAt } of plays) if (queue === 'music') add(ref, 1, playedAt);
  const heard = tally.seeds(true);
  if (heard.length > 0) return heard;

  const owned = new Tally();
  for (const album of topLevelOfKind(db, 'album')) {
    const track = albumTracks(db, album.id)[0];
    if (track === undefined) continue;
    const artist = searchFold(album.creators[0]?.name ?? '');
    owned.add({ source: 'jellyfin', id: track.id }, album.title, artist, album.year ?? 0);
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
    tally.add(top, row.title, mediaRefKey(top), weight(1, updatedAt, now));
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
