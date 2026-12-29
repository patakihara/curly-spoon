/**
 * Lists that aren't queues: listening lists of books and shows you tick through, mixes of books and
 * shows that alternate between them, podcast playlists of episodes you pick, music lists of songs in your
 * order, and digests, mixes made by a rule over shows. The Digest covers every subscription; a custom
 * digest covers the shows you name. A digest holds its shows' unplayed episodes of the last 14 days, one
 * of each show in turn, a show's oldest or newest first; a playlist leaves out the episodes you
 * played; In Progress is the mix Auralis keeps of what you are in the middle of; a listening list crosses off what you finished but keeps it.
 */
import { EpisodeOrder, Fraction, LibraryEntry } from './library.js';
import { ArtUrl, MediaRef } from './play.js';
import { Revision } from './sessions.js';
import { z } from './zod.js';

/**
 * `listening`: books and shows to tick through, a finished one crossed off and kept. `playlist`: podcast
 * episodes, those played left out. `music`: songs. `mix`: books and shows that take turns, a chapter or an
 * episode each. `digest`: made by a rule over some shows: their unplayed episodes of the last 14 days, one of
 * each show in turn.
 */
export const ListKind = z
  .enum(['listening', 'playlist', 'digest', 'music', 'mix'])
  .openapi('ListKind');
export type ListKind = z.infer<typeof ListKind>;

/** The most entries, or shows, a list holds. */
export const LIST_ENTRIES_MAX = 1000;

/** 1 to 200 characters, without the spaces around them. */
const ListName = z.string().trim().min(1).max(200);

/** At most 1,000. One named twice is kept once, where it was first named. */
const Refs = z.array(MediaRef).max(LIST_ENTRIES_MAX);

/** What an entry of a list is. A song is one that streams, or a track of the library. */
export const ListItemKind = z.enum(['book', 'show', 'episode', 'song']).openapi('ListItemKind');
export type ListItemKind = z.infer<typeof ListItemKind>;

/** The most covers a list's card draws: a 2×2 mosaic. */
export const LIST_COVERS_MAX = 4;

const Count = z.number().int().nonnegative();

/** How many of a list's entries are of each kind. Songs are in the list's `count` alone. */
export const ListCounts = z
  .object({
    /** Books. */
    book: Count,
    /** Shows. */
    show: Count,
    /** Episodes. */
    episode: Count,
  })
  .openapi('ListCounts');
export type ListCounts = z.infer<typeof ListCounts>;

/** A list, as a page of lists shows it. */
export const ListSummary = z
  .object({
    id: z.string(),
    kind: ListKind,
    name: z.string(),
    /** True on The Digest, the one every person has, of every show they follow. */
    theDigest: z.boolean(),
    /**
     * True on a list Auralis keeps itself, The Digest and In Progress (a mix of what you are in the middle of):
     * it cannot be renamed, deleted or filled.
     */
    fixed: z.boolean(),
    /** Which of a show's episodes a digest plays first; null on any other list. */
    order: EpisodeOrder.nullable(),
    /** How many entries it shows now. */
    count: Count,
    counts: ListCounts,
    /** Pictures for its card, at most 4, none twice: of its entries, or of a digest's shows. */
    covers: z.array(ArtUrl).max(LIST_COVERS_MAX),
    /** The service a music list was imported from; null for one made here. */
    importedFrom: z.literal('spotify').nullable(),
    /**
     * When its name, order or entries were last changed, in milliseconds since the epoch; left out on a list
     * Auralis works out, which can change by itself.
     */
    updatedAt: Count.optional(),
  })
  .openapi('ListSummary');
export type ListSummary = z.infer<typeof ListSummary>;

/** The person's lists. */
export const ListSummaryList = z
  .object({
    /** The Digest, then In Progress, then the others, the oldest first. */
    lists: z.array(ListSummary),
  })
  .openapi('ListSummaryList');
export type ListSummaryList = z.infer<typeof ListSummaryList>;

/** What a title of a mix plays at its turn. A book with no chapters plays whole, under its own title. */
export const ListItemNext = z
  .object({
    /** The book, or the show's episode. */
    ref: MediaRef,
    /**
     * Which chapter of the book, by its place among them, from 0; left out for an episode, and for a book with
     * none.
     */
    chapter: z.number().int().nonnegative().optional(),
    /** Of that chapter or that episode. */
    title: z.string(),
  })
  .openapi('ListItemNext');
export type ListItemNext = z.infer<typeof ListItemNext>;

/** An entry of a list. */
export const ListItem = z
  .object({
    ref: MediaRef,
    kind: ListItemKind,
    title: z.string(),
    /** Its authors, its host, its artists, or an episode's show, in one line; null when nobody is named. */
    sub: z.string().nullable(),
    art: ArtUrl.nullable(),
    /**
     * When an episode was published, in milliseconds since the epoch; null on anything else, and when its feed
     * does not say.
     */
    publishedAt: z.number().int().nullable(),
    /** In seconds; null on a show, and when it is not known. */
    duration: z.number().nonnegative().nullable(),
    /** How far through a book or an episode you are, from 0 to 1; null when not begun, and on anything else. */
    progress: Fraction.nullable(),
    /**
     * Whether you are done with it: with a book, an episode, or every episode of a show. Never true of a song.
     */
    finished: z.boolean(),
    /**
     * What Play on it plays. There on the titles of a mix that has been opened, but for one with nothing left;
     * left out on any other list.
     */
    next: ListItemNext.optional(),
  })
  .openapi('ListItem');
