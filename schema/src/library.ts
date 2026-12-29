/**
 * The library as the web shell shows it: the person's books, podcast shows and albums from the
 * library index, each with where they stand with it, and one book, show or album opened. Every
 * part here is an object or a string enum, so both generated clients can carry it: availability
 * is one object with its kind, and the details only that kind has.
 */
import { ArtUrl, MediaRef, MediaRefKey, PlaybackChapter, YoutubeFlag } from './play.js';
import { RequestRef, RequestStatus } from './requests.js';
import { z } from './zod.js';

/** From 0 to 1. */
export const Fraction = z.number().min(0).max(1);

/** `books`, `podcasts` (shows) or `music` (albums). */
export const LibraryMedium = z.enum(['books', 'podcasts', 'music']).openapi('LibraryMedium');
export type LibraryMedium = z.infer<typeof LibraryMedium>;

/** One library list, by its medium, as it sits in a path. */
export const LibraryParams = z.object({
  /** Which list. */
  medium: LibraryMedium,
});
export type LibraryParams = z.infer<typeof LibraryParams>;

/**
 * `owned`: in the household's library, and plays. `streamable`: outside it, and plays all the same; `POST
 * /api/keep` brings it in. `requested`: on its way. `external`: neither.
 */
export const AvailabilityKind = z
  .enum(['owned', 'streamable', 'requested', 'external'])
  .openapi('AvailabilityKind');
export type AvailabilityKind = z.infer<typeof AvailabilityKind>;

/** Where you stand with an item. */
export const Availability = z
  .object({
    kind: AvailabilityKind,
    /** How far the request is; there exactly when `kind` is `requested`. */
    status: RequestStatus.optional(),
    /** How much of it is downloaded, from 0 to 1; there only while `status` is `downloading`. */
    progress: Fraction.optional(),
    /** Whether it can be asked for; there exactly when `kind` is `external`. */
    requestable: z.boolean().optional(),
  })
  .superRefine((value, ctx) => {
    const requested = value.kind === 'requested';
    const external = value.kind === 'external';
    const misplaced = (key: string) =>
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: [key], message: `not on ${value.kind}` });
    if (requested && value.status === undefined) misplaced('status');
    if (!requested && value.status !== undefined) misplaced('status');
    if (value.status !== 'downloading' && value.progress !== undefined) misplaced('progress');
    if (external !== (value.requestable !== undefined)) misplaced('requestable');
  })
  .openapi('Availability');
export type Availability = z.infer<typeof Availability>;

/** What a library list holds: books, podcast shows, or albums. */
export const LibraryEntryKind = z.enum(['book', 'show', 'album']).openapi('LibraryEntryKind');
export type LibraryEntryKind = z.infer<typeof LibraryEntryKind>;

/** A book, a show or an album in a list. */
export const LibraryEntry = z
  .object({
    ref: MediaRef,
    kind: LibraryEntryKind,
    title: z.string(),
    /** Its authors, its host or its artists, in one line; null when nobody is named. */
    sub: z.string().nullable(),
    art: ArtUrl.nullable(),
    /** How far through a book you are, from 0 to 1; null when not begun, and on a show or an album. */
    progress: Fraction.nullable(),
    availability: Availability,
    youtube: YoutubeFlag,
  })
  .openapi('LibraryEntry');
export type LibraryEntry = z.infer<typeof LibraryEntry>;

/** A request still on its way, shown beside a list until its item arrives. It has no ref until then. */
export const RequestedEntry = z
  .object({
    /** The request's, as `GET /api/requests/{id}` takes it. */
    id: z.string(),
    kind: LibraryEntryKind,
    title: z.string(),
    /** Its author, its host or its artist; null when nobody is named. */
    sub: z.string().nullable(),
    art: ArtUrl.nullable(),
    /** Always `requested`. */
    availability: Availability,
  })
  .openapi('RequestedEntry');
export type RequestedEntry = z.infer<typeof RequestedEntry>;

