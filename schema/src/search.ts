/**
 * Search over the household's library: results ranked by relevance, and suggestions as you type.
 * Every part is an object or a string enum, so both generated clients can carry it. Names and
 * titles are the upstreams' own text; kinds are enums, lengths seconds, dates milliseconds.
 */
import { Availability, CardFields, RequestStatus } from './card.js';
import { ArtUrl, CardKind, MediaRef } from './play.js';
import { Asin, RequestRef, YoutubeAlbumId } from './requests.js';
import { z } from './zod.js';

/** What a result is. A `track` is a song. */
export const SearchKind = z
  .enum(['track', 'album', 'artist', 'book', 'author', 'series', 'podcast', 'episode'])
  .openapi('SearchKind');
export type SearchKind = z.infer<typeof SearchKind>;

/** What a suggestion is: a kind of result, or `recent`, a search the person made before. */
export const SuggestionKind = z.enum([...SearchKind.options, 'recent']).openapi('SuggestionKind');
export type SuggestionKind = z.infer<typeof SuggestionKind>;

/** Something of the library that a search found. */
export const SearchResult = z
  .object({
    ref: MediaRef,
    kind: SearchKind,
    ...CardFields,
    /** In seconds; null when it is not known, and on what has no length. */
    duration: z.number().nonnegative().nullable(),
    /** When it came out; null when it is not known. */
    year: z.number().int().nullable(),
    /**
     * When an episode was published, in milliseconds since the epoch; null on anything else, and when it is not
     * known.
     */
    publishedAt: z.number().int().nullable(),
    /** `owned` means it plays. */
    availability: Availability,
    /**
     * Whether it is yours, and not just the household's: a track or an episode by its album or podcast, a person
     * or a series by what of yours names them.
     */
    inYourLibrary: z.boolean(),
  })
  .openapi('SearchResult');
export type SearchResult = z.infer<typeof SearchResult>;

/** Something to search for, or to open. */
export const Suggestion = z
  .object({
    kind: SuggestionKind,
    /** What it says, to show and to search for. */
    text: z.string(),
    /** What it names, to open; null on a `recent` search. An artist, an author or a series has no page. */
    ref: MediaRef.nullable(),
  })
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

// What a row says of a thing to ask for. `ref` is what to ask by, so what the thing became is `item`.
const OutsideFields = {
  /** What `POST /api/requests` takes to ask for it. */
  ref: RequestRef,
  /** What it is, as `ref.medium` says in a request's words. */
  kind: CardKind,
  ...CardFields,
  /** Where you stand with it: `owned` once it is in the library, as `item`. */
  availability: Availability,
};

const RequestedFields = {
  /** Where a request for it stands, as `availability` says too; null while there is none. */
  status: RequestStatus.nullable(),
  /**
   * How much of it is downloaded, from 0 to 1, and not how far through it you are; null unless `status` is
   * `downloading`. `availability` has it too.
   */
  progress: z.number().nullable(),
  /** What the person's request became, once `status` is `inLibrary`; else null. */
  item: MediaRef.nullable(),
};

/**
 * A book the library lacks. One the household holds is not listed, unless the person's own request brought it.
 */
export const SearchBook = z
  .object({
    ...OutsideFields,
    /** The first of the `creators`; null when nobody is named. */
    author: z.string().nullable(),
    /** Null when nobody is named. */
    narrator: z.string().nullable(),
    /** When it came out; null when it is not known. */
    year: z.number().int().nullable(),
    ...RequestedFields,
  })
  .openapi('SearchBook');
export type SearchBook = z.infer<typeof SearchBook>;

/** What MusicBrainz says it is. */
export const AlbumType = z
  .enum(['album', 'ep', 'single', 'broadcast', 'other'])
  .openapi('AlbumType');
export type AlbumType = z.infer<typeof AlbumType>;

/**
 * An album the library lacks. One the household holds is not listed, unless every track of it is a song kept
 * from YouTube Music, or the person's own request brought it.
 */
export const SearchAlbum = z
  .object({
    ...OutsideFields,
    /** The `creators` in one line, as the album credits them; null when nobody is named. */
    artist: z.string().nullable(),
    /** When it came out; null when it is not known. */
    year: z.number().int().nullable(),
    /** Null when it is not known. */
    type: AlbumType.nullable(),
    ...RequestedFields,
    /** How many songs of it the person has kept. */
    kept: z.number().int().nonnegative(),
  })
  .openapi('SearchAlbum');