export type ListItem = z.infer<typeof ListItem>;

/**
 * `reading` the playlist, or waiting its turn to; `matching` its songs to ones that play here; `done`; or
 * `stopped`.
 */
export const ListImportState = z
  .enum(['reading', 'matching', 'done', 'stopped'])
  .openapi('ListImportState');
export type ListImportState = z.infer<typeof ListImportState>;

/**
 * Why an import stopped: the playlist is gone or private (`playlist_not_found`), Spotify kept refusing
 * (`spotify_unavailable`), or YouTube Music streaming went off (`medium_unavailable`). `POST
 * /api/lists/{id}/import` goes on from where it stopped.
 */
export const ListImportStop = z
  .enum(['playlist_not_found', 'spotify_unavailable', 'medium_unavailable'])
  .openapi('ListImportStop');
export type ListImportStop = z.infer<typeof ListImportStop>;

/**
 * Why a playlist's entry is not on the list: nothing found was close enough (`noMatch`), it is an episode or a
 * local file (`notASong`), Spotify says nothing of it (`unavailable`), or the list is full (`listFull`).
 */
export const UnmatchedReason = z
  .enum(['noMatch', 'notASong', 'unavailable', 'listFull'])
  .openapi('UnmatchedReason');
export type UnmatchedReason = z.infer<typeof UnmatchedReason>;

/** An entry of the playlist that is not on the list. */
export const ListUnmatched = z
  .object({
    /** Its place in the playlist, from 0. */
    position: Count,
    reason: UnmatchedReason,
    /** As Spotify names it; null when Spotify does not. */
    title: z.string().nullable(),
    /** Each by name, as Spotify names them. */
    artists: z.array(z.string()),
    /** As Spotify names it; null when Spotify does not. */
    album: z.string().nullable(),
    /** In seconds; null when Spotify does not say. */
    duration: z.number().nonnegative().nullable(),
  })
  .openapi('ListUnmatched');
export type ListUnmatched = z.infer<typeof ListUnmatched>;

/** How far the import of a Spotify playlist into a list is. */
export const ListImport = z
  .object({
    /** Always `spotify`. */
    source: z.literal('spotify'),
    /** Whether it came from Spotify's data export, which has nothing newer to import once done. */
    fromFile: z.boolean(),
    state: ListImportState,
    /** How many of the playlist's entries have been looked at. */
    done: Count,
    /** How many entries the playlist has. */
    total: Count,
    /** The entries that are not on the list, in the playlist's order. */
    unmatched: z.array(ListUnmatched),
    /** How many entries were a song already on the list, which stays in its first place. */
    duplicates: Count,
    /** Why it stopped; null unless `state` is `stopped`. */
    stopped: ListImportStop.nullable(),
    /** When it was last started, in milliseconds since the epoch. */
    importedAt: z.number().int(),
  })
  .openapi('ListImport');
export type ListImport = z.infer<typeof ListImport>;

/** A list opened. */
export const ListDetail = z
  .object({
    ...ListSummary.shape,
    /**
     * A digest's shows: every one followed for The Digest, by title; a custom one's in the order named. Empty
     * on any other list.
     */
    shows: z.array(LibraryEntry),
    /**
     * Its entries in order, a digest's as a play of it takes them. Those the library no longer holds, or that
     * you may no longer open, are left out.
     */
    items: z.array(ListItem),
    /** How far its import is; null on a list that was not imported. */
    import: ListImport.nullable(),
  })
  .openapi('ListDetail');
export type ListDetail = z.infer<typeof ListDetail>;

/** One list. */
export const ListParams = z.object({
  /** A list's `id`, as `GET /api/lists` gives it. */
  id: z.string().min(1).max(64),
});
export type ListParams = z.infer<typeof ListParams>;

/** A new list. */
export const CreateListBody = z
  .object({
    kind: ListKind,
    name: ListName,
    /** A digest's shows, at most 1,000; refused on any other kind. */
    shows: Refs.optional(),
    /** Which of a show's episodes a digest plays first, the oldest unless given; refused on any other kind. */
    order: EpisodeOrder.optional(),
  })
  .openapi('CreateListBody');
export type CreateListBody = z.infer<typeof CreateListBody>;

/** A change to a list: only what is named changes. */
export const UpdateListBody = z
  .object({
    name: ListName.optional(),
    /** A digest's alone. */
    order: EpisodeOrder.optional(),
    /** A custom digest's alone: all its shows from now on, at most 1,000. */
    shows: Refs.optional(),
  })
  .openapi('UpdateListBody');
export type UpdateListBody = z.infer<typeof UpdateListBody>;

/** An entry for the end of a list. */
export const AddListItemBody = z.object({ ref: MediaRef }).openapi('AddListItemBody');
export type AddListItemBody = z.infer<typeof AddListItemBody>;

