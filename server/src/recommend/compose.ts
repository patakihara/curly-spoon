/**
 * Browse's shelves, from a person's seeds and the pool alone, so nothing here asks a service. Each day
 * starts from other seeds. The rules are hard ones: nothing in two shelves, one of each artist, author
 * and host in a shelf, nothing the household holds but among the books featured, and no song played before.
 *
 * Music leads: quick picks and albums, and a shelf each for several songs, where a book or a podcast has one
 * only now and then. Quick picks, albums, books and podcasts take their seeds in turn. A `because` shelf is
 * one seed's own, when enough of it is left. `lucky` is one of each kind from what the person listens to
 * least. An album is new to them: no song of it was played from it. The books featured are dealt before the
 * shelves, of those that have a blurb and a cover, and never more than half of the books to ask for. At most
 * half of them are the household's own, which the person has not begun, by turns with those to ask for.
 */
import type {
  BrowseAlbum,
  BrowseBook,
  BrowseFeature,
  BrowseReason,
  BrowseShelf,
  BrowseShelfId,
  BrowsePodcast,
  BrowseSong,
  SearchBook,
} from '@auralis/schema';
import { BROWSE_SHELF_MAX, FEATURES_MAX } from '@auralis/schema';
import type { AudibleProduct } from '../adapters/audible/client.js';
import type { ReleaseGroupHit } from '../adapters/musicbrainz/schemas.js';
import { songRows } from '../catalogues/songs.js';
import { albumRows } from '../catalogues/albums.js';
import { bookRows, type OwnBooks, ownBookRows } from '../catalogues/books.js';
import { type FoundPodcast, podcastRows } from '../catalogues/podcasts.js';
import { type PoolMedium, candidatesOf, type Seed, seedsOf } from '../store/browse.js';
import type { Db } from '../store/connection.js';
import { albumsHeard, heardBefore } from '../store/importedPlays.js';
import { userPlays } from '../store/listeningSessions.js';
import { streamedTrack } from '../store/streamedTracks.js';
import { searchFold } from '../text/fold.js';
import { albumArtists } from './seeds.js';

const DAY_MS = 24 * 60 * 60_000;
/** The fewest cards a shelf of one seed's is worth. */
export const BECAUSE_LEAST = 5;
/** How many of the heaviest seeds take turns at having a shelf of their own. */
const BECAUSE_OF = 6;
/** How many songs have a shelf of their own, and how many cards each. */
const BECAUSE_SONGS = 3;
const BECAUSE_MOST = 12;
/** Every how many days a book, and then a podcast, has one. */
const SPOKEN_EVERY = 4;
/** How many of a seed's candidates are moved past each day, so its first card changes. */
const DAILY_STEP = 3;
/** The shortest book worth featuring, in minutes. */
const FEATURE_LEAST = 60;

/** A card before its shelf: what it is, whose it is, and which seed led to it. */
interface Card<T> {
  row: T & { because: BrowseReason };
  id: string;
  by: string;
  seed: string;
}

const turned = <T>(list: readonly T[], by: number): T[] =>
  list.length === 0 ? [] : [...list.slice(by % list.length), ...list.slice(0, by % list.length)];

/** Each seed's first, then each one's second, and so on. */
function inTurns<T>(lists: readonly (readonly T[])[]): T[] {
  const longest = Math.max(0, ...lists.map((list) => list.length));
  return Array.from({ length: longest }, (_, i) => lists.flatMap((l) => l.slice(i, i + 1))).flat();
}

/**
 * One medium's cards: every seed's candidates in turns, each candidate once under its first seed, as
 * `rows` lists them for this person. A row `rows` leaves out is gone.
 */
function cardsOf<Item, Row>(
  seeds: readonly Seed[],
  itemsOf: (seed: Seed) => { id: string; item: Item }[],
  rows: (items: Item[]) => { id: string; by: string | null; row: Row }[],
): Card<Row>[] {
  const from = new Map<string, Seed>();
  const items: Item[] = [];
  const all = inTurns(seeds.map((seed) => itemsOf(seed).map((found) => ({ ...found, seed }))));
  for (const { id, item, seed } of all) {
    if (from.has(id)) continue;
    from.set(id, seed);
    items.push(item);
  }
  return rows(items).flatMap(({ id, by, row }) => {
    const seed = from.get(id);
    if (seed === undefined) return [];
    const because = { title: seed.title, heard: seed.heard };
    return [{ row: { ...row, because }, id, by: searchFold(by ?? id), seed: seed.seed }];
  });
}