export type SearchAlbum = z.infer<typeof SearchAlbum>;

/** A song outside the library that plays straight away. */
export const SearchSong = z
  .object({
    ref: MediaRef,
    /** Always `track`. */
    kind: CardKind,
    ...CardFields,
    /** The same as `creators`. */
    artists: z.array(z.string()),
    /** Its album's title, also where that has no page to be its `parent`; null when it has none. */
    album: z.string().nullable(),
    /** In seconds. */
    duration: z.number().nonnegative(),
  })
  .openapi('SearchSong');
export type SearchSong = z.infer<typeof SearchSong>;

/** A public Spotify playlist, by the link that was searched for. */
export const SearchPlaylist = z
  .object({
    /** The link, as `POST /api/lists/import` takes it. */
    from: z.string(),
    /** As Spotify has it. */
    name: z.string(),
    /** How many entries Spotify says it holds. */
    count: z.number().int().nonnegative(),
    art: ArtUrl.nullable(),
  })
  .openapi('SearchPlaylist');
export type SearchPlaylist = z.infer<typeof SearchPlaylist>;

/** A podcast or a YouTube channel, whether the household holds it or not. */
export const SearchPodcast = z
  .object({
    ...OutsideFields,
    /** The one of the `creators`: who makes it, or a channel's `@name`; null when nobody is named. */
    host: z.string().nullable(),
    /** How many it has, by the catalogue; null when it is not known. */
    episodes: z.number().int().nonnegative().nullable(),
    /**
     * `inLibrary` for one the household holds, which is followed with `PUT /api/subscriptions/{ref}`, with
     * `item` as the ref. Else where a request for it stands; null while there is none.
     */
    status: RequestStatus.nullable(),
    /** The household's podcast; null while it has none. */
    item: MediaRef.nullable(),
    /** Whether the person follows it. */
    following: z.boolean(),
    /** How many follow a channel at YouTube, where YouTube says so. */
    subscribers: z.number().int().nonnegative().optional(),
  })
  .openapi('SearchPodcast');
export type SearchPodcast = z.infer<typeof SearchPodcast>;

/** Which podcast: exactly one of `feedUrl` and `youtubeChannelId`. */
export const SearchPodcastPageQuery = z.object({
  /** A podcast, by its feed's address. */
  feedUrl: z.string().trim().min(1).max(2048).optional(),
  /** The podcast's id at iTunes, beside `feedUrl`, where the row has one. */
  itunesId: z
    .string()
    .regex(/^\d{1,20}$/)
    .optional(),
  /** A YouTube channel. */
  youtubeChannelId: z
    .string()
    .regex(/^UC[\w-]{22}$/)
    .optional(),
});
export type SearchPodcastPageQuery = z.infer<typeof SearchPodcastPageQuery>;

/** An episode of a podcast the library lacks: to read about, not to play. */
export const SearchEpisode = z
  .object({
    title: z.string(),
    /** In milliseconds since the epoch; null when it is not known. */
    publishedAt: z.number().int().nullable(),
    /** In seconds; null when it is not known. */
    duration: z.number().nonnegative().nullable(),
  })
  .openapi('SearchEpisode');
export type SearchEpisode = z.infer<typeof SearchEpisode>;

/** A podcast, to look at before following it. */
export const SearchPodcastPage = z
  .object({
    /** Its row, as a search lists it. */
    podcast: SearchPodcast,
    /** What it says of itself, as plain text; null when it says nothing. */
    description: z.string().nullable(),
    /** Its newest, the newest first, but the parts of one story by their numbers. */
    episodes: z.array(SearchEpisode),
  })
  .openapi('SearchPodcastPage');
export type SearchPodcastPage = z.infer<typeof SearchPodcastPage>;

/** An artist outside the library. */
export const SearchArtist = z
  .object({ name: z.string(), art: ArtUrl.nullable() })
  .openapi('SearchArtist');
export type SearchArtist = z.infer<typeof SearchArtist>;

