/**
 * Browse's recommendations (`GET /api/feed/shelves`): songs, albums, books and podcasts from outside the library,
 * and books of it not begun, each with what it is suggested for. And what a person played most (`GET /api/feed/top`). Up next and the second most recent are `GET /api/feed`'s.
 */
import { Availability, CardFields } from './card.js';
import { CardKind, MediaRef } from './play.js';
import { SearchAlbum, SearchBook, SearchPodcast, SearchSong } from './search.js';
import { z } from './zod.js';

/** The most cards of one kind a Browse shelf holds. */
export const BROWSE_SHELF_MAX = 20;

/**
 * `quick-picks`: songs that play at once. `because`: what one thing you listened to leads to, which the shelf's
 * own `because` names. `albums`: by the artists you play. `books` and `podcasts`: to ask for. `lucky`: a
 * surprise of each kind but albums.
 */
export const BrowseShelfId = z
  .enum(['quick-picks', 'because', 'albums', 'books', 'podcasts', 'lucky'])
  .openapi('BrowseShelfId');
export type BrowseShelfId = z.infer<typeof BrowseShelfId>;

/** Why a card is here: what it is like. */
export const BrowseReason = z
  .object({
    /** Of what it is like. */
    title: z.string(),
    /**
     * Whether you listened to that. Someone who has played no music gets an album of the library's here
     * instead.
     */
    heard: z.boolean(),
  })
  .openapi('BrowseReason');
export type BrowseReason = z.infer<typeof BrowseReason>;

/** A song that plays at once, as Search lists it, and why it is here. */
export const BrowseSong = z
  .object({ ...SearchSong.shape, because: BrowseReason })
  .openapi('BrowseSong');
export type BrowseSong = z.infer<typeof BrowseSong>;

/** A book to ask for, as Search lists it, and why it is here. */
export const BrowseBook = z
  .object({ ...SearchBook.shape, because: BrowseReason })
  .openapi('BrowseBook');
export type BrowseBook = z.infer<typeof BrowseBook>;

/** An album to ask for, as Search lists it, and why it is here. */
export const BrowseAlbum = z
  .object({ ...SearchAlbum.shape, because: BrowseReason })
  .openapi('BrowseAlbum');
export type BrowseAlbum = z.infer<typeof BrowseAlbum>;

/** A podcast to ask for, as Search lists it, and why it is here. */
export const BrowsePodcast = z
  .object({ ...SearchPodcast.shape, because: BrowseReason })
  .openapi('BrowsePodcast');
export type BrowsePodcast = z.infer<typeof BrowsePodcast>;

/** The most books Home features, two in each of its rows. */
export const FEATURES_MAX = 6;

/**
 * A book to ask for, or one the library has that the person has not begun, with what there is to say of it. One
 * the library has plays: `item` is that book, `availability` is `owned`, and `status` is null.
 */
export const BrowseFeature = z
  .object({
    ...BrowseBook.shape,
    /** What it is about. */
    description: z.string(),
    /** The day it came out, as `2026-12-29`; null where only its `year` is known. */
    released: z.string().date().nullable(),
    /** In seconds. */
    duration: z.number().positive(),
  })
  .openapi('BrowseFeature');
export type BrowseFeature = z.infer<typeof BrowseFeature>;

/** A row of cards, at most 20 of a kind. Only `lucky` has more than one kind. */
export const BrowseShelf = z
  .object({
    id: BrowseShelfId,
    /** What all of the shelf is like, on a `because` shelf; null on any other. */
    because: BrowseReason.nullable(),
    /** The shelf's songs, in order. */
    songs: z.array(BrowseSong).max(BROWSE_SHELF_MAX),
    /** The shelf's albums, in order. */
    albums: z.array(BrowseAlbum).max(BROWSE_SHELF_MAX),
    /** The shelf's books, in order. */
    books: z.array(BrowseBook).max(BROWSE_SHELF_MAX),
    /** The shelf's podcasts, in order. */
    podcasts: z.array(BrowsePodcast).max(BROWSE_SHELF_MAX),
  })
  .openapi('BrowseShelf');
export type BrowseShelf = z.infer<typeof BrowseShelf>;