/** Takes cards from what is left, one of each maker. */
function take<Row>(
  cards: Card<Row>[],
  most: number,
  fits: (card: Card<Row>) => boolean = () => true,
): Card<Row>[] {
  const makers = new Set<string>();
  const taken: Card<Row>[] = [];
  for (const card of cards) {
    if (taken.length === most) break;
    if (!fits(card) || makers.has(card.by)) continue;
    makers.add(card.by);
    taken.push(card);
  }
  return taken;
}

/** A medium's cards, given out to the shelves so that none is given twice. */
class Deck<Row> {
  constructor(
    private readonly seeds: readonly Seed[],
    private cards: Card<Row>[],
  ) {}

  private give(taken: Card<Row>[]): (Row & { because: BrowseReason })[] {
    const gone = new Set(taken.map(({ id }) => id));
    this.cards = this.cards.filter(({ id }) => !gone.has(id));
    return taken.map(({ row }) => row);
  }

  /** The own cards of `most` seeds, of those with enough of them; the heaviest take turns by the day. */
  because(
    day: number,
    most: number,
  ): { because: BrowseReason; rows: (Row & { because: BrowseReason })[] }[] {
    const shelves = [];
    for (const seed of turned(this.seeds.slice(0, BECAUSE_OF), day * most)) {
      if (shelves.length === most) break;
      const taken = take(this.cards, BECAUSE_MOST, (card) => card.seed === seed.seed);
      if (taken.length < BECAUSE_LEAST) continue;
      const because = { title: seed.title, heard: seed.heard };
      shelves.push({ because, rows: this.give(taken) });
    }
    return shelves;
  }

  /** At most `most` of those that `fits`, and with `half` of what is left. */
  features(
    most: number,
    fits: (card: Card<Row>) => boolean,
    { half = false } = {},
  ): (Row & { because: BrowseReason })[] {
    const share = half ? Math.min(most, Math.floor(this.cards.length / 2)) : most;
    return this.give(take(this.cards, share, fits));
  }

  /** Takes out those that `isGone`, given out from elsewhere. */
  without(isGone: (id: string) => boolean): void {
    this.cards = this.cards.filter(({ id }) => !isGone(id));
  }

  lucky(): (Row & { because: BrowseReason })[] {
    const least = [...this.seeds].reverse().find((s) => this.cards.some((c) => c.seed === s.seed));
    return least === undefined
      ? []
      : this.give(take(this.cards, 1, (card) => card.seed === least.seed));
  }

  rest(): (Row & { because: BrowseReason })[] {
    return this.give(take(this.cards, BROWSE_SHELF_MAX));
  }
}

const asinOf = ({ ref }: SearchBook) => (ref.medium === 'book' ? ref.target.ids.asin : undefined);