/** A list's entries, whole. */
export const PutListItemsBody = z
  .object({
    /** All of them, in order, at most 1,000. One named twice is kept once, where it was first named. */
    refs: Refs,
  })
  .openapi('PutListItemsBody');
export type PutListItemsBody = z.infer<typeof PutListItemsBody>;

/** Where to begin a list. */
export const PlayListBody = z
  .object({
    /**
     * The entry to begin with, from its beginning if it is finished: one on the list, a title of a mix, or an
     * episode of a digest. Without it, a music list begins with its first song, a listening list or a playlist
     * with its first unplayed entry, and a mix or a digest with the turn that is next.
     */
    start: MediaRef.optional(),
    /** The session's `rev` as last seen, to be refused with `stale_revision` if it has changed since. */
    rev: Revision.optional(),
  })
  .openapi('PlayListBody');
export type PlayListBody = z.infer<typeof PlayListBody>;

/** A Spotify playlist to import. */
export const ImportListBody = z
  .object({
    /**
     * The link of a public playlist, `https://open.spotify.com/playlist/…`, or its URI, `spotify:playlist:…`.
     */
    from: z.string().trim().min(1).max(2000),
  })
  .openapi('ImportListBody');
export type ImportListBody = z.infer<typeof ImportListBody>;

/** The most playlists one export file may name, and the most entries of each: Spotify's own limit. */
export const SPOTIFY_FILE_PLAYLISTS_MAX = 1_000;
export const SPOTIFY_FILE_ITEMS_MAX = 10_000;

/** A track, as the export names it. */
export const SpotifyFileTrack = z
  .object({
    /** Null or left out when the export does not say. */
    trackName: z.string().nullish(),
    /** The first artist only. Null or left out when the export does not say. */
    artistName: z.string().nullish(),
    /** Null or left out when the export does not say. */
    albumName: z.string().nullish(),
    /** Its Spotify URI. Null or left out when the export does not say. */
    trackUri: z.string().nullish(),
  })
  .openapi('SpotifyFileTrack');
export type SpotifyFileTrack = z.infer<typeof SpotifyFileTrack>;

/** An episode, an audiobook or a local file in the export: no song, and passed over. */
export const SpotifyFileOther = z
  .object({
    /** Its Spotify URI. Null or left out when the export does not say. */
    uri: z.string().nullish(),
  })
  .passthrough()
  .openapi('SpotifyFileOther');
export type SpotifyFileOther = z.infer<typeof SpotifyFileOther>;

/** One entry of an exported playlist: a track, or what stands there in place of one. */
export const SpotifyFileItem = z
  .object({
    /** Null or left out when the entry is no track. */
    track: SpotifyFileTrack.nullish(),
    /** Null or left out when the entry is no episode. */
    episode: SpotifyFileOther.nullish(),
    /** Null or left out when the entry is no audiobook. */
    audiobook: SpotifyFileOther.nullish(),
    /** Null or left out when the entry is no local file. */
    localTrack: SpotifyFileOther.nullish(),
  })
  .openapi('SpotifyFileItem');
export type SpotifyFileItem = z.infer<typeof SpotifyFileItem>;

/** One exported playlist. */
export const SpotifyFilePlaylist = z
  .object({
    name: z.string(),
    /** Its entries in order, at most 10,000. */
    items: z.array(SpotifyFileItem).max(SPOTIFY_FILE_ITEMS_MAX),
  })
  .openapi('SpotifyFilePlaylist');
export type SpotifyFilePlaylist = z.infer<typeof SpotifyFilePlaylist>;

/**
 * What a `Playlist1.json` of Spotify's account data export holds, sent as it is. Fields not named here are not
 * read.
 */
export const ImportSpotifyFileBody = z
  .object({
    /** At most 1,000. */
    playlists: z.array(SpotifyFilePlaylist).max(SPOTIFY_FILE_PLAYLISTS_MAX),
  })
  .openapi('ImportSpotifyFileBody');
export type ImportSpotifyFileBody = z.infer<typeof ImportSpotifyFileBody>;

/**
 * Why a playlist of the file made no list: the same name and entries were imported before
 * (`alreadyImported`), or it holds no track (`noSongs`).
 */
export const SpotifyFileSkip = z.enum(['alreadyImported', 'noSongs']).openapi('SpotifyFileSkip');
export type SpotifyFileSkip = z.infer<typeof SpotifyFileSkip>;

/** A playlist of the file that made no list. */
export const SkippedPlaylist = z
  .object({ name: z.string(), reason: SpotifyFileSkip })
  .openapi('SkippedPlaylist');
export type SkippedPlaylist = z.infer<typeof SkippedPlaylist>;

/** What a file came to. */
export const SpotifyFileImport = z
  .object({
    /** The lists made, in the file's order. */
    lists: z.array(ListSummary),
    /** The playlists that made none, in the file's order. */
    skipped: z.array(SkippedPlaylist),
  })
  .openapi('SpotifyFileImport');
export type SpotifyFileImport = z.infer<typeof SpotifyFileImport>;