/** Which field of the row is there, and so which of the search's lists it is from. */
export const BestKind = z
  .enum(['result', 'book', 'album', 'podcast', 'song', 'artist'])
  .openapi('BestKind');
export type BestKind = z.infer<typeof BestKind>;

/** A row of a search's one ranking. Only the field `kind` names is there. */
export const SearchBest = z
  .object({
    kind: BestKind,
    /** As in `results`. */
    result: SearchResult.optional(),
    /** As in `books`. */
    book: SearchBook.optional(),
    /** As in `albums`. */
    album: SearchAlbum.optional(),
    /** As in `podcasts`. */
    podcast: SearchPodcast.optional(),
    /** As in `songs`. */
    song: SearchSong.optional(),
    /** As in `artists`. */
    artist: SearchArtist.optional(),
  })
  .openapi('SearchBest');
export type SearchBest = z.infer<typeof SearchBest>;

/** Whether songs from outside the library can play now. */
export const StreamingState = z.enum(['ok', 'unavailable']).openapi('StreamingState');
export type StreamingState = z.infer<typeof StreamingState>;

/** A book a search found. */
export const SearchBookParams = z.object({ asin: Asin });
export type SearchBookParams = z.infer<typeof SearchBookParams>;

/** An album a search found. */
export const SearchAlbumParams = z.object({
  /** The album's `youtubeAlbumId`, or else its `mbid`, from its row's `ref`. */
  id: z.union([YoutubeAlbumId, z.string().uuid()]),
});
export type SearchAlbumParams = z.infer<typeof SearchAlbumParams>;

/** An artist a search found. */
export const SearchArtistParams = z.object({
  /** A channel's id, `UC…`. */
  id: z.string().regex(/^UC[\w-]{22}$/),
});
export type SearchArtistParams = z.infer<typeof SearchArtistParams>;

/** What the album is called and who made it, which finds one known by its `mbid` alone. */
export const SearchAlbumQuery = z.object({
  /** The row's `title`. */
  title: z.string().trim().min(1).max(QUERY_MAX).optional(),
  /** The row's `artist`. */
  artist: z.string().trim().min(1).max(QUERY_MAX).optional(),
});
export type SearchAlbumQuery = z.infer<typeof SearchAlbumQuery>;

/** An album from outside the library, opened. */
export const SearchAlbumPage = z
  .object({
    /** Its row, to ask for it; null when the household holds it. */
    album: SearchAlbum.nullable(),
    /** In the album's order. One the household holds is its own track. */
    songs: z.array(SearchSong),
  })
  .openapi('SearchAlbumPage');
export type SearchAlbumPage = z.infer<typeof SearchAlbumPage>;

/** Whose albums. */
export const ArtistAlbumsQuery = z.object({
  /** The artist's name. */
  name: z.string().trim().min(1).max(QUERY_MAX),
});
export type ArtistAlbumsQuery = z.infer<typeof ArtistAlbumsQuery>;

/** What an artist made that the library lacks. */
export const ArtistAlbums = z
  .object({
    /** Albums, then EPs and singles, the newest first in each. */
    albums: z.array(SearchAlbum),
  })
  .openapi('ArtistAlbums');
export type ArtistAlbums = z.infer<typeof ArtistAlbums>;

/** A podcast iTunes found. */
export const SearchPodcastParams = z.object({
  /** Its id at iTunes. */
  itunesId: z.string().regex(/^\d{1,20}$/),
});
export type SearchPodcastParams = z.infer<typeof SearchPodcastParams>;

/** A podcast PodcastIndex found. */
export const SearchIndexPodcastParams = z.object({
  /** Its id at PodcastIndex. */
  indexId: z.string().regex(/^\d{1,20}$/),
});
export type SearchIndexPodcastParams = z.infer<typeof SearchIndexPodcastParams>;

/** A YouTube channel. */
export const SearchChannelParams = z.object({
  /** A channel's id, `UC…`. */
  channelId: z.string().regex(/^UC[\w-]{22}$/),
});
export type SearchChannelParams = z.infer<typeof SearchChannelParams>;

/** A Spotify playlist's cover. */
export const SearchPlaylistParams = z.object({
  /** The picture's id at Spotify, 40 hex digits. */
  image: z.string().regex(/^[0-9a-f]{40}$/),
});
export type SearchPlaylistParams = z.infer<typeof SearchPlaylistParams>;