/**
 * A row of a home page, and what fills it:
 *
 * - `quick-picks`, `because`, `albums`, `books`, `podcasts` and `lucky`: the shelf of that `id` here. A
 *   `because` shelf goes with the row of its kind: one of songs in `because`, of books in `books`, of podcasts in
 *   `podcasts`.
 * - `features1`, `features2` and `features3`: two of `features` each, in turn.
 * - `topSongs` and `topAlbums`: `GET /api/feed/top`.
 * - `quickPlay` and `forgotten`: `quick` and `forgotten` of `GET /api/feed/home`.
 * - `continue` and `upNext`: what is not finished, and the next episodes and books. A client makes them from
 *   its library and `GET /api/feed`.
 * - `ownBooks` and `ownPodcasts`: the household's books and podcasts, from `GET
 *   /api/library/{medium}`.
 * - `added`: the albums added last. No route says which: a client that keeps its own copy of the library knows them.
 * - `pinned`: what the person pinned, which only the client knows.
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
    'ownPodcasts',
    'books',
    'podcasts',
    'lucky',
  ])
  .openapi('HomeRowId');
export type HomeRowId = z.infer<typeof HomeRowId>;

/** What the person might like: from outside the library, but for some of the `features`. */
export const Browse = z
  .object({
    /** An empty one is left out, and nothing is in two. */
    shelves: z.array(BrowseShelf),
    /** Books to show large, at most 6, and at most 3 that the library has. They are on no shelf. */
    features: z.array(BrowseFeature).max(FEATURES_MAX),
    /** The order of a home page's rows, for whoever has not set their own. */
    rows: z.array(HomeRowId),
  })
  .openapi('Browse');
export type Browse = z.infer<typeof Browse>;

/** How far back plays count: `halfYear`, or `all` there are. */
export const TopPeriod = z.enum(['halfYear', 'all']).openapi('TopPeriod');
export type TopPeriod = z.infer<typeof TopPeriod>;

/** Which plays count. */
export const TopQuery = z.object({
  /** How far back plays count, half a year unless given. */
  period: TopPeriod.default('halfYear'),
});
export type TopQuery = z.infer<typeof TopQuery>;

/** The most songs, and the most albums, `GET /api/feed/top` names. */
export const TOP_SONGS_MAX = 50;
export const TOP_ALBUMS_MAX = 20;

/** A song played much. */
export const TopSong = z
  .object({
    /**
     * The library's own track, or a song that streams; null while it is known by name alone, and cannot play.
     */
    ref: MediaRef.nullable(),
    /** Always `track`. */
    kind: CardKind,
    ...CardFields,
    /** While `ref` is null, `external` and not `requestable`: a search finds what to ask for. */
    availability: Availability,
    /** The same as `creators`. */
    artists: z.array(z.string()),
    /** The title of the album it is on, also where that is not its `parent`; null when it is not known. */
    album: z.string().nullable(),
    /** In seconds; null when it is not known. */
    duration: z.number().nonnegative().nullable(),
    /** How many times it was played. One left early counts as half a play. */
    plays: z.number().int().positive(),
  })
  .openapi('TopSong');
export type TopSong = z.infer<typeof TopSong>;

/** An album several songs of were played. */
export const TopAlbum = z
  .object({
    /** The library's own; null for one the library lacks. */
    ref: MediaRef.nullable(),
    /** Always `album`. */
    kind: CardKind,
    ...CardFields,
    /** While `ref` is null, `external` and not `requestable`: a search finds what to ask for. */
    availability: Availability,
    /** The one of the `creators`; empty when nobody is named. */
    artist: z.string(),
    /** How many times songs of it were played. */
    plays: z.number().int().positive(),
  })
  .openapi('TopAlbum');
export type TopAlbum = z.infer<typeof TopAlbum>;

/** What a person played most, here and in the histories imported for them. */
export const Top = z
  .object({
    /** The most played first, at most 50. */
    songs: z.array(TopSong).max(TOP_SONGS_MAX),
    /** The most played first, at most 20. */
    albums: z.array(TopAlbum).max(TOP_ALBUMS_MAX),
  })
  .openapi('Top');
export type Top = z.infer<typeof Top>;
