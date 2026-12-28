/**
 * Search over the household's library: results ranked by relevance, and suggestions as you type.
 * Every part is an object or a string enum, so both generated clients can carry it. Names and
 * titles are the upstreams' own text; kinds are enums, lengths seconds, dates milliseconds.
 */
import { Availability } from './library.js';
import { ArtUrl, MediaRef, YoutubeFlag } from './play.js';
import { Asin, RequestRef, RequestStatus, YoutubeAlbumId } from './requests.js';
import { z } from './zod.js';

/** What a result is: a song, an album, an artist, a book, an author, a series, a show, an episode. */
export const SearchKind = z
  .enum(['track', 'album', 'artist', 'book', 'author', 'series', 'show', 'episode'])
  .openapi('SearchKind');
export type SearchKind = z.infer<typeof SearchKind>;

/** What a suggestion is: one of the result kinds, or a search you made before. */
export const SuggestionKind = z.enum([...SearchKind.options, 'recent']).openapi('SuggestionKind');
export type SuggestionKind = z.infer<typeof SuggestionKind>;

/** The album a track is on, or the show an episode is from. */
export const SearchParent = z.object({ ref: MediaRef, title: z.string() }).openapi('SearchParent');
export type SearchParent = z.infer<typeof SearchParent>;

/**
 * One result: its kind and title, the people it is by (`creators`, each name as the upstream
 * gives it), its album or show, its art (its own, or its album's or show's; none for a person or
 * a series), its length in seconds, its year, when it was published (milliseconds since the
 * epoch), where you stand with it (`owned` means it plays), and whether it is in your own library:
 * a track or an episode by its album or show, a person or a series by what of yours names them.
 */
export const SearchResult = z
  .object({
    ref: MediaRef,
    kind: SearchKind,
    title: z.string(),
    creators: z.array(z.string()),
    parent: SearchParent.nullable(),
    art: ArtUrl.nullable(),
    duration: z.number().nonnegative().nullable(),
    year: z.number().int().nullable(),
    publishedAt: z.number().int().nullable(),
    availability: Availability,
    inYourLibrary: z.boolean(),
    youtube: YoutubeFlag,
  })
  .openapi('SearchResult');
export type SearchResult = z.infer<typeof SearchResult>;

/**
 * One suggestion: what it is, its text, and the item, person or series it names. A search made
 * before names none.
 */
export const Suggestion = z
  .object({ kind: SuggestionKind, text: z.string(), ref: MediaRef.nullable() })
  .openapi('Suggestion');
export type Suggestion = z.infer<typeof Suggestion>;

/** The longest query either route takes, in characters: code points, as `maxLength` counts. */
export const QUERY_MAX = 200;

/**
 * What is typed, trimmed, then up to `QUERY_MAX` characters; an emoji or other letter outside the
 * Basic Multilingual Plane counts as one, though JavaScript's `length` counts it as two.
 */
const queryText = () =>
  z
    .string()
    .trim()
    .refine((q) => [...q].length <= QUERY_MAX)
    .openapi({ maxLength: QUERY_MAX });

/**
 * A book the library lacks, as raw values the apps word themselves: `ref` is what a request for it
 * takes, and `status` where a request for it stands, null while there is none. `progress` runs from
 * 0 to 1 while downloading. A book the household holds is not listed, unless the person's own request
 * brought it, which then says `inLibrary`.
 */
export const SearchBook = z
  .object({
    ref: RequestRef,
    title: z.string(),
    author: z.string().nullable(),
    narrator: z.string().nullable(),
    year: z.number().int().nullable(),
    art: ArtUrl.nullable(),
    status: RequestStatus.nullable(),
    progress: z.number().nullable(),
    /** The library item the person's request became, once it is `inLibrary`. */
    item: MediaRef.nullable(),
  })
  .openapi('SearchBook');
export type SearchBook = z.infer<typeof SearchBook>;

/** What MusicBrainz calls a release group: an album, an EP, a single, a broadcast or another kind. */
export const AlbumType = z
  .enum(['album', 'ep', 'single', 'broadcast', 'other'])
  .openapi('AlbumType');