/** `title`; `artist`, by each entry's `sub`; or `random`, shuffled by a seed. */
export const LibrarySort = z.enum(['title', 'artist', 'random']).openapi('LibrarySort');
export type LibrarySort = z.infer<typeof LibrarySort>;

/** The largest seed: a shuffle's seed is an unsigned 32-bit whole number. */
export const LIBRARY_SEED_MAX = 2 ** 32 - 1;

/**
 * What a random order is made of, a whole number from 0 to 2^32-1: the same one gives the same order. Null when
 * the order is not `random`.
 */
const LibrarySeed = z.number().int().min(0).max(LIBRARY_SEED_MAX);

/** How to order a library list. */
export const LibraryQuery = z.object({
  /** `title` unless given. */
  sort: LibrarySort.default('title'),
  /**
   * The seed to shuffle by, a whole number from 0 to 2^32-1. Without one, `random` draws a new one. Any other
   * order ignores it.
   */
  seed: z
    .preprocess((v) => (typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : v), LibrarySeed)
    .optional(),
});
export type LibraryQuery = z.infer<typeof LibraryQuery>;

/** The person's books, shows or albums. */
export const LibraryList = z
  .object({
    /** In the order asked. */
    items: z.array(LibraryEntry),
    /** What they asked for that is still on its way. */
    requested: z.array(RequestedEntry),
    /** The order they are in. */
    sort: LibrarySort,
    seed: LibrarySeed.nullable(),
  })
  .superRefine((value, ctx) => {
    if ((value.sort === 'random') !== (value.seed !== null)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['seed'], message: 'only random has' });
    }
  })
  .openapi('LibraryList');
export type LibraryList = z.infer<typeof LibraryList>;

/** One item. */
export const ItemParams = z.object({ ref: MediaRefKey });
export type ItemParams = z.infer<typeof ItemParams>;

/** By when each was published, the `oldest` or the `newest` first. */
export const EpisodeOrder = z.enum(['oldest', 'newest']).openapi('EpisodeOrder');
export type EpisodeOrder = z.infer<typeof EpisodeOrder>;

/** By when each was published, the `oldest` or the `newest` first, or at `random`. */
export const ShowSort = z.enum([...EpisodeOrder.options, 'random']).openapi('ShowSort');
export type ShowSort = z.infer<typeof ShowSort>;

/** What a random order of a show's episodes is made of. */
export const EpisodeSeed = z
  .number()
  .int()
  .min(0)
  .max(2 ** 32 - 1);

/** How a show's page lists its episodes. */
export const ItemQuery = z.object({
  /**
   * The order, for this answer alone. Without it, the one the person chose for the show (`PUT
   * /api/items/{ref}/sort`), else the show's own: the oldest first for a serial, the newest first for any
   * other. Any other page ignores it.
   */
  sort: EpisodeOrder.optional(),
});
export type ItemQuery = z.infer<typeof ItemQuery>;

/** The order a person wants a show's episodes in. */
export const SortBody = z
  .object({
    /**
     * Null puts the show's own order back. `random` is one order that holds until `random` is asked for again,
     * which makes another.
     */
    sort: ShowSort.nullable(),
  })
  .openapi('SortBody');
export type SortBody = z.infer<typeof SortBody>;

/** `small` for a row in a list, `medium` for a card or a page's header, `large` for a whole screen. */
export const ArtSize = z.enum(['small', 'medium', 'large']).openapi('ArtSize');
export type ArtSize = z.infer<typeof ArtSize>;

/** The size of a picture. */
export const ArtQuery = z.object({
  /** Scales the picture down to fit. Without it, it comes as it is stored. */
  size: ArtSize.optional(),
});
export type ArtQuery = z.infer<typeof ArtQuery>;

/** The image bytes the art route answers. */
export const ImageBytes = z.string().openapi({ format: 'binary' });

