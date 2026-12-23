/**
 * Browse's recommendations (`GET /api/feed/shelves`): songs, books and shows from outside the library, each
 * with what it is suggested for. Up next and the second most recent are `GET /api/feed`'s.
 */
import { SearchBook, SearchShow, SearchSong } from './search.js';
import { z } from './zod.js';

/** The most cards of one kind a Browse shelf holds. */
export const BROWSE_SHELF_MAX = 20;

/**
 * Which shelf: songs to play at once, books and podcasts to request, one surprise of each, and
 * `because`, what one thing you listened to leads to, which `because` on the shelf names.
 */
export const BrowseShelfId = z
  .enum(['quick-picks', 'because', 'books', 'podcasts', 'lucky'])
  .openapi('BrowseShelfId');
export type BrowseShelfId = z.infer<typeof BrowseShelfId>;

/**
 * Why a card is here: what it is like, and whether you `heard` that. When you have played no music,
 * it is an album of the library's instead.
 */
export const BrowseReason = z
  .object({ title: z.string(), heard: z.boolean() })
  .openapi('BrowseReason');
export type BrowseReason = z.infer<typeof BrowseReason>;

/** A song that plays at once, as Search lists it. */
export const BrowseSong = z
  .object({ ...SearchSong.shape, because: BrowseReason })
  .openapi('BrowseSong');
export type BrowseSong = z.infer<typeof BrowseSong>;

/** A book to request, as Search lists it. */
export const BrowseBook = z
  .object({ ...SearchBook.shape, because: BrowseReason })
  .openapi('BrowseBook');
export type BrowseBook = z.infer<typeof BrowseBook>;

/** A show to request, as Search lists it. */
export const BrowseShow = z
  .object({ ...SearchShow.shape, because: BrowseReason })
  .openapi('BrowseShow');
export type BrowseShow = z.infer<typeof BrowseShow>;

/** One shelf. Only `lucky` holds more than one kind of card. */
export const BrowseShelf = z
  .object({
    id: BrowseShelfId,
    because: BrowseReason.nullable(),
    songs: z.array(BrowseSong).max(BROWSE_SHELF_MAX),
    books: z.array(BrowseBook).max(BROWSE_SHELF_MAX),
    shows: z.array(BrowseShow).max(BROWSE_SHELF_MAX),
  })
  .openapi('BrowseShelf');
export type BrowseShelf = z.infer<typeof BrowseShelf>;

/** The shelves in the order Browse draws them; an empty one is left out, and nothing is in two. */
export const Browse = z.object({ shelves: z.array(BrowseShelf) }).openapi('Browse');
export type Browse = z.infer<typeof Browse>;
