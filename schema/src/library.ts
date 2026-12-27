/**
 * The library as the web shell shows it: the person's books, podcast shows and albums from the
 * library index, each with where they stand with it, and one book, show or album opened. Every
 * part here is an object or a string enum, so both generated clients can carry it: availability
 * is one object with its kind, and the details only that kind has.
 */
import { ArtUrl, MediaRef, MediaRefKey, PlaybackChapter, YoutubeFlag } from './play.js';
import { RequestRef, RequestStatus } from './requests.js';
import { z } from './zod.js';

/** A share of a whole, from 0 to 1: how far through an item, or a download. */
export const Fraction = z.number().min(0).max(1);

/** Which list: books, podcast shows, or music albums. */
export const LibraryMedium = z.enum(['books', 'podcasts', 'music']).openapi('LibraryMedium');
export type LibraryMedium = z.infer<typeof LibraryMedium>;

/** One library list, by its medium, as it sits in a path. */
export const LibraryParams = z.object({ medium: LibraryMedium });
export type LibraryParams = z.infer<typeof LibraryParams>;

/**
 * Where you stand with an item: `owned`, in your library; `streamable`, playing straight away
 * and keepable; `requested`, on its way; or `external`, neither.
 */
export const AvailabilityKind = z
  .enum(['owned', 'streamable', 'requested', 'external'])
  .openapi('AvailabilityKind');
export type AvailabilityKind = z.infer<typeof AvailabilityKind>;

/**
 * Where you stand with an item, on every card and row. A request carries its `status` and, only
 * while it downloads, its `progress`; an external item says whether it is `requestable`. Nothing
 * else carries any of them.
 */
