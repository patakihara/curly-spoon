/**
 * Lists that aren't queues: listening lists of books and shows you tick through, mixes of books and
 * shows that alternate between them, podcast playlists of episodes you pick, music lists of songs in your
 * order, and digests, mixes made by a rule over shows. The Digest covers every subscription; a custom
 * digest covers the shows you name. A digest holds its shows' unplayed episodes of the last 14 days, one
 * of each show in turn, a show's oldest or newest first; a playlist leaves out the episodes you
 * played; In Progress is the mix Auralis keeps of what you are in the middle of; a listening list crosses off what you finished but keeps it.
 */
import { EpisodeOrder, LibraryEntry } from './library.js';
import { ArtUrl, MediaRef } from './play.js';
import { Revision } from './sessions.js';
import { z } from './zod.js';

/** A share of a whole, from 0 to 1: how far through an item. */
const Fraction = z.number().min(0).max(1);

/** A listening list, a podcast playlist, a digest, a music list, or a mix. */
export const ListKind = z
  .enum(['listening', 'playlist', 'digest', 'music', 'mix'])
  .openapi('ListKind');
export type ListKind = z.infer<typeof ListKind>;

/** The most entries, or shows, a list holds. */
export const LIST_ENTRIES_MAX = 1000;

/** A list's name: 1 to 200 characters, trimmed. */
const ListName = z.string().trim().min(1).max(200);

/** Entries or shows, at most `LIST_ENTRIES_MAX`; one named twice is kept once, where first named. */
const Refs = z.array(MediaRef).max(LIST_ENTRIES_MAX);

/**
 * What a list's entry is: a book or show on a listening list or a mix, an episode, or a song on a music
 * list: a streamed song search or an import named, or a Jellyfin track.
 */
export const ListItemKind = z.enum(['book', 'show', 'episode', 'song']).openapi('ListItemKind');
export type ListItemKind = z.infer<typeof ListItemKind>;

/** The most covers a list's card draws: a 2×2 mosaic. */
export const LIST_COVERS_MAX = 4;

const Count = z.number().int().nonnegative();

/** How many of a list's entries it shows now are books, shows and episodes; songs `count` alone. */
export const ListCounts = z
  .object({ book: Count, show: Count, episode: Count })
  .openapi('ListCounts');
export type ListCounts = z.infer<typeof ListCounts>;

/**
 * One list as your lists show it: its kind, its name, whether it is The Digest, whether Auralis keeps it
 * (`fixed`: The Digest, and In Progress), so that you cannot rename, delete or fill it, a digest's order
 * (null on any other list), how many entries it shows now and how many of each kind, and the
 * covers its card draws: its entries' art, a digest's its shows', each once, at most
 * `LIST_COVERS_MAX`; and, for a music list imported, the service it came from.
 */
export const ListSummary = z
  .object({
    id: z.string(),
    kind: ListKind,
    name: z.string(),
    theDigest: z.boolean(),
    fixed: z.boolean(),
    order: EpisodeOrder.nullable(),
    count: Count,
    counts: ListCounts,
    covers: z.array(ArtUrl).max(LIST_COVERS_MAX),
    /** The service a music list was imported from; null for one made here. */
    importedFrom: z.literal('spotify').nullable(),
    /** When its name, order or entries were last changed; left out on one Auralis works out, which can change by itself. */
    updatedAt: Count.optional(),
  })
  .openapi('ListSummary');
export type ListSummary = z.infer<typeof ListSummary>;

/** Your lists: The Digest first, then In Progress, then the others, oldest first. */
export const ListSummaryList = z.object({ lists: z.array(ListSummary) }).openapi('ListSummaryList');
export type ListSummaryList = z.infer<typeof ListSummaryList>;

/**
 * What a title of a mix plays at its turn: an episode of a show, or a book's chapter by its number from
 * 0, with the title of that. A book with no chapters plays whole, under its own title.
 */
export const ListItemNext = z
  .object({
    ref: MediaRef,
    chapter: z.number().int().nonnegative().optional(),
    title: z.string(),
  })
  .openapi('ListItemNext');
export type ListItemNext = z.infer<typeof ListItemNext>;

/**
 * One entry of a list: its title, its author or host, an episode's show, or a song's artists
 * (`sub`), its art (an episode's is its show's), when an episode was published (milliseconds since
 * the epoch; null on anything else), its length in seconds (null on a show), how far through it
 * you are, and whether you finished it: a book, an episode, or a show whose every episode you
 * finished. A song is never in progress or finished. A mix opened says what each of its titles plays
 * next (`next`), as Play on that title plays it; absent on one with nothing left, and on any other list.
 */