export type AlbumType = z.infer<typeof AlbumType>;

/**
 * An album the library lacks, from YouTube Music or MusicBrainz, as raw values the apps word themselves: `ref` is what
 * a request for it takes, `type` its kind, and `status` where a request for it stands, null while
 * there is none. `progress` runs from 0 to 1 while downloading. An album the household holds is not
 * listed, unless every track of it is a song kept from YouTube Music, or the person's own request
 * brought it, which then says `inLibrary`. `kept` counts the person's kept songs from it.
 */
export const SearchAlbum = z
  .object({
    ref: RequestRef,
    title: z.string(),
    artist: z.string().nullable(),
    year: z.number().int().nullable(),
    type: AlbumType.nullable(),
    art: ArtUrl.nullable(),
    status: RequestStatus.nullable(),
    progress: z.number().nullable(),
    /** The library item the person's request became, once it is `inLibrary`. */
    item: MediaRef.nullable(),
    kept: z.number().int().nonnegative(),
  })
  .openapi('SearchAlbum');
export type SearchAlbum = z.infer<typeof SearchAlbum>;

/**
 * A song outside the library that plays straight away: its title, its artists, each name as the
 * upstream gives it, its album where it has one, its length in seconds, and its art.
 */
export const SearchSong = z
  .object({
    ref: MediaRef,
    title: z.string(),
    artists: z.array(z.string()),
    album: z.string().nullable(),
    duration: z.number().nonnegative(),
    art: ArtUrl.nullable(),
    availability: Availability,
  })
  .openapi('SearchSong');
export type SearchSong = z.infer<typeof SearchSong>;

/**
 * A public Spotify playlist a pasted link names, which importing makes one of your music lists: its
 * name, how many entries Spotify says it holds, its cover, and `from`, the link `POST
 * /lists/import` takes.
 */
export const SearchPlaylist = z
  .object({
    from: z.string(),
    name: z.string(),
    count: z.number().int().nonnegative(),
    art: ArtUrl.nullable(),
  })
  .openapi('SearchPlaylist');
export type SearchPlaylist = z.infer<typeof SearchPlaylist>;

/**
 * A podcast found by iTunes' search, or by a pasted feed address, as raw values the apps word
 * themselves: `ref` is what a request for it takes, `host` who makes it, `episodes` how many iTunes
 * counts (or the pasted feed holds). A show the household holds, by its feed or iTunes id, carries
 * that show in `item`, `status` `inLibrary`, and whether the person follows it; following it is
 * `PUT /subscriptions/{item}`, not a request. A show the household lacks has `status` where a request
 * for it stands, null while there is none, and is not followed. A YouTube channel is such a show too, marked
 * `youtube`, with its `@name` as its host and, where YouTube says it, how many subscribe to it there.
 */
export const SearchShow = z
  .object({
    ref: RequestRef,
    title: z.string(),
    host: z.string().nullable(),
    episodes: z.number().int().nonnegative().nullable(),
    art: ArtUrl.nullable(),
    status: RequestStatus.nullable(),
    /** The household's show this row names, held already or brought by a request. */
    item: MediaRef.nullable(),
    following: z.boolean(),
    youtube: YoutubeFlag,
    subscribers: z.number().int().nonnegative().optional(),
  })
  .openapi('SearchShow');
export type SearchShow = z.infer<typeof SearchShow>;

/** A show from outside the library, by its feed's address (its iTunes id beside it) or its YouTube channel. */
export const SearchShowPageQuery = z.object({
  feedUrl: z.string().trim().min(1).max(2048).optional(),
  itunesId: z
    .string()
    .regex(/^\d{1,20}$/)
    .optional(),
  youtubeChannelId: z
    .string()
    .regex(/^UC[\w-]{22}$/)
    .optional(),
});
export type SearchShowPageQuery = z.infer<typeof SearchShowPageQuery>;

/** An episode of a show the library lacks: to read about, not to play. */
export const SearchEpisode = z
  .object({
    title: z.string(),
    publishedAt: z.number().int().nullable(),
    /** Seconds. */
    duration: z.number().nonnegative().nullable(),
  })
  .openapi('SearchEpisode');