export const Availability = z
  .object({
    kind: AvailabilityKind,
    status: RequestStatus.optional(),
    progress: Fraction.optional(),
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

/**
 * One book, show or album in a list: its title, its author, host or artist (`sub`), its art, how
 * far through it you are (null for a show or an album, or one not started), and where you stand
 * with it.
 */
export const LibraryEntry = z
  .object({
    ref: MediaRef,
    kind: LibraryEntryKind,
    title: z.string(),
    sub: z.string().nullable(),
    art: ArtUrl.nullable(),
    progress: Fraction.nullable(),
    availability: Availability,
    youtube: YoutubeFlag,
  })
  .openapi('LibraryEntry');
export type LibraryEntry = z.infer<typeof LibraryEntry>;

/**
 * A request still on its way, shown beside a person's list until its item arrives. It has no ref
 * until the index finds it, so it goes by its request's id. Its availability is `requested`.
 */
export const RequestedEntry = z
  .object({
    id: z.string(),
    kind: LibraryEntryKind,
    title: z.string(),
    sub: z.string().nullable(),
    art: ArtUrl.nullable(),
    availability: Availability,
  })
  .openapi('RequestedEntry');
export type RequestedEntry = z.infer<typeof RequestedEntry>;

/**
 * How a library list is ordered: by title; by `artist`, meaning each list's `sub` (a book's
 * authors, a show's host, an album's artists); or `random`, shuffled by a seed.
 */
export const LibrarySort = z.enum(['title', 'artist', 'random']).openapi('LibrarySort');
export type LibrarySort = z.infer<typeof LibrarySort>;

/** The largest seed: a shuffle's seed is an unsigned 32-bit whole number. */
export const LIBRARY_SEED_MAX = 2 ** 32 - 1;

/** A shuffle's seed, a whole number from 0 to 2^32-1. */
const LibrarySeed = z.number().int().min(0).max(LIBRARY_SEED_MAX);

/**
 * How to order a library list, title when absent, and, for `random`, the seed to shuffle by. A
 * query value arrives as text, so only plain digits read as a seed. The seed is ignored with any
 * other sort, so an address may keep it; with `random` and no seed, the server draws one.
 */
export const LibraryQuery = z.object({
  sort: LibrarySort.default('title'),
  seed: z
    .preprocess((v) => (typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : v), LibrarySeed)
    .optional(),
});
export type LibraryQuery = z.infer<typeof LibraryQuery>;

/**
 * The signed-in person's books, shows or albums, those in the libraries they may open, in the
 * order asked: the sort used, and the seed it shuffled by, null unless random.
 */
export const LibraryList = z
  .object({
    items: z.array(LibraryEntry),
    requested: z.array(RequestedEntry),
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

/** One book, show, episode or album, by its ref as it sits in a path. */
export const ItemParams = z.object({ ref: MediaRefKey });
export type ItemParams = z.infer<typeof ItemParams>;

/** Episodes by when each was published: oldest first or newest first. */
export const EpisodeOrder = z.enum(['oldest', 'newest']).openapi('EpisodeOrder');
export type EpisodeOrder = z.infer<typeof EpisodeOrder>;

/** How a show's episodes are sorted: by when each was published, or at random. */
export const ShowSort = z.enum([...EpisodeOrder.options, 'random']).openapi('ShowSort');
export type ShowSort = z.infer<typeof ShowSort>;

/** What a random order of a show's episodes is made of. */
export const EpisodeSeed = z
  .number()
  .int()
  .min(0)
  .max(2 ** 32 - 1);

/**
 * How a show's page lists its episodes: oldest or newest first; when absent, as the person chose
 * for the show (`SortBody`), else in its own order (oldest first for a serial show, newest first
 * otherwise). Any other page ignores it.
 */
export const ItemQuery = z.object({ sort: EpisodeOrder.optional() });
export type ItemQuery = z.infer<typeof ItemQuery>;

/**
 * The order a person wants a show's episodes in; null puts the show's own order back. Random is one
 * order that holds until random is asked for again, which makes another.
 */
export const SortBody = z.object({ sort: ShowSort.nullable() }).openapi('SortBody');
export type SortBody = z.infer<typeof SortBody>;

/**
 * How large art is drawn: `small` in a list's row, `medium` on a card or a page's header, `large`
 * on Now Playing. The upstream scales it down to fit; with no size, art comes as it is stored.
 */
export const ArtSize = z.enum(['small', 'medium', 'large']).openapi('ArtSize');
export type ArtSize = z.infer<typeof ArtSize>;

/** The size art is asked for at, if any. */
export const ArtQuery = z.object({ size: ArtSize.optional() });
export type ArtQuery = z.infer<typeof ArtQuery>;

/** The image bytes the art route answers. */
export const ImageBytes = z.string().openapi({ format: 'binary' });

/**
 * One episode of a show: its description, when it was published (milliseconds since the epoch),
 * its length in seconds, how far through it you are, whether you finished it, whether you have
 * finished it at least once (`played`: true during a replay too, until it is marked unplayed), and
 * whether it is greyed out (`absent`) because you do not follow its show; playing it follows the show.
 */
export const ItemEpisode = z
  .object({
    ref: MediaRef,
    title: z.string(),
    description: z.string().nullable(),
    publishedAt: z.number().int().nullable(),
    duration: z.number().nonnegative().nullable(),
    progress: Fraction.nullable(),
    finished: z.boolean(),
    played: z.boolean(),
    absent: z.boolean(),
  })
  .openapi('ItemEpisode');
export type ItemEpisode = z.infer<typeof ItemEpisode>;

/** One track of an album: its number on the album, its artist (`sub`), its length in seconds. */
export const ItemTrack = z
  .object({
    ref: MediaRef,
    number: z.number().int().positive().nullable(),
    title: z.string(),
    sub: z.string().nullable(),
    duration: z.number().nonnegative().nullable(),
  })
  .openapi('ItemTrack');
export type ItemTrack = z.infer<typeof ItemTrack>;

/**
 * A track as a player keeps it in its own library: an album's track with its disc, and each artist
 * by name.
 */
export const LibraryTrack = z
  .object({
    ref: MediaRef,
    title: z.string(),
    artists: z.array(z.string()),
    number: z.number().int().positive().nullable(),
    disc: z.number().int().positive().nullable(),
    duration: z.number().nonnegative().nullable(),
  })
  .openapi('LibraryTrack');
export type LibraryTrack = z.infer<typeof LibraryTrack>;

/** An album of the person's library with every track it holds, in disc and track order. */
export const LibraryAlbum = z
  .object({
    ref: MediaRef,
    title: z.string(),
    artists: z.array(z.string()),
    year: z.number().int().nullable(),
    art: ArtUrl.nullable(),
    tracks: z.array(LibraryTrack),
  })
  .openapi('LibraryAlbum');
export type LibraryAlbum = z.infer<typeof LibraryAlbum>;

/** The whole of a person's music, for a player that keeps its own copy: every album by title. */
export const LibraryMusic = z.object({ albums: z.array(LibraryAlbum) }).openapi('LibraryMusic');
export type LibraryMusic = z.infer<typeof LibraryMusic>;

/** What an item page shows: a book, a show, one episode of a show, or an album. */
export const ItemKind = z.enum(['book', 'show', 'episode', 'album']).openapi('ItemKind');
export type ItemKind = z.infer<typeof ItemKind>;

/**
 * What only an episode's page has: its show, its notes as the show's feed gives them, when it was
 * published (milliseconds since the epoch), whether you finished it, and whether you have finished it
 * at least once (`played`).
 */
export const ItemEpisodeAbout = z
  .object({
    show: MediaRef,
    description: z.string().nullable(),
    publishedAt: z.number().int().nullable(),
    finished: z.boolean(),
    played: z.boolean(),
  })
  .openapi('ItemEpisodeAbout');
export type ItemEpisodeAbout = z.infer<typeof ItemEpisodeAbout>;

/**
 * An earlier listen of a book or a show, a place the person left it at: `ref` is the book, or the episode
 * it is on, `chapter` the chapter by its place among the book's, and `title` that episode's or chapter's,
 * null in a book of no chapters. `position` is how far into `ref` it is and `duration` how long that is,
 * both in seconds; `heardAt` is when it was last heard (milliseconds since the epoch). An `add` with its
 * `id` as `listen` goes on with it.
 */
export const ItemListen = z
  .object({
    id: z.string(),
    ref: MediaRef,
    chapter: z.number().int().nonnegative().optional(),
    title: z.string().nullable(),
    position: z.number().nonnegative(),
    duration: z.number().nonnegative().nullable(),
    heardAt: z.number().int(),
  })
  .openapi('ItemListen');
export type ItemListen = z.infer<typeof ItemListen>;

/**
 * A book, show, episode or album page: its header (title, author, host, show or artist, art, how
 * far through it you are, its length in seconds, where you stand with it), then a book's
 * chapters, a show's episodes in the order asked (`sort`, which a show's page alone carries:
 * the show's own order unless another was asked or chosen; random has its `seed`), or an
 * album's tracks. The other two lists are empty. A book's and a show's page also has the person's earlier
 * `listens` of it, the one heard last first: none that has nothing left to play, that was heard for less
 * than a minute, or the latest, which Play on the title goes on with. A show's page alone says whether you follow it
 * (`following`); everything counts as followed while you see everyone's library. An episode's page
 * lists none and carries `episode`; no other page does. `request` is what asks for an album's lossless copy, on an album
 * whose every track is a song kept from YouTube Music by its MusicBrainz release group, while albums
 * can be requested; null on every other page.
 */
export const ItemDetail = z
  .object({
    ref: MediaRef,
    kind: ItemKind,
    title: z.string(),
    sub: z.string().nullable(),
    art: ArtUrl.nullable(),
    progress: Fraction.nullable(),
    duration: z.number().nonnegative().nullable(),
    availability: Availability,
    chapters: z.array(PlaybackChapter),
    episodes: z.array(ItemEpisode),
    tracks: z.array(ItemTrack),
    listens: z.array(ItemListen),
    episode: ItemEpisodeAbout.optional(),
    sort: ShowSort.optional(),
    /** Of a show in random order alone. */
    seed: EpisodeSeed.optional(),
    following: z.boolean().optional(),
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

export const ArtistPictures = z
  .object({ artists: z.array(ArtistPicture) })
  .openapi('ArtistPictures');
export type ArtistPictures = z.infer<typeof ArtistPictures>;
