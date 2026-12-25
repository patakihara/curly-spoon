/**
 * Browse's recommendations (`GET /api/feed/shelves`): songs, albums, books and shows from outside the library,
 * each with what it is suggested for. And what a person played most (`GET /api/feed/top`). Up next and the second most recent are `GET /api/feed`'s.
 */
import { ArtUrl, MediaRef } from './play.js';
import { SearchAlbum, SearchBook, SearchShow, SearchSong } from './search.js';
import { z } from './zod.js';

/** The most cards of one kind a Browse shelf holds. */
export const BROWSE_SHELF_MAX = 20;

/**
 * Which shelf: songs to play at once, albums by the artists you play, books and podcasts to request,
 * one surprise of each kind but albums, and
 * `because`, what one thing you listened to leads to, which `because` on the shelf names.
 */
export const BrowseShelfId = z
  .enum(['quick-picks', 'because', 'albums', 'books', 'podcasts', 'lucky'])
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

/** An album to request, as Search lists it. */
export const BrowseAlbum = z
  .object({ ...SearchAlbum.shape, because: BrowseReason })
  .openapi('BrowseAlbum');
export type BrowseAlbum = z.infer<typeof BrowseAlbum>;

/** A show to request, as Search lists it. */
export const BrowseShow = z
  .object({ ...SearchShow.shape, because: BrowseReason })
  .openapi('BrowseShow');
export type BrowseShow = z.infer<typeof BrowseShow>;

/** The most books Home features, two in each of its rows. */
export const FEATURES_MAX = 6;

/** A book to request with what there is to say of it: what it is about, when it came out, and its length. */
export const BrowseFeature = z
  .object({
    ...BrowseBook.shape,
    description: z.string(),
    /** The day it came out; null where only its `year` is known. */
    released: z.string().date().nullable(),
    /** In seconds. */
    duration: z.number().positive(),
  })
  .openapi('BrowseFeature');
export type BrowseFeature = z.infer<typeof BrowseFeature>;

/** One shelf. Only `lucky` holds more than one kind of card. */
export const BrowseShelf = z
  .object({
    id: BrowseShelfId,
    because: BrowseReason.nullable(),
    songs: z.array(BrowseSong).max(BROWSE_SHELF_MAX),
    albums: z.array(BrowseAlbum).max(BROWSE_SHELF_MAX),
    books: z.array(BrowseBook).max(BROWSE_SHELF_MAX),
    shows: z.array(BrowseShow).max(BROWSE_SHELF_MAX),
  })
  .openapi('BrowseShelf');
export type BrowseShelf = z.infer<typeof BrowseShelf>;

/**
 * What Home shows, by row. `BrowseShelfId`'s are the shelves here, a `because` one with the row of its kind:
 * songs' in `because`, a book's in `books`, a show's in `podcasts`. `topSongs` and `topAlbums` are `GET
 * /api/feed/top`, and `quickPlay` and `forgotten` are `GET /api/feed/home`'s. `features1` to `features3`
 * hold two of `features` each, in turn. The others a player fills from its own library: what the person
 * `pinned`, what is not finished (`continue`), the next episodes and books (`upNext`), albums `added`
 * last, and the household's `ownBooks` and `ownShows`.
 */
export const HomeRowId = z
  .enum([
    'pinned',
    'quickPlay',
    'continue',
    'forgotten',
    'quick-picks',
    'features1',
    'because',
    'topSongs',
    'albums',
    'features2',
    'topAlbums',
    'upNext',
    'added',
    'features3',
    'ownBooks',
    'ownShows',
    'books',
    'podcasts',
    'lucky',
  ])
  .openapi('HomeRowId');
export type HomeRowId = z.infer<typeof HomeRowId>;

/**
 * The shelves, an empty one left out and nothing in two; the books to feature, which are on no shelf; and
 * the order of Home's rows, for whoever has not set their own.
 */
export const Browse = z
  .object({
    shelves: z.array(BrowseShelf),
    features: z.array(BrowseFeature).max(FEATURES_MAX),
    rows: z.array(HomeRowId),
  })
  .openapi('Browse');
export type Browse = z.infer<typeof Browse>;

/** How far back plays count: half a year, or all there are. */
export const TopPeriod = z.enum(['halfYear', 'all']).openapi('TopPeriod');
export type TopPeriod = z.infer<typeof TopPeriod>;

export const TopQuery = z.object({ period: TopPeriod.default('halfYear') });
export type TopQuery = z.infer<typeof TopQuery>;

/** The most songs, and the most albums, `GET /api/feed/top` names. */
export const TOP_SONGS_MAX = 50;
export const TOP_ALBUMS_MAX = 20;

/**
 * A song played much: `ref` is the library's own track, or one that streams, or null while it is known by
 * name alone. One left early counts as half a play.
 */
export const TopSong = z
  .object({
    ref: MediaRef.nullable(),
    title: z.string(),
    artists: z.array(z.string()),
    album: z.string().nullable(),
    duration: z.number().nonnegative().nullable(),
    art: ArtUrl.nullable(),
    plays: z.number().int().positive(),
  })
  .openapi('TopSong');
export type TopSong = z.infer<typeof TopSong>;

/** An album several songs of were played: `ref` is the library's own, or null. */
export const TopAlbum = z
  .object({
    ref: MediaRef.nullable(),
    title: z.string(),
    artist: z.string(),
    art: ArtUrl.nullable(),
    plays: z.number().int().positive(),
  })
  .openapi('TopAlbum');
export type TopAlbum = z.infer<typeof TopAlbum>;

/** What a person played most, here and in the histories imported for them; the most played first. */
export const Top = z
  .object({
    songs: z.array(TopSong).max(TOP_SONGS_MAX),
    albums: z.array(TopAlbum).max(TOP_ALBUMS_MAX),
  })
  .openapi('Top');
export type Top = z.infer<typeof Top>;