/** An episode, as its show's page lists it. */
export const ItemEpisode = z
  .object({
    ref: MediaRef,
    title: z.string(),
    /** Always null here. The episode's own page has its notes, in `episode.description`. */
    description: z.string().nullable(),
    /** When it was published, in milliseconds since the epoch; null when its feed does not say. */
    publishedAt: z.number().int().nullable(),
    /** In seconds; null when it is not known. */
    duration: z.number().nonnegative().nullable(),
    /** How far through it you are, from 0 to 1; null when not begun. */
    progress: Fraction.nullable(),
    /** Whether you are done with it now. */
    finished: z.boolean(),
    /** Whether you have ever finished it: true during a replay too, until it is marked unplayed. */
    played: z.boolean(),
    /** True when you do not follow its show, and players draw it greyed out. Playing it follows the show. */
    absent: z.boolean(),
  })
  .openapi('ItemEpisode');
export type ItemEpisode = z.infer<typeof ItemEpisode>;

/** A track, as its album's page lists it. */
export const ItemTrack = z
  .object({
    ref: MediaRef,
    /** Its number on the album, or on its disc; null when it has none. */
    number: z.number().int().positive().nullable(),
    title: z.string(),
    /** Its artists, in one line; null when nobody is named. */
    sub: z.string().nullable(),
    /** In seconds; null when it is not known. */
    duration: z.number().nonnegative().nullable(),
  })
  .openapi('ItemTrack');
export type ItemTrack = z.infer<typeof ItemTrack>;

/** A track of an album, for a player that keeps its own copy of the library. */
export const LibraryTrack = z
  .object({
    ref: MediaRef,
    title: z.string(),
    /** Each by name. */
    artists: z.array(z.string()),
    /** Its number on the album, or on its disc; null when it has none. */
    number: z.number().int().positive().nullable(),
    /** Which disc it is on, from 1; null when the album does not say. */
    disc: z.number().int().positive().nullable(),
    /** In seconds; null when it is not known. */
    duration: z.number().nonnegative().nullable(),
  })
  .openapi('LibraryTrack');
export type LibraryTrack = z.infer<typeof LibraryTrack>;

/** An album with every track it holds. */
export const LibraryAlbum = z
  .object({
    ref: MediaRef,
    title: z.string(),
    /** Each by name. */
    artists: z.array(z.string()),
    /** When it came out; null when it is not known. */
    year: z.number().int().nullable(),
    art: ArtUrl.nullable(),
    /** In the order of their discs and numbers. */
    tracks: z.array(LibraryTrack),
  })
  .openapi('LibraryAlbum');
export type LibraryAlbum = z.infer<typeof LibraryAlbum>;

/** The whole of a person's music. */
export const LibraryMusic = z
  .object({
    /** Every album, by title. */
    albums: z.array(LibraryAlbum),
  })
  .openapi('LibraryMusic');
export type LibraryMusic = z.infer<typeof LibraryMusic>;

/** What an item is. */
export const ItemKind = z.enum(['book', 'show', 'episode', 'album']).openapi('ItemKind');
export type ItemKind = z.infer<typeof ItemKind>;

/** What only an episode's page has. */
export const ItemEpisodeAbout = z
  .object({
    /**
     * Its show. An episode that plays from its show's own feed names itself here, as that show is in no
     * library.
     */
    show: MediaRef,
    /** Its notes, as the show's feed gives them, which may be HTML; null when it has none. */
    description: z.string().nullable(),
    /** When it was published, in milliseconds since the epoch; null when its feed does not say. */
    publishedAt: z.number().int().nullable(),
    /** Whether you are done with it now. */
    finished: z.boolean(),
    /** Whether you have ever finished it: true during a replay too, until it is marked unplayed. */
    played: z.boolean(),
  })
  .openapi('ItemEpisodeAbout');
export type ItemEpisodeAbout = z.infer<typeof ItemEpisodeAbout>;

/**
 * An earlier listen of a book or a show: a place the person left it at. An `add` with its `id` as `listen` goes
 * on with it.
 */