export const ListItem = z
  .object({
    ref: MediaRef,
    kind: ListItemKind,
    title: z.string(),
    sub: z.string().nullable(),
    art: ArtUrl.nullable(),
    publishedAt: z.number().int().nullable(),
    duration: z.number().nonnegative().nullable(),
    progress: Fraction.nullable(),
    finished: z.boolean(),
    next: ListItemNext.optional(),
  })
  .openapi('ListItem');
export type ListItem = z.infer<typeof ListItem>;

/** Where an import is: queued or reading the order, matching songs, done, or stopped. */
export const ListImportState = z
  .enum(['reading', 'matching', 'done', 'stopped'])
  .openapi('ListImportState');
export type ListImportState = z.infer<typeof ListImportState>;

/**
 * Why an import stopped: the playlist is gone or private (`playlist_not_found`), Spotify kept
 * refusing (`spotify_unavailable`), or YouTube Music streaming went off (`medium_unavailable`).
 * Running it again goes on from where it stopped.
 */
export const ListImportStop = z
  .enum(['playlist_not_found', 'spotify_unavailable', 'medium_unavailable'])
  .openapi('ListImportStop');
export type ListImportStop = z.infer<typeof ListImportStop>;

/**
 * Why a playlist's entry is not on the list: searched and nothing passed (`noMatch`), an episode
 * or a local file (`notASong`), Spotify has no metadata for it (`unavailable`), or past the most a
 * list holds (`listFull`).
 */
export const UnmatchedReason = z
  .enum(['noMatch', 'notASong', 'unavailable', 'listFull'])
  .openapi('UnmatchedReason');
export type UnmatchedReason = z.infer<typeof UnmatchedReason>;

/** One entry of the playlist left off the list: its place (from 0), why, and what Spotify names. */
export const ListUnmatched = z
  .object({
    position: Count,
    reason: UnmatchedReason,
    title: z.string().nullable(),
    artists: z.array(z.string()),
    album: z.string().nullable(),
    /** Seconds, where Spotify said. */
    duration: z.number().nonnegative().nullable(),
  })
  .openapi('ListUnmatched');
export type ListUnmatched = z.infer<typeof ListUnmatched>;

/**
 * Where a list imported from a Spotify playlist stands: `done` of the playlist's `total` entries
 * read, the entries left off in Spotify's order, how many named a song already on the list
 * (`duplicates`, kept in its first place), why it stopped, and when it was last started
 * (milliseconds since the epoch).
 */
export const ListImport = z
  .object({
    source: z.literal('spotify'),
    /** Whether it came from Spotify's data export, which has nothing newer to import once done. */
    fromFile: z.boolean(),
    state: ListImportState,
    done: Count,
    total: Count,
    unmatched: z.array(ListUnmatched),
    duplicates: Count,
    stopped: ListImportStop.nullable(),
    importedAt: z.number().int(),
  })
  .openapi('ListImport');
export type ListImport = z.infer<typeof ListImport>;

/**
 * One list opened: its summary, then a digest's shows (every subscribed show for The Digest, by
 * title; a custom digest's in the order named; none on any other list), and its entries in
 * order, a digest's as a play of it from here takes them. Entries the index no longer holds, or in a library you may no longer open, are left
 * out. A list imported from Spotify says where its import stands (`import`; null on any other).
 */
export const ListDetail = z
  .object({
    ...ListSummary.shape,
    shows: z.array(LibraryEntry),
    items: z.array(ListItem),
    import: ListImport.nullable(),
  })
  .openapi('ListDetail');
export type ListDetail = z.infer<typeof ListDetail>;

/** One of your lists, by its id. */
export const ListParams = z.object({ id: z.string().min(1).max(64) });
export type ListParams = z.infer<typeof ListParams>;

/**
 * A new list: its kind and name, and for a digest alone its shows and its order (oldest first
 * unless given). Any other list starts empty.
 */
export const CreateListBody = z
  .object({
    kind: ListKind,
    name: ListName,
    shows: Refs.optional(),
    order: EpisodeOrder.optional(),
  })
  .openapi('CreateListBody');
export type CreateListBody = z.infer<typeof CreateListBody>;

/**
 * A change to a list: a new name, a digest's order, or a custom digest's shows, whole. Each is
 * checked before any is made, so a refused change changes nothing.
 */
export const UpdateListBody = z
  .object({
    name: ListName.optional(),
    order: EpisodeOrder.optional(),
    shows: Refs.optional(),
  })
  .openapi('UpdateListBody');
