/**
 * What a person played most, from what they played here and the histories imported for them. A song is
 * one by its title and first artist, whichever edition or service it was played as. A play hardly heard
 * counts for nothing and one left early for half, as for the seeds. Only imported plays from Spotify, and
 * songs that are here, say their album, so the others count for no album. An album takes two songs of it,
 * whoever sings them (home/albumNames.ts).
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
import { indexedRow, topLevelOf } from '../libraryIndex/store.js';
import { type OwnedTracks, ownedTrack, ownedTracks, sameArtists } from '../catalogues/songs.js';
import { artOf } from '../library/art.js';
import { NAMED_ONLY, songCard } from '../library/cards.js';
import { liveKeeps } from '../library/keptSongs.js';
import type { Db } from '../store/connection.js';
import {
  HERE,
  importedSong,
  importsEnd,
  HEARD_LEAST_MS,
  SKIPPED_WEIGHT,
} from '../store/importedPlays.js';
import { streamedTrack, tracksOfAlbum } from '../store/streamedTracks.js';
import { plainTitle, searchFold, titleKey } from '../text/fold.js';
import { type AlbumNames, albumNames, keyOf, libraryAlbums } from './albumNames.js';

const DAY_MS = 24 * 60 * 60_000;
const HALF_YEAR_MS = 183 * DAY_MS;
const ALBUM_SONGS_LEAST = 2;
/** When an album counts as played much and left: how many plays, and how long ago the last was. */
const LEFT_PLAYS_LEAST = 10;
const LEFT_MS = 60 * DAY_MS;
/** How many of an album's songs are looked for, one at a time, until one shows its cover. */
const COVER_SONGS = 3;
/** Whose an album is that no one artist has half the songs of. */
const VARIOUS = 'Various Artists';
/** How many albums left are known, for Home to show some of. */
const LEFT_MOST = 24;

interface PlayedSong {
  title: string;
  artist: string;
  weight: number;
  /** What it is known as in `imported_songs`, and by its own ref where it was played here. */
  names: Set<string>;
  played: MediaRef | null;
  /** Its weight on each album it was played from, and when it last was. */
  albums: Map<string, { title: string; artist: string; weight: number; last: number }>;
}

