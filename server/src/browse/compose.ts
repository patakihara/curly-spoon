/**
 * Browse's shelves, from a person's seeds and the pool alone, so nothing here asks a service. Each day
 * starts from other seeds. The rules are hard ones: nothing in two shelves, one of each artist, author
 * and host in a shelf, nothing the household holds, and no song played before.
 *
 * Quick picks, books and podcasts take their seeds in turn. A `because` shelf is one seed's own, when
 * enough of it is left. `lucky` is one of each kind from what the person listens to least.
 */
import type {
  BrowseBook,
  BrowseReason,
  BrowseShelf,
  BrowseShelfId,
  BrowseShow,
  BrowseSong,
} from '@auralis/schema';
import { BROWSE_SHELF_MAX } from '@auralis/schema';
import type { AudibleProduct } from '../adapters/audible/client.js';
import { songRows } from '../music/catalogue.js';
import { bookRows } from '../requests/books/catalogue.js';
import { type FoundShow, showRows } from '../search/podcasts.js';
import { type BrowseMedium, candidatesOf, type Seed, seedsOf } from '../store/browse.js';
import type { Db } from '../store/connection.js';
import { heardBefore } from '../store/importedPlays.js';
import { userPlays } from '../store/listening.js';
import { streamedTrack } from '../store/streamedTracks.js';
import { searchFold } from '../text/fold.js';

const DAY_MS = 24 * 60 * 60_000;
/** The fewest cards a shelf of one seed's is worth. */
export const BECAUSE_LEAST = 5;
/** How many of the heaviest seeds take turns at having a shelf of their own. */
const BECAUSE_OF = 4;
/** How many of a seed's candidates are moved past each day, so its first card changes. */
const DAILY_STEP = 3;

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
function take<Row>(cards: Card<Row>[], most: number, seed?: string): Card<Row>[] {
  const makers = new Set<string>();
  const taken: Card<Row>[] = [];
  for (const card of cards) {
    if (taken.length === most) break;
    if ((seed !== undefined && card.seed !== seed) || makers.has(card.by)) continue;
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

  /** One seed's own cards, when it has enough of them; the heaviest take turns by the day. */
  because(
    day: number,
  ): { because: BrowseReason; rows: (Row & { because: BrowseReason })[] } | null {
    for (const seed of turned(this.seeds.slice(0, BECAUSE_OF), day)) {
      const taken = take(this.cards, BROWSE_SHELF_MAX, seed.seed);
      if (taken.length < BECAUSE_LEAST) continue;
      return { because: { title: seed.title, heard: seed.heard }, rows: this.give(taken) };
    }
    return null;
  }

  lucky(): (Row & { because: BrowseReason })[] {
    const least = [...this.seeds].reverse().find((s) => this.cards.some((c) => c.seed === s.seed));
    return least === undefined ? [] : this.give(take(this.cards, 1, least.seed));
  }

  rest(): (Row & { because: BrowseReason })[] {
    return this.give(take(this.cards, BROWSE_SHELF_MAX));
  }
}

export function composeBrowse(db: Db, userId: string, now: number): BrowseShelf[] {
  const day = Math.floor(now / DAY_MS);
  const pool =
    <Item>(medium: BrowseMedium, read: (id: string, item: unknown) => Item | null) =>
    ({ seed }: Seed) =>
      turned(candidatesOf(db, medium, seed), day * DAILY_STEP).flatMap(({ id, item }) => {
        const held = read(id, item);
        return held === null ? [] : [{ id, item: held }];
      });
  const deck = <Item, Row>(
    medium: BrowseMedium,
    read: (id: string, item: unknown) => Item | null,
    rows: (items: Item[]) => { id: string; by: string | null; row: Row }[],
  ) => {
    const seeds = seedsOf(db, userId, medium);
    return new Deck<Row>(seeds, cardsOf(turned(seeds, day), pool(medium, read), rows));
  };

  const played = new Set(
    userPlays(db, userId).flatMap(({ ref }) => (ref.source === 'ytmusic' ? [ref.id] : [])),
  );
  const heard = heardBefore(db, userId);
  const songs = deck(
    'music',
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
  const books = deck(
    'books',
    (_, item) => item as AudibleProduct,
    (items) =>
      bookRows(db, userId, items).flatMap((row) =>
        row.ref.medium !== 'book' || row.ref.target.ids.asin === undefined
          ? []
          : [{ id: row.ref.target.ids.asin, by: row.author, row }],
      ),
  );
  const shows = deck(
    'podcasts',
    (_, item) => item as FoundShow,
    (items) =>
      showRows(db, userId, items, null).flatMap((row) => {
        const id = row.ref.medium === 'podcast' ? row.ref.target.ids.itunesId : undefined;
        return id === undefined || row.item !== null ? [] : [{ id, by: id, row }];
      }),
  );

  const shelf = (
    id: BrowseShelfId,
    cards: { songs?: BrowseSong[]; books?: BrowseBook[]; shows?: BrowseShow[] },
    because: BrowseReason | null = null,
  ): BrowseShelf => ({ id, because, songs: [], books: [], shows: [], ...cards });

  // The surprise is dealt first: one seed's own shelf may take all that is left of its medium.
  const lucky = shelf('lucky', {
    songs: songs.lucky(),
    books: books.lucky(),
    shows: shows.lucky(),
  });
  const likeSong = songs.because(day);
  const likeBook = books.because(day);
  const likeShow = shows.because(day);
  return [
    shelf('quick-picks', { songs: songs.rest() }),
    ...(likeSong === null ? [] : [shelf('because', { songs: likeSong.rows }, likeSong.because)]),
    shelf('books', { books: books.rest() }),
    ...(likeBook === null ? [] : [shelf('because', { books: likeBook.rows }, likeBook.because)]),
    shelf('podcasts', { shows: shows.rest() }),
    ...(likeShow === null ? [] : [shelf('because', { shows: likeShow.rows }, likeShow.because)]),
    lucky,
  ].filter((s) => s.songs.length + s.books.length + s.shows.length > 0);
}
