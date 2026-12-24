/**
 * What a person played most, from the plays Airwyrm told of and the histories imported for them. A song is
 * one by its title and first artist, whichever edition or service it was played as. A play hardly heard
 * counts for nothing and one left early for half, as for the seeds. Only imported plays from Spotify, and
 * songs that are here, say their album, so the others count for no album. An album takes two songs of it.
 */
import {
  type MediaRef,
  parseMediaRefKey,
  type Top,
  TOP_ALBUMS_MAX,
  TOP_SONGS_MAX,
  type TopAlbum,
  type TopPeriod,
  type TopSong,
} from '@auralis/schema';
import { z } from 'zod';
import { indexedRow, topLevelOf, topLevelOfKind } from '../libraryIndex/store.js';
import { type OwnedTracks, ownedTrack, ownedTracks } from '../music/catalogue.js';
import { artOf } from '../routes/art.js';
import type { Db } from '../store/connection.js';
import { importedSong, songFound } from '../store/importedPlays.js';
import { streamedTrack } from '../store/streamedTracks.js';
import { searchFold, titleKey } from '../text/fold.js';
import { HEARD_LEAST_MS, SKIPPED_WEIGHT } from './seeds.js';

const HALF_YEAR_MS = 183 * 24 * 60 * 60_000;
const ALBUM_SONGS_LEAST = 2;

interface PlayedSong {
  title: string;
  artist: string;
  weight: number;
  /** What it is known as in `imported_songs`, and by its own ref where Airwyrm played it. */
  names: Set<string>;
  played: MediaRef | null;
  /** Its weight on each album it was played from. */
  albums: Map<string, { title: string; artist: string; weight: number }>;
}

const row = z.object({
  song: z.string(),
  title: z.string(),
  artist: z.string(),
  album: z.string().nullable(),
  ref: z.string().nullable(),
  weight: z.number(),
});

/** The album a song that is here is on. */
function albumOf(db: Db, ref: MediaRef): { title: string; artist: string } | null {
  if (ref.source === 'ytmusic') {
    const song = streamedTrack(db, ref.id);
    return song?.album == null ? null : { title: song.album, artist: song.artists[0] ?? '' };
  }
  const top = topLevelOf(db, ref);
  const album = indexedRow(db, top.source, top.id);
  return album?.kind === 'album'
    ? { title: album.title, artist: album.creators[0]?.name ?? '' }
    : null;
}

const keyOf = (title: string, artist: string) => `${titleKey(title)}\n${searchFold(artist)}`;

function playedSongs(db: Db, userId: string, since: number): PlayedSong[] {
  const rows = z.array(row).parse(
    db
      .prepare(
        `SELECT song, title, artist, album, CASE source WHEN 'airwyrm' THEN track_id END AS ref,
           sum(CASE WHEN played_ms < ? THEN 0 WHEN skipped THEN ? ELSE 1 END) AS weight
         FROM imported_plays WHERE user_id = ? AND at >= ?
         GROUP BY song, album, ref HAVING weight > 0 ORDER BY weight DESC`,
      )
      .all(HEARD_LEAST_MS, SKIPPED_WEIGHT, userId, since),
  );
  const songs = new Map<string, PlayedSong>();
  for (const { song, title, artist, album, ref, weight } of rows) {
    const key = keyOf(title, artist);
    const one: PlayedSong = songs.get(key) ?? {
      title,
      artist,
      weight: 0,
      names: new Set(),
      played: null,
      albums: new Map(),
    };
    songs.set(key, one);
    one.weight += weight;
    one.names.add(song);
    const played = ref === null ? null : parseMediaRefKey(ref);
    one.played ??= played;
    const on =
      album !== null ? { title: album, artist } : played === null ? null : albumOf(db, played);
    if (on === null) continue;
    const onKey = keyOf(on.title, on.artist);
    const held = one.albums.get(onKey);
    // Of an album's editions, the shortest title is the album's own.
    const plain = held && held.title.length <= on.title.length ? held.title : on.title;
    one.albums.set(onKey, { ...on, title: plain, weight: (held?.weight ?? 0) + weight });
  }
  return [...songs.values()].sort((a, b) => b.weight - a.weight);
}

interface PlayedAlbum {
  title: string;
  artist: string;
  weight: number;
  /** The most played first. */
  songs: PlayedSong[];
}