/**
 * Where a search looks: `library`, or one of the sources outside it. `best` looks everywhere, and answers one
 * ranking of all; asked beside the others, it asks no source twice.
 */
export const SearchFrom = z
  .enum(['library', 'songs', 'albums', 'artists', 'books', 'podcasts', 'best'])
  .openapi('SearchFrom');
export type SearchFrom = z.infer<typeof SearchFrom>;

/**
 * `off`: this server has no such source, and asking again finds nothing more. `failed`: it did not answer, or
 * not in time, and may later.
 */
export const SearchMissingWhy = z.enum(['off', 'failed']).openapi('SearchMissingWhy');
export type SearchMissingWhy = z.infer<typeof SearchMissingWhy>;

/** Somewhere the search looked that did not say all it has. */
export const SearchMissing = z
  .object({ from: SearchFrom, why: SearchMissingWhy })
  .openapi('SearchMissing');
export type SearchMissing = z.infer<typeof SearchMissing>;

/**
 * What a search found. A Spotify playlist's link searches nothing else, and is answered alone in `playlists`;
 * so is a feed's address, in `podcasts`.
 */
export const SearchResults = z
  .object({
    /** What was searched for, without the spaces around it. */
    query: z.string(),
    /** Of the library. */
    results: z.array(SearchResult),
    /** Books the library lacks. */
    books: z.array(SearchBook),
    /** Albums the library lacks. */
    albums: z.array(SearchAlbum),
    /** Podcasts and YouTube channels. */
    podcasts: z.array(SearchPodcast),
    /** Songs outside the library that play straight away. */
    songs: z.array(SearchSong),
    /** Artists outside the library; empty unless `from` names `artists`. */
    artists: z.array(SearchArtist),
    /** The playlist whose link was searched for, while it can be imported. */
    playlists: z.array(SearchPlaylist),
    /** The rows of every kind as one ranking; there only when `from` names `best`. */
    best: z.array(SearchBest).optional(),
    /**
     * Where rows may be missing from, and why; empty when every source answered, so that an empty list means
     * that nothing was found. Of `best`, it names the sources it goes by.
     */
    missing: z.array(SearchMissing),
    streaming: StreamingState,
    /**
     * True when YouTube turned the server away lately, so that no channel is found or followed for now; else
     * left out.
     */
    youtubeResting: z.boolean().optional(),
    /** Whether the person has any request under way, but for podcasts. */
    hasRequests: z.boolean(),
  })
  .openapi('SearchResults');
export type SearchResults = z.infer<typeof SearchResults>;

/** What to offer while the person types. */
export const SuggestionList = z
  .object({
    /** The best first. */
    suggestions: z.array(Suggestion),
    /** Whether the person has any request under way, but for podcasts. */
    hasRequests: z.boolean(),
  })
  .openapi('SuggestionList');
export type SuggestionList = z.infer<typeof SuggestionList>;

/** What is typed so far. */
export const SuggestQuery = z.object({
  /** At most 200 characters. Empty, it asks for recent searches alone. */
  q: queryText(),
});
export type SuggestQuery = z.infer<typeof SuggestQuery>;

/** What to search for, and where. */
export const SearchQuery = z.object({
  /** 1 to 200 characters. A Spotify playlist's link and a feed's address are searches too. */
  q: queryText()
    .refine((q) => q !== '')
    .openapi({ minLength: 1, maxLength: QUERY_MAX }),
  /** The kinds to keep, repeated for each: `kinds=album&kinds=track`. All, when left out. */
  kinds: z
    .preprocess((v) => (typeof v === 'string' ? [v] : v), z.array(SearchKind).min(1))
    .optional(),
  /**
   * Where to look, repeated for each: `from=library&from=songs`. Everywhere but `artists` and `best`, when
   * left out. Only a search of the `library` is kept as recent.
   */
  from: z
    .preprocess((v) => (typeof v === 'string' ? [v] : v), z.array(SearchFrom).min(1))
    .optional(),
  /**
   * `no` for a search the person did not type, as when a player looks for a song: it is not kept as recent.
   */
  remember: z.enum(['yes', 'no']).optional(),
});
export type SearchQuery = z.infer<typeof SearchQuery>;