export type SearchEpisode = z.infer<typeof SearchEpisode>;

/**
 * A show from outside the library, to look at before following it: its row, what it says of itself
 * as plain text, and its newest episodes, newest first.
 */
export const SearchShowPage = z
  .object({
    show: SearchShow,
    description: z.string().nullable(),
    episodes: z.array(SearchEpisode),
  })
  .openapi('SearchShowPage');
export type SearchShowPage = z.infer<typeof SearchShowPage>;

/** An artist outside the library: the name, and a picture where there is one. */
export const SearchArtist = z
  .object({ name: z.string(), art: ArtUrl.nullable() })
  .openapi('SearchArtist');
export type SearchArtist = z.infer<typeof SearchArtist>;

/** Which of a search's lists a ranked row is from. */
export const BestKind = z
  .enum(['result', 'book', 'album', 'podcast', 'song', 'artist'])
  .openapi('BestKind');
export type BestKind = z.infer<typeof BestKind>;

/** One row of a search's one ranking: its kind, and the row under the field of that name alone. */
export const SearchBest = z
  .object({
    kind: BestKind,
    result: SearchResult.optional(),
    book: SearchBook.optional(),
    album: SearchAlbum.optional(),
    podcast: SearchShow.optional(),
    song: SearchSong.optional(),
    artist: SearchArtist.optional(),
  })
  .openapi('SearchBest');
export type SearchBest = z.infer<typeof SearchBest>;

/** Whether songs from outside the library can play right now. */
export const StreamingState = z.enum(['ok', 'unavailable']).openapi('StreamingState');
export type StreamingState = z.infer<typeof StreamingState>;

/** A book row's cover, by its catalogue id. */
export const SearchBookParams = z.object({ asin: Asin });
export type SearchBookParams = z.infer<typeof SearchBookParams>;

/** An album a search found, by its page on YouTube Music or its MusicBrainz release group id. */
export const SearchAlbumParams = z.object({ id: z.union([YoutubeAlbumId, z.string().uuid()]) });
export type SearchAlbumParams = z.infer<typeof SearchAlbumParams>;

/** An artist row's picture, by its channel id. */
export const SearchArtistParams = z.object({ id: z.string().regex(/^UC[\w-]{22}$/) });
export type SearchArtistParams = z.infer<typeof SearchArtistParams>;

/** What the album is called and who made it, which finds one known by its MusicBrainz id alone. */
export const SearchAlbumQuery = z.object({
  title: z.string().trim().min(1).max(QUERY_MAX).optional(),
  artist: z.string().trim().min(1).max(QUERY_MAX).optional(),
});
export type SearchAlbumQuery = z.infer<typeof SearchAlbumQuery>;

/**
 * An album from outside the library: its row, null when the household holds it, and its songs in
 * their order, each playing straight away. A song the household holds is its own track.
 */
export const SearchAlbumPage = z
  .object({
    album: SearchAlbum.nullable(),
    songs: z.array(SearchSong),
  })
  .openapi('SearchAlbumPage');
export type SearchAlbumPage = z.infer<typeof SearchAlbumPage>;

/** The artist whose albums are asked for, by name. */
export const ArtistAlbumsQuery = z.object({ name: z.string().trim().min(1).max(QUERY_MAX) });
export type ArtistAlbumsQuery = z.infer<typeof ArtistAlbumsQuery>;

/** Every album, EP and single of an artist that the library lacks, newest first in each kind. */
export const ArtistAlbums = z.object({ albums: z.array(SearchAlbum) }).openapi('ArtistAlbums');
export type ArtistAlbums = z.infer<typeof ArtistAlbums>;

/** A show row's cover, by its iTunes collection id. */
export const SearchShowParams = z.object({ itunesId: z.string().regex(/^\d{1,20}$/) });
export type SearchShowParams = z.infer<typeof SearchShowParams>;