/** With `mine` null, nothing says what of the household's books they have begun, and none of those is featured. */
export function composeBrowse(
  db: Db,
  userId: string,
  now: number,
  mine: OwnBooks | null,
): { shelves: BrowseShelf[]; features: BrowseFeature[] } {
  const day = Math.floor(now / DAY_MS);
  const pool =
    <Item>(medium: PoolMedium, read: (id: string, item: unknown) => Item | null) =>
    ({ seed }: Seed) =>
      turned(candidatesOf(db, medium, seed), day * DAILY_STEP).flatMap(({ id, item }) => {
        const held = read(id, item);
        return held === null ? [] : [{ id, item: held }];
      });
  const deck = <Item, Row>(
    medium: PoolMedium,
    seeds: Seed[],
    read: (id: string, item: unknown) => Item | null,
    rows: (items: Item[]) => { id: string; by: string | null; row: Row }[],
  ) => {
    return new Deck<Row>(seeds, cardsOf(turned(seeds, day), pool(medium, read), rows));
  };

  const played = new Set(
    userPlays(db, userId).flatMap(({ ref }) => (ref.source === 'ytmusic' ? [ref.id] : [])),
  );
  const heard = heardBefore(db, userId);
  const songs = deck(
    'music',
    seedsOf(db, userId, 'music'),
    (id) => {
      const song = played.has(id) ? undefined : streamedTrack(db, id);
      if (song === undefined || heard({ id, title: song.title, artist: song.artists[0] ?? '' }))
        return null;
      return { ...song, type: 'ATV' as const };
    },
    (items) =>
      songRows(db, userId, items).map((row) => ({
        id: row.ref.id,
        by: row.artists[0] ?? null,
        row,
      })),
  );
  // The pool's items are the adapters' own answers, written by the job.
  const known = albumsHeard(db, userId);
  const albums = deck(
    'albums',
    albumArtists(db, userId).map((artist) => ({ seed: artist, title: artist, heard: true })),
    (_, item) => {
      const album = item as ReleaseGroupHit;
      return known(album.title, album.artistCredit[0]?.name ?? '') ? null : album;
    },
    (items) =>
      albumRows(db, userId, items, { art: true }).flatMap((row) => {
        const id = row.ref.medium === 'album' ? row.ref.target.ids.mbid : undefined;
        return id === undefined || row.item !== null ? [] : [{ id, by: row.artist, row }];
      }),
  );
  const products = new Map<string, AudibleProduct>();
  const booksOf = (rows: (items: AudibleProduct[]) => SearchBook[]) =>
    deck(
      'books',
      seedsOf(db, userId, 'books'),
      (id, item) => {
        const product = item as AudibleProduct;
        products.set(id, product);
        return product;
      },
      (items) =>
        rows(items).flatMap((row) => {
          const id = asinOf(row);
          return id === undefined ? [] : [{ id, by: row.author, row }];
        }),
    );
  const books = booksOf((items) => bookRows(db, userId, items));
  const podcasts = deck(
    'podcasts',
    seedsOf(db, userId, 'podcasts'),
    (_, item) => item as FoundPodcast,
    (items) =>
      podcastRows(db, userId, items).flatMap((row) => {
        const id = row.ref.medium === 'podcast' ? row.ref.target.ids.itunesId : undefined;
        return id === undefined || row.item !== null ? [] : [{ id, by: id, row }];
      }),
  );

  const shelf = (
    id: BrowseShelfId,
    cards: {
      songs?: BrowseSong[];
      albums?: BrowseAlbum[];
      books?: BrowseBook[];
      podcasts?: BrowsePodcast[];
    },
    because: BrowseReason | null = null,
  ): BrowseShelf => ({ id, because, songs: [], albums: [], books: [], podcasts: [], ...cards });

  const isFeature = ({ id }: Card<SearchBook>) => {
    const { description, imageUrl, runtimeMinutes } = products.get(id)!;
    return !!description && imageUrl !== null && (runtimeMinutes ?? 0) >= FEATURE_LEAST;
  };
  const own = booksOf((items) =>
    mine === null ? [] : ownBookRows(db, userId, items, mine),
  ).features(FEATURES_MAX / 2, isFeature);
  // One the person asked for that came is among those to ask for too.
  const [held, authors] = [
    new Set(own.map(asinOf)),
    new Set(own.map(({ author }) => author && searchFold(author))),
  ];
  books.without((id) => held.has(id));
  const asked = books.features(
    FEATURES_MAX - own.length,
    (card) => isFeature(card) && card.row.item === null && !authors.has(card.by),
    { half: true },
  );
  const features = inTurns([asked, own]).map((book): BrowseFeature => {
    const { description, released = null, runtimeMinutes } = products.get(asinOf(book)!)!;
    return { ...book, description: description!, released, duration: runtimeMinutes! * 60 };
  });

  // The surprise is dealt first: one seed's own shelf may take all that is left of its medium.
  const lucky = shelf('lucky', {
    songs: songs.lucky(),
    books: books.lucky(),
    podcasts: podcasts.lucky(),
  });
  const likeSongs = songs.because(day, BECAUSE_SONGS);
  const [likeBook = null] = books.because(day, day % SPOKEN_EVERY === 0 ? 1 : 0);
  const [likePodcast = null] = podcasts.because(
    day,
    day % SPOKEN_EVERY === SPOKEN_EVERY / 2 ? 1 : 0,
  );
  const shelves = [
    shelf('quick-picks', { songs: songs.rest() }),
    ...likeSongs.map(({ rows, because }) => shelf('because', { songs: rows }, because)),
    shelf('albums', { albums: albums.rest() }),
    shelf('books', { books: books.rest() }),
    ...(likeBook === null ? [] : [shelf('because', { books: likeBook.rows }, likeBook.because)]),
    shelf('podcasts', { podcasts: podcasts.rest() }),
    ...(likePodcast === null
      ? []
      : [shelf('because', { podcasts: likePodcast.rows }, likePodcast.because)]),
    lucky,
  ].filter((s) => s.songs.length + s.albums.length + s.books.length + s.podcasts.length > 0);
  return { shelves, features };
}