function playedAlbums(songs: readonly PlayedSong[]): PlayedAlbum[] {
  const albums = new Map<string, PlayedAlbum>();
  for (const song of songs) {
    for (const [key, { title, artist, weight }] of song.albums) {
      const held = albums.get(key) ?? { title, artist, weight: 0, songs: [] };
      albums.set(key, held);
      held.weight += weight;
      if (title.length < held.title.length) held.title = title;
      held.songs.push(song);
    }
  }
  return [...albums.values()]
    .filter((album) => album.songs.length >= ALBUM_SONGS_LEAST)
    .sort((a, b) => b.weight - a.weight)
    .slice(0, TOP_ALBUMS_MAX);
}

const since = (period: TopPeriod, now: number) => (period === 'all' ? 0 : now - HALF_YEAR_MS);
const counted = (weight: number) => Math.max(1, Math.round(weight));

/** What a song is here with nothing looked for: the library's track, or what Airwyrm streamed. */
function hereAs(owned: OwnedTracks, song: PlayedSong): MediaRef | null {
  const track = ownedTrack(owned, { title: song.title, artists: [song.artist] });
  if (track !== null) return { source: 'jellyfin', id: track };
  return song.played?.source === 'ytmusic' ? song.played : null;
}

/** What a song is here: the library's track, or one that streams; null when it was not found, or not looked for. */
function refOf(db: Db, owned: OwnedTracks, song: PlayedSong, now: number): MediaRef | null {
  const here = hereAs(owned, song);
  if (here !== null) return here;
  for (const name of song.names) {
    const ref = importedSong(db, name, now);
    if (ref) return ref;
  }
  return null;
}

/** The cover of an album the library lacks: that of one of its songs, where the song names this album. */
function coverOf(db: Db, owned: OwnedTracks, album: PlayedAlbum, now: number) {
  for (const song of album.songs) {
    const ref = refOf(db, owned, song, now);
    if (ref?.source !== 'ytmusic') continue;
    const on = streamedTrack(db, ref.id)?.album;
    if (on != null && titleKey(on) === titleKey(album.title)) return artOf(db, ref);
  }
  return null;
}

export function topPlayed(db: Db, userId: string, period: TopPeriod, now: number): Top {
  const songs = playedSongs(db, userId, since(period, now));
  const owned = ownedTracks(db);
  const held = new Map(
    topLevelOfKind(db, 'album').map((album) => [
      keyOf(album.title, album.creators[0]?.name ?? ''),
      { source: 'jellyfin' as const, id: album.id },
    ]),
  );
  return {
    songs: songs.slice(0, TOP_SONGS_MAX).map((song): TopSong => {
      const ref = refOf(db, owned, song, now);
      const plays = counted(song.weight);
      const [on] = [...song.albums.values()].sort((a, b) => b.weight - a.weight);
      const named = { ref, title: song.title, artists: [song.artist], album: on?.title ?? null };
      if (ref === null) return { ...named, duration: null, art: null, plays };
      const known =
        ref.source === 'ytmusic' ? streamedTrack(db, ref.id) : indexedRow(db, ref.source, ref.id);
      // An export's title may name the edition; what is played has its own.
      const title = known?.title ?? song.title;
      const from = ref.source === 'ytmusic' ? ref : topLevelOf(db, ref);
      return { ...named, title, duration: known?.duration ?? null, art: artOf(db, from), plays };
    }),
    albums: playedAlbums(songs).map((album): TopAlbum => {
      const ref = held.get(keyOf(album.title, album.artist)) ?? null;
      const { title, artist } = album;
      const art = (ref && artOf(db, ref)) ?? coverOf(db, owned, album, now);
      return { ref, title, artist, art, plays: counted(album.weight) };
    }),
  };
}

/** The songs to look for so that the lists can play, and show covers: those in them with anything left to ask. */
export function topToFind(
  db: Db,
  userId: string,
  now: number,
): { song: string; title: string; artist: string }[] {
  const owned = ownedTracks(db);
  const wanted = new Map<string, PlayedSong>();
  for (const period of ['halfYear', 'all'] as const) {
    const songs = playedSongs(db, userId, since(period, now));
    const first = playedAlbums(songs).flatMap((album) => album.songs.slice(0, 1));
    for (const song of [...songs.slice(0, TOP_SONGS_MAX), ...first]) {
      wanted.set(keyOf(song.title, song.artist), song);
    }
  }
  return [...wanted.values()].flatMap((song) => {
    if (hereAs(owned, song) !== null) return [];
    const names = [...song.names];
    // Under several names, the one it was looked for by.
    const name = names.find((one) => songFound(db, one, now) !== null) ?? names[0];
    return name === undefined || songFound(db, name, now)?.settled === true
      ? []
      : [{ song: name, title: song.title, artist: song.artist }];
  });
}