export type UpdateListBody = z.infer<typeof UpdateListBody>;

/** An entry to add to the end of any list but a digest; one already on it stays put. */
export const AddListItemBody = z.object({ ref: MediaRef }).openapi('AddListItemBody');
export type AddListItemBody = z.infer<typeof AddListItemBody>;

/** The entries of any list but a digest, whole and in order: reorders and removes. */
export const PutListItemsBody = z.object({ refs: Refs }).openapi('PutListItemsBody');
export type PutListItemsBody = z.infer<typeof PutListItemsBody>;

/**
 * Play a list now, in its order. Of a listening list or playlist, its unplayed entries from `start` (one of
 * its entries, played from its beginning if finished; else the first unplayed) onwards. A music
 * list plays on the music queue, every song from `start` (else the first) onwards. A mix or a digest plays
 * the turn that is next, or that of `start`, a title of the mix or an episode of the digest. `rev`, when
 * given, must be the session's revision, else 409.
 */
export const PlayListBody = z
  .object({ start: MediaRef.optional(), rev: Revision.optional() })
  .openapi('PlayListBody');
export type PlayListBody = z.infer<typeof PlayListBody>;

/** A public Spotify playlist to import, as a pasted link (`open.spotify.com/playlist/…`) or URI. */
export const ImportListBody = z
  .object({ from: z.string().trim().min(1).max(2000) })
  .openapi('ImportListBody');
export type ImportListBody = z.infer<typeof ImportListBody>;

/** The most playlists one export file may name, and the most entries of each: Spotify's own limit. */
export const SPOTIFY_FILE_PLAYLISTS_MAX = 1_000;
export const SPOTIFY_FILE_ITEMS_MAX = 10_000;

/** A track as Spotify's account data export names it: its first artist only, and no length. */
export const SpotifyFileTrack = z
  .object({
    trackName: z.string().nullish(),
    artistName: z.string().nullish(),
    albumName: z.string().nullish(),
    trackUri: z.string().nullish(),
  })
  .openapi('SpotifyFileTrack');
export type SpotifyFileTrack = z.infer<typeof SpotifyFileTrack>;

/** An export's episode, audiobook or local file: no song, so only its Spotify URI is looked for. */
export const SpotifyFileOther = z
  .object({ uri: z.string().nullish() })
  .passthrough()
  .openapi('SpotifyFileOther');
export type SpotifyFileOther = z.infer<typeof SpotifyFileOther>;

/** One entry of an exported playlist: a track, or what stands there in place of one. */
export const SpotifyFileItem = z
  .object({
    track: SpotifyFileTrack.nullish(),
    episode: SpotifyFileOther.nullish(),
    audiobook: SpotifyFileOther.nullish(),
    localTrack: SpotifyFileOther.nullish(),
  })
  .openapi('SpotifyFileItem');
export type SpotifyFileItem = z.infer<typeof SpotifyFileItem>;

/** One exported playlist, its entries in its order. */
export const SpotifyFilePlaylist = z
  .object({ name: z.string(), items: z.array(SpotifyFileItem).max(SPOTIFY_FILE_ITEMS_MAX) })
  .openapi('SpotifyFilePlaylist');
export type SpotifyFilePlaylist = z.infer<typeof SpotifyFilePlaylist>;

/**
 * What a `Playlist1.json` of Spotify's account data export holds, as it is; the fields not named
 * here are not read.
 */
export const ImportSpotifyFileBody = z
  .object({ playlists: z.array(SpotifyFilePlaylist).max(SPOTIFY_FILE_PLAYLISTS_MAX) })
  .openapi('ImportSpotifyFileBody');
export type ImportSpotifyFileBody = z.infer<typeof ImportSpotifyFileBody>;

/**
 * Why a playlist of the file made no list: the same name and entries were imported before
 * (`alreadyImported`), or it holds no track (`noSongs`).
 */
export const SpotifyFileSkip = z.enum(['alreadyImported', 'noSongs']).openapi('SpotifyFileSkip');
export type SpotifyFileSkip = z.infer<typeof SpotifyFileSkip>;

export const SkippedPlaylist = z
  .object({ name: z.string(), reason: SpotifyFileSkip })
  .openapi('SkippedPlaylist');
export type SkippedPlaylist = z.infer<typeof SkippedPlaylist>;

/** The lists a file made and the playlists it skipped, each in the file's order. */
export const SpotifyFileImport = z
  .object({ lists: z.array(ListSummary), skipped: z.array(SkippedPlaylist) })
  .openapi('SpotifyFileImport');
export type SpotifyFileImport = z.infer<typeof SpotifyFileImport>;