const row = z.object({
  song: z.string(),
  title: z.string(),
  artist: z.string(),
  album: z.string().nullable(),
  ref: z.string().nullable(),
  weight: z.number(),
  last: z.number(),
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

function playedSongs(
  db: Db,
  userId: string,
  since: number,
  nameOf: AlbumNames = albumNames(db, userId),
): PlayedSong[] {
  const rows = z.array(row).parse(
    db
      .prepare(
        `SELECT song, title, artist, album, CASE WHEN source IN ${HERE} THEN track_id END AS ref,
           sum(CASE WHEN played_ms < ? THEN 0 WHEN skipped THEN ? ELSE 1 END) AS weight,
           max(CASE WHEN played_ms < ? THEN 0 ELSE at END) AS last
         FROM imported_plays WHERE user_id = ? AND at >= ?
         GROUP BY song, album, ref HAVING weight > 0 ORDER BY weight DESC`,
      )
      .all(HEARD_LEAST_MS, SKIPPED_WEIGHT, HEARD_LEAST_MS, userId, since),
  );
  const songs = new Map<string, PlayedSong>();
  for (const { song, title, artist, album, ref, weight, last } of rows) {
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
    const { key: onKey, artist: whose } = nameOf(on.title, on.artist);
    const held = one.albums.get(onKey);
    // Of an album's editions, the shortest title is the album's own.
    const plain = held && held.title.length <= on.title.length ? held.title : on.title;
    one.albums.set(onKey, {
      title: plain,
      artist: whose ?? on.artist,
      weight: (held?.weight ?? 0) + weight,
      last: Math.max(held?.last ?? 0, last),
    });
  }
  return [...songs.values()].sort((a, b) => b.weight - a.weight);
}

export interface PlayedAlbum {
  /** One album, whichever edition of it was played. */
  key: string;
  title: string;
  artist: string;
  weight: number;
  /** When a song of it was last played from it. */
  last: number;
  /** The most played first. */
  songs: PlayedSong[];
}

/** Whose an album is: the artist of at least half its songs, else of various ones. */
function albumArtist({ key, songs }: PlayedAlbum): string {
  const of = new Map<string, { name: string; songs: number }>();
  for (const song of songs) {
    const name = song.albums.get(key)!.artist;
    const held = of.get(searchFold(name)) ?? { name, songs: 0 };
    of.set(searchFold(name), { ...held, songs: held.songs + 1 });
  }
  const [most] = [...of.values()].sort((a, b) => b.songs - a.songs);
  return most !== undefined && most.songs * 2 >= songs.length ? most.name : VARIOUS;
}

/** The albums those songs were played from, the most played first. */
function playedAlbums(songs: readonly PlayedSong[]): PlayedAlbum[] {
  const albums = new Map<string, PlayedAlbum>();
  for (const song of songs) {
    for (const [key, { title, artist, weight, last }] of song.albums) {
      const held = albums.get(key) ?? { key, title, artist, weight: 0, last: 0, songs: [] };
      albums.set(key, held);
      held.weight += weight;
      held.last = Math.max(held.last, last);
      if (title.length < held.title.length) held.title = title;
      held.songs.push(song);
    }
  }
  for (const album of albums.values()) album.artist = albumArtist(album);
  return [...albums.values()].sort((a, b) => b.weight - a.weight);
}

/** Whether an album was played as one, and not a song of it alone. */
const playedWhole = ({ songs }: PlayedAlbum) => songs.length >= ALBUM_SONGS_LEAST;

const topAlbums = (songs: readonly PlayedSong[]) =>
  playedAlbums(songs).filter(playedWhole).slice(0, TOP_ALBUMS_MAX);

/** Every album of all a person's plays, kept while their names are. */
const everPlayed = new WeakMap<AlbumNames, PlayedAlbum[]>();

/** Every album a person played a song from since `since`, the most played first. */
export function albumsPlayed(
  db: Db,
  userId: string,
  since: number,
  nameOf: AlbumNames = albumNames(db, userId),
): readonly PlayedAlbum[] {
  const held = since === 0 ? everPlayed.get(nameOf) : undefined;
  if (held !== undefined) return held;
  const albums = playedAlbums(playedSongs(db, userId, since, nameOf));
  if (since === 0) everPlayed.set(nameOf, albums);
  return albums;
}

/**
 * The albums a person played much and then left, the most played first. An export says nothing of the time
 * after it, so an album still played within two months of its end counts as left only after half a year.
 */
export function albumsLeft(
  db: Db,
  userId: string,
  played: readonly PlayedAlbum[],
  now: number,
): PlayedAlbum[] {
  const ended = importsEnd(db, userId) ?? now;
  const left = ({ last }: PlayedAlbum) =>
    last < now - LEFT_MS && (last < ended - LEFT_MS || last < now - HALF_YEAR_MS);
  return played
    .filter((album) => album.weight >= LEFT_PLAYS_LEAST && playedWhole(album) && left(album))
    .slice(0, LEFT_MOST);
}

const since = (period: TopPeriod, now: number) => (period === 'all' ? 0 : now - HALF_YEAR_MS);
const counted = (weight: number) => Math.max(1, Math.round(weight));

/** What a song is here: the library's track, or one that streams; null when it was not found, or not looked for. */
function refOf(db: Db, owned: OwnedTracks, song: PlayedSong, now: number): MediaRef | null {
  const track = ownedTrack(owned, { title: song.title, artists: [song.artist] });
  if (track !== null) return { source: 'jellyfin', id: track };
  if (song.played?.source === 'ytmusic') return song.played;
  for (const name of song.names) {
    const ref = importedSong(db, name, now);
    if (ref) return ref;
  }
  return null;
}

/**
 * The cover of an album the library lacks, or has none for: that of one of its songs, where the song names
 * this album, else of any song known by one of its artists that does.
 */
function coverOf(db: Db, owned: OwnedTracks, album: PlayedAlbum, now: number) {
  for (const song of album.songs) {
    const ref = refOf(db, owned, song, now);
    if (ref?.source !== 'ytmusic') continue;
    const on = streamedTrack(db, ref.id)?.album;
    if (on != null && titleKey(on) === titleKey(album.title)) return artOf(db, ref);
  }
  const artists = [album.artist, ...album.songs.map(({ artist }) => artist)].map(searchFold);
  for (const track of tracksOfAlbum(db, plainTitle(album.title))) {
    if (titleKey(track.album ?? '') !== titleKey(album.title)) continue;
    if (!sameArtists(artists, track.artists.map(searchFold))) continue;
    const art = artOf(db, { source: 'ytmusic', id: track.id });
    if (art !== null) return art;
  }
  return null;
}

/** Says of an album played which one of the library's it is, if any, and what its cover is. */
export function albumShower(db: Db, owned: OwnedTracks, now: number) {
  const library = libraryAlbums(db);
  return (album: PlayedAlbum): Omit<TopAlbum, 'plays'> => {
    const { title, artist } = album;
    // A set whose discs are albums of their own opens at its first.
    const discs = (library.get(album.key) ?? []).map(({ id }): MediaRef => ({
      source: 'jellyfin',
      id,
    }));
    const art = discs.map((disc) => artOf(db, disc)).find((cover) => cover !== null);
    return {
      ref: discs[0] ?? null,
      kind: 'album',
      title,
      creators: artist === '' ? [] : [artist],
      artist,
      art: art ?? coverOf(db, owned, album, now),
      parent: null,
      availability: discs.length === 0 ? NAMED_ONLY : { kind: 'owned' },
    };
  };
}

export function topPlayed(db: Db, userId: string, period: TopPeriod, now: number): Top {
  const songs = playedSongs(db, userId, since(period, now));
  const owned = ownedTracks(db);
  const shown = albumShower(db, owned, now);
  const keeps = liveKeeps(db, userId);
  return {
    songs: songs.slice(0, TOP_SONGS_MAX).map((song): TopSong => {
      const ref = refOf(db, owned, song, now);
      const plays = counted(song.weight);
      const [on] = [...song.albums.values()].sort((a, b) => b.weight - a.weight);
      const artists = [song.artist];
      const card = ref === null ? null : songCard(db, ref, keeps);
      return {
        ref,
        kind: 'track',
        // An export's title may name the edition; what is played has its own.
        title: card?.title ?? song.title,
        creators: artists,
        artists,
        album: on?.title ?? null,
        duration: card?.duration ?? null,
        art: card?.art ?? null,
        parent: card?.parent ?? null,
        availability: card?.availability ?? NAMED_ONLY,
        plays,
      };
    }),
    albums: topAlbums(songs).map((album): TopAlbum => ({
      ...shown(album),
      plays: counted(album.weight),
    })),
  };
}

/** The songs to look for so that the lists can play, and show covers: those in them not looked for yet. */
export function topToFind(
  db: Db,
  userId: string,
  now: number,
): { song: string; title: string; artist: string }[] {
  const owned = ownedTracks(db);
  const shown = albumShower(db, owned, now);
  const nameOf = albumNames(db, userId);
  const looked = ({ names }: PlayedSong) =>
    [...names].some((name) => importedSong(db, name, now) !== undefined);
  const wanted = new Map<string, PlayedSong>();
  const want = (song: PlayedSong) => {
    if (!looked(song)) wanted.set(keyOf(song.title, song.artist), song);
  };
  for (const period of ['halfYear', 'all'] as const) {
    const songs = playedSongs(db, userId, since(period, now), nameOf);
    const left = period === 'all' ? albumsLeft(db, userId, playedAlbums(songs), now) : [];
    const albums = [...topAlbums(songs), ...left];
    for (const song of [
      ...songs.slice(0, TOP_SONGS_MAX),
      ...albums.flatMap((album) => album.songs.slice(0, 1)),
    ]) {
      if (refOf(db, owned, song, now) === null) want(song);
    }
    // A song that is here is looked for too where its album has no cover: the search shows one.
    for (const album of albums) {
      const next = album.songs.slice(0, COVER_SONGS).find((song) => !looked(song));
      if (next !== undefined && shown(album).art === null) want(next);
    }
  }
  return [...wanted.values()].flatMap(({ names, title, artist }) => {
    const [song] = names;
    return song === undefined ? [] : [{ song, title, artist }];
  });
}
