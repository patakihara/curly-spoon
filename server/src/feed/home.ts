/**
 * The top of Home (`GET /api/feed/home`), from what the person played: albums from the songs told and
 * imported (browse/top.ts), books and podcasts as Up next knows them (feed/upNext.ts).
 *
 * `quick` holds, for each kind, the one played last and the one played most in the last month, or the one
 * played second last when those are the same. The kind played last leads. Where a kind has fewer than two,
 * what was played next last of any kind takes the place.
 *
 * `forgotten` holds what was much played or begun, and then left: an album played much and not for two
 * months (`albumsLeft`), a book not finished and untouched for a month, unless they hid it from
 * Audiobookshelf's Continue Listening, and a podcast untouched as long that has something left to hear.
 * The most listened to of each kind take turns by the day, those with a cover first, and the kinds
 * alternate.
 */
import {
  HOME_FORGOTTEN_MAX,
  HOME_QUICK_MAX,
  type HomeCard,
  type MediaRef,
  mediaRefKey,
} from '@auralis/schema';
import { albumNames } from '../browse/albumNames.js';
import { albumShower, albumsLeft, albumsPlayed, type PlayedAlbum } from '../browse/top.js';
import { indexedRow, type StoredRow } from '../libraryIndex/store.js';
import { played, type Reader } from '../lists/reader.js';
import { ownedTracks } from '../music/catalogue.js';
import { entry } from '../routes/library.js';
import type { UserPlay } from '../store/listeningSessions.js';
import { type Heard, heardItems, nextOf, ranked } from './upNext.js';

const DAY_MS = 24 * 60 * 60_000;
const MONTH_MS = 30 * DAY_MS;
/** The least of a book or a podcast that was heard, in seconds, for it to be one begun. */
const HEARD_LEAST = 10 * 60;
/** How many of each kind take turns, and how many of them are moved past each day. */
const POOL = 24;
const DAILY_STEP = 5;

/** Something played, before its card is made. */
interface Played {
  key: string;
  at: number;
  /** How much was played in the last month. */
  lately: number;
  card: () => HomeCard;
}

const turned = <T>(list: readonly T[], by: number): T[] =>
  list.length === 0 ? [] : [...list.slice(by % list.length), ...list.slice(0, by % list.length)];

/** The one played last, and the one played most lately, else the one played second last. */
function pair(newestFirst: readonly Played[]): Played[] {
  const [last, second] = newestFirst;
  if (last === undefined) return [];
  const most = newestFirst.reduce((a, b) => (b.lately > a.lately ? b : a));
  const other = most.lately > 0 && most !== last ? most : second;
  return other === undefined ? [last] : [last, other];
}

function quickOf(kinds: readonly (readonly Played[])[]): Played[] {
  const pairs = kinds.map(pair).filter((two) => two.length > 0);
  const chosen = pairs.sort(([a], [b]) => b!.at - a!.at).flat();
  const others = kinds
    .flat()
    .filter((one) => !chosen.includes(one))
    .sort((a, b) => b.at - a.at);
  return [...chosen, ...others].slice(0, HOME_QUICK_MAX);
}

/** A row's card: a book, or a podcast. */
function spokenCard(r: Reader, row: StoredRow): HomeCard {
  const kind = row.kind === 'book' ? 'book' : 'show';
  const progress = kind === 'book' ? (r.access?.standing(row.id).progress ?? null) : null;
  const { ref, title, sub, art } = entry(row, kind, progress);
  return { ref, kind, title, sub, art, progress };
}

/** What holds a row heard: the book itself, or an episode's podcast. */
const holderOf = (r: Reader, row: StoredRow) =>
  row.parentId === null ? row : indexedRow(r.db, row.source, row.parentId);

export async function composeHome(
  r: Reader,
  plays: readonly UserPlay[],
  inDigests: readonly MediaRef[],
): Promise<{ quick: HomeCard[]; forgotten: HomeCard[] }> {
  const { db, userId, now } = r;
  const day = Math.floor(now / DAY_MS);

  const shown = albumShower(db, ownedTracks(db), now);
  const albumCard = (album: PlayedAlbum) => (): HomeCard => {
    const { ref, title, artist, art } = shown(album);
    return { ref, kind: 'album', title, sub: artist === '' ? null : artist, art, progress: null };
  };
  const nameOf = albumNames(db, userId);
  const everPlayed = albumsPlayed(db, userId, 0, nameOf);
  const lately = new Map(
    albumsPlayed(db, userId, now - MONTH_MS, nameOf).map((album) => [album.key, album.weight]),
  );
  const albums = [...everPlayed]
    .sort((a, b) => b.last - a.last)
    .map((album): Played => ({
      key: album.key,
      at: album.last,
      lately: lately.get(album.key) ?? 0,
      card: albumCard(album),
    }));

  /** How much of each book and podcast was heard, in seconds: of all of it, and of what was heard lately. */
  const heard = new Map<string, { all: number; lately: number }>();
  for (const { ref, at } of heardItems(r, plays, inDigests)) {
    const row = indexedRow(db, ref.source, ref.id);
    if (row === undefined) continue;
    const id = row.parentId ?? row.id;
    const seconds = (r.access?.standing(row.id).progress ?? 0) * (row.duration ?? 0);
    const held = heard.get(id) ?? { all: 0, lately: 0 };
    heard.set(id, {
      all: held.all + seconds,
      lately: held.lately + (at >= now - MONTH_MS ? seconds : 0),
    });
  }
  const spoken = [...ranked(r, plays, inDigests)].flatMap((one) => {
    const holder = holderOf(r, one.row);
    if (holder === undefined) return [];
    const { all = 0, lately = 0 } = heard.get(holder.id) ?? {};
    const key = mediaRefKey({ source: holder.source, id: holder.id });
    return [{ key, at: one.at, lately, all, one, card: () => spokenCard(r, holder) }];
  });
  const books = spoken.filter(({ one }) => one.kind === 'book');
  const shows = spoken.filter(({ one }) => one.kind === 'show');

  const quick = quickOf([albums, shows, books]);
  const taken = new Set(quick.map(({ key }) => key));

  const leftAlbums = albumsLeft(db, userId, everPlayed, now)
    .filter(({ key }) => !taken.has(key))
    .map((album) => albumCard(album)());

  /** Those left for a month with something still to hear, the most heard first. */
  const left = async (of: typeof spoken, hears: (one: Heard) => boolean | Promise<boolean>) => {
    const found: HomeCard[] = [];
    for (const { key, at, all, one, card } of [...of].sort((a, b) => b.all - a.all)) {
      if (found.length === POOL || all < HEARD_LEAST) break;
      if (at >= now - MONTH_MS || taken.has(key) || !(await hears(one))) continue;
      found.push(card());
    }
    return found;
  };
  const leftBooks = await left(
    books,
    ({ row }) => !played(r, row) && r.access?.hidden(row.id) !== true,
  );
  const leftShows = await left(shows, async (one) => (await nextOf(r, one)) !== null);

  const turns = [leftAlbums, leftShows, leftBooks]
    .map((list) => turned(list, day * DAILY_STEP))
    .map((list) => list.sort((a, b) => Number(b.art !== null) - Number(a.art !== null)));
  const forgotten = Array.from({ length: POOL }, (_, i) =>
    turns.flatMap((list) => list.slice(i, i + 1)),
  ).flat();
  return {
    quick: quick.map(({ card }) => card()),
    forgotten: forgotten.slice(0, HOME_FORGOTTEN_MAX),
  };
}