export const ItemListen = z
  .object({
    id: z.string(),
    /** The book, or the episode the listen is on. */
    ref: MediaRef,
    /**
     * Which chapter of the book it is in, by its place among them, from 0; left out for an episode, and in a
     * book with none.
     */
    chapter: z.number().int().nonnegative().optional(),
    /** Of that chapter or that episode; null in a book with no chapters. */
    title: z.string().nullable(),
    /** How far into `ref` it is, in seconds. */
    position: z.number().nonnegative(),
    /** How long `ref` is, in seconds; null when it is not known. */
    duration: z.number().nonnegative().nullable(),
    /** When it was last heard, in milliseconds since the epoch. */
    heardAt: z.number().int(),
  })
  .openapi('ItemListen');
export type ItemListen = z.infer<typeof ItemListen>;

/**
 * The page of a book, a show, an episode or an album: what every page has, then what only its kind has. A list
 * that is not its kind's is empty.
 */
export const ItemDetail = z
  .object({
    ref: MediaRef,
    kind: ItemKind,
    title: z.string(),
    /** Its authors, its host or its artists, in one line, or an episode's show; null when nobody is named. */
    sub: z.string().nullable(),
    art: ArtUrl.nullable(),
    /** How far through it you are, from 0 to 1; null when not begun, and on a show or an album. */
    progress: Fraction.nullable(),
    /** How long it is, in seconds; null on a show, and when it is not known. */
    duration: z.number().nonnegative().nullable(),
    availability: Availability,
    /** Of a book, in order. */
    chapters: z.array(PlaybackChapter),
    /** Of a show, in the order of `sort`. */
    episodes: z.array(ItemEpisode),
    /** Of an album, in order. */
    tracks: z.array(ItemTrack),
    /**
     * Of a book or a show: the person's earlier listens of it, the one heard last first. The latest is not
     * among them, as that is what Play on it goes on with, nor is one with nothing left to play, or heard for
     * less than a minute.
     */
    listens: z.array(ItemListen),
    /** There on an episode's page, and on no other. */
    episode: ItemEpisodeAbout.optional(),
    /** The order `episodes` are in; there on a show's page, and on no other. */
    sort: ShowSort.optional(),
    /**
     * What the order is made of, on a show in random order; else left out. An `add` from the page sends it
     * along.
     */
    seed: EpisodeSeed.optional(),
    /**
     * Whether you follow the show; there on a show's page, and on no other. Every show counts as followed while
     * your setting `showEveryonesLibrary` is on.
     */
    following: z.boolean().optional(),
    /**
     * What asks for a lossless copy of an album whose every track is a song kept from YouTube Music, with `POST
     * /api/requests`; null on any other page, and while albums cannot be asked for.
     */
    request: RequestRef.nullable(),
    youtube: YoutubeFlag,
  })
  .superRefine((value, ctx) => {
    const owner = { chapters: 'book', episodes: 'show', tracks: 'album' } as const;
    for (const [list, kind] of Object.entries(owner) as [keyof typeof owner, ItemKind][]) {
      if (value.kind !== kind && value[list].length > 0) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: [list], message: `only a ${kind} has` });
      }
    }
    if ((value.kind === 'show') !== (value.sort !== undefined)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['sort'], message: 'only a show has' });
    }
    if ((value.kind === 'show') !== (value.following !== undefined)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['following'],
        message: 'only a show has',
      });
    }
    if (value.request !== null && value.kind !== 'album') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['request'],
        message: 'only an album has',
      });
    }
    if ((value.kind === 'episode') !== (value.episode !== undefined)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['episode'],
        message: 'only an episode has',
      });
    }
  })
  .openapi('ItemDetail');
export type ItemDetail = z.infer<typeof ItemDetail>;

/** An artist of the music library, and their picture. */
export const ArtistPicture = z.object({ name: z.string(), art: ArtUrl }).openapi('ArtistPicture');
export type ArtistPicture = z.infer<typeof ArtistPicture>;

/** The artists that have a picture. */
export const ArtistPictures = z
  .object({
    /** By name. */
    artists: z.array(ArtistPicture),
  })
  .openapi('ArtistPictures');
export type ArtistPictures = z.infer<typeof ArtistPictures>;