/** The cover of a show PodcastIndex found, by its id there. */
export const SearchIndexShowParams = z.object({ indexId: z.string().regex(/^\d{1,20}$/) });
export type SearchIndexShowParams = z.infer<typeof SearchIndexShowParams>;

/** A YouTube channel row's picture, by its channel id. */
export const SearchChannelParams = z.object({
  channelId: z.string().regex(/^UC[\w-]{22}$/),
});
export type SearchChannelParams = z.infer<typeof SearchChannelParams>;

/** A playlist row's cover, by its Spotify image id (40 hex digits). */
export const SearchPlaylistParams = z.object({ image: z.string().regex(/^[0-9a-f]{40}$/) });
export type SearchPlaylistParams = z.infer<typeof SearchPlaylistParams>;

/**
 * A search's results, best first, for the query as it was searched, the books and albums the
 * library lacks that the catalogues find for it, the podcasts iTunes finds, the songs that play
 * straight away, and whether they can now. A query that is a Spotify playlist link searches nothing
 * else: it answers that playlist alone in `playlists`, while it can be imported, and none when
 * Spotify does not answer. A query that is a feed address, while shows can be requested, searches
 * nothing else either: it answers that show alone in `podcasts` once its feed is read from the
 * public internet, and none otherwise.
 */
export const SearchResults = z
  .object({
    query: z.string(),
    results: z.array(SearchResult),
    books: z.array(SearchBook),
    albums: z.array(SearchAlbum),
    podcasts: z.array(SearchShow),
    songs: z.array(SearchSong),
    /** The artists outside the library; none unless `from` asks for them. */
    artists: z.array(SearchArtist),
    playlists: z.array(SearchPlaylist),
    /** The rows of every kind as one ranking, best first; only when `from` asks for it. */
    best: z.array(SearchBest).optional(),
    streaming: StreamingState,
    /** Whether YouTube turned the server away lately, so no channel is found or followed for now. */
    youtubeResting: z.boolean().optional(),
    /** Whether the person has any request, which Search offers whatever it shows. */
    hasRequests: z.boolean(),
  })
  .openapi('SearchResults');
export type SearchResults = z.infer<typeof SearchResults>;

/** Suggestions for what is typed so far, best first. */
export const SuggestionList = z
  .object({
    suggestions: z.array(Suggestion),
    /** Whether the person has any request, which Search offers whatever it shows. */
    hasRequests: z.boolean(),
  })
  .openapi('SuggestionList');
export type SuggestionList = z.infer<typeof SuggestionList>;

/** What is typed so far, trimmed: nothing yet, for recent searches alone. */
export const SuggestQuery = z.object({ q: queryText() });
export type SuggestQuery = z.infer<typeof SuggestQuery>;

/**
 * Where a search looks: the library, or one of the sources outside it. A client that shows each as
 * it comes asks for each in a call of its own, so none waits for another. `best` looks everywhere, and
 * answers the rows of every kind as one ranking; asked beside the others, it asks no source twice.
 */
export const SearchFrom = z
  .enum(['library', 'songs', 'albums', 'artists', 'books', 'podcasts', 'best'])
  .openapi('SearchFrom');
export type SearchFrom = z.infer<typeof SearchFrom>;

/**
 * What to search for, trimmed, and the kinds to keep (`kinds=album&kinds=track`), all when
 * absent. A single `kinds` arrives as one value, not a list, so it is read as a list of one.
 */
export const SearchQuery = z.object({
  q: queryText()
    .refine((q) => q !== '')
    .openapi({ minLength: 1, maxLength: QUERY_MAX }),
  kinds: z
    .preprocess((v) => (typeof v === 'string' ? [v] : v), z.array(SearchKind).min(1))
    .optional(),
  /** Where to look, one or more; everywhere but `artists` and `best` when absent. A recent search is kept by `library`. */
  from: z
    .preprocess((v) => (typeof v === 'string' ? [v] : v), z.array(SearchFrom).min(1))
    .optional(),
  /** `no` for a search the person did not type, as a player finding a song: no recent search is kept. */
  remember: z.enum(['yes', 'no']).optional(),
});
export type SearchQuery = z.infer<typeof SearchQuery>;
