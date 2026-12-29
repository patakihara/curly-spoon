import { CommandsAnswer, CommandsBody, SessionView } from './commands.js';
import {
  Account,
  AppToken,
  CallbackQuery,
  DeviceList,
  DeviceParams,
  Device,
  LoginQuery,
  Me,
  Ok,
  Redirect,
  RenameDeviceBody,
  SetupBody,
  SetupStatus,
  TokenBody,
  UserList,
} from './auth.js';
import {
  Bookmark,
  BookmarkList,
  BookmarkParams,
  BookmarksQuery,
  CreateBookmarkBody,
} from './bookmarks.js';
import { Browse, Top, TopQuery } from './browse.js';
import { Download } from './download.js';
import { Feed, Following } from './feed.js';
import { Home } from './home.js';
import { JobList, JobParams } from './jobs.js';
import { HealthResponse } from './health.js';
import {
  AddListItemBody,
  CreateListBody,
  ImportListBody,
  ImportSpotifyFileBody,
  SpotifyFileImport,
  ListDetail,
  ListParams,
  ListSummaryList,
  PlayListBody,
  PutListItemsBody,
  UpdateListBody,
} from './lists.js';
import { Lyrics } from './lyrics.js';
import { Skips } from './skips.js';
import {
  ArtistPictures,
  ArtQuery,
  ImageBytes,
  ItemDetail,
  ItemParams,
  ItemQuery,
  SortBody,
  LibraryList,
  LibraryMusic,
  LibraryParams,
  LibraryQuery,
} from './library.js';
import {
  AudioBytes,
  MediaHlsParams,
  MediaTrackParams,
  PlaybackPlan,
  PlayBody,
  PlayParams,
  ProgressAnswer,
  ProgressBody,
  SongPlaysBody,
  ProgressReport,
} from './play.js';
import {
  ChooseReleaseBody,
  CreateRequestBody,
  KeepBody,
  RequestList,
  RequestParams,
  RequestView,
} from './requests.js';
import {
  ArtistAlbums,
  ArtistAlbumsQuery,
  SearchAlbumPage,
  SearchAlbumParams,
  SearchAlbumQuery,
  SearchArtistParams,
  SearchPlaylistParams,
  SearchChannelParams,
  SearchShowParams,
  SearchIndexShowParams,
  SearchShowPage,
  SearchShowPageQuery,
  SearchBookParams,
  SearchQuery,
  SearchResults,
  SuggestionList,
  SuggestQuery,
} from './search.js';
import { Settings, SettingsBody, YoutubeAccount, YoutubeAccountBody } from './settings.js';
import { ListeningSessionList, Queue } from './sessions.js';
import { type z } from './zod.js';

/**
 * Who may call a route. `setup` is public while no admin exists and admin-only once one does.
 * The server enforces it from here, so a route without one cannot be served.
 */
export type Access = 'public' | 'member' | 'admin' | 'setup';

/** One HTTP route: the server serves it and the OpenAPI document describes it, from this alone. */
export interface Route<Response extends z.ZodTypeAny = z.ZodTypeAny> {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** `{name}` marks a path parameter, as OpenAPI writes it. */
  path: string;
  operationId: string;
  summary: string;
  /** The 200 response's description. */
  responseDescription: string;
  response: Response;
  access: Access;
  /** The JSON request body; the server answers 400 to one that does not parse. */
  body?: z.ZodTypeAny;
  /** The query string; the server answers 400 to one that does not parse. */
  query?: z.AnyZodObject;
  /** The path parameters, one per `{name}` in the path. */
  params?: z.AnyZodObject;
  /** Answers 302 to the `location` the handler returns, not 200 with a body. */
  redirect?: true;
  /** May answer 429 with `Retry-After`. */
  rateLimited?: true;
  /**
   * Streams bytes instead of JSON, and `response` describes them. `audio` answers the whole file
   * with 200, or with `Range` 206 and that range, or 416 for a range past the end; `image`
   * answers the whole image with 200 and takes no range. HEAD answers the same status and
   * headers with no body.
   */
  stream?: 'audio' | 'image';
}

export const health = {
  method: 'GET',
  path: '/api/health',
  operationId: 'getHealth',
  summary: 'Whether the server is up',
  responseDescription: 'The server is up.',
  response: HealthResponse,
  access: 'public',
} as const satisfies Route;

export const getSetup = {
  method: 'GET',
  path: '/api/setup',
  operationId: 'getSetup',
  summary: 'Whether an admin has been claimed',
  responseDescription: 'Whether setup has run.',
  response: SetupStatus,
  access: 'public',
} as const satisfies Route;

export const postSetup = {
  method: 'POST',
  path: '/api/setup',
  operationId: 'postSetup',
  summary: 'Claim admin with the one-time code, or, as an admin, make another username admin',
  responseDescription: 'The user who is now an admin.',
  response: Me,
  access: 'setup',
  body: SetupBody,
} as const satisfies Route;

export const login = {
  method: 'GET',
  path: '/api/auth/login',
  operationId: 'login',
  summary: 'Start signing in through the household sign-on',
  responseDescription: 'Sent on to the sign-on.',
  response: Redirect,
  access: 'public',
  query: LoginQuery,
  redirect: true,
  rateLimited: true,
} as const satisfies Route;

export const loginCallback = {
  method: 'GET',
  path: '/api/auth/callback',
  operationId: 'loginCallback',
  summary: 'Finish signing in: the sign-on sends the browser back here',
  responseDescription: 'Signed in: back to the web app, or on to the Android app with a code.',
  response: Redirect,
  access: 'public',
  query: CallbackQuery,
  redirect: true,
  rateLimited: true,
} as const satisfies Route;

export const appToken = {
  method: 'POST',
  path: '/api/auth/token',
  operationId: 'appToken',
  summary: "Swap the Android app's one-time code for its bearer token",
  responseDescription: "The app's token and device.",
  response: AppToken,
  access: 'public',
  body: TokenBody,
  rateLimited: true,
} as const satisfies Route;

export const getMe = {
  method: 'GET',
  path: '/api/auth/me',
  operationId: 'getMe',
  summary: 'Who is signed in, on which device, and their upstream links',
  responseDescription: 'The signed-in user.',
  response: Account,
  access: 'member',
} as const satisfies Route;

export const logout = {
  method: 'POST',
  path: '/api/auth/logout',
  operationId: 'logout',
  summary: 'Sign out of this session',
  responseDescription: 'Signed out.',
  response: Ok,
  access: 'member',
} as const satisfies Route;

export const listDevices = {
  method: 'GET',
  path: '/api/devices',
  operationId: 'listDevices',
  summary: "The signed-in user's own devices",
  responseDescription: 'Every device this user has signed in from.',
  response: DeviceList,
  access: 'member',
} as const satisfies Route;

export const renameDevice = {
  method: 'PATCH',
  path: '/api/devices/{id}',
  operationId: 'renameDevice',
  summary: 'Rename one of your own devices',
  responseDescription: 'The renamed device.',
  response: Device,
  access: 'member',
  params: DeviceParams,
  body: RenameDeviceBody,
} as const satisfies Route;

export const deleteDevice = {
  method: 'DELETE',
  path: '/api/devices/{id}',
  operationId: 'deleteDevice',
  summary: 'Remove one of your own devices, signing it out',
  responseDescription: 'The device and its sessions are gone.',
  response: Ok,
  access: 'member',
  params: DeviceParams,
} as const satisfies Route;

export const listUsers = {
  method: 'GET',
  path: '/api/admin/users',
  operationId: 'listUsers',
  summary: 'Who can sign in, and their role',
  responseDescription: 'Every user.',
  response: UserList,
  access: 'admin',
} as const satisfies Route;

export const listJobs = {
  method: 'GET',
  path: '/api/admin/jobs',
  operationId: 'listJobs',
  summary: 'The extractor job: what is in use, and what its canary last said',
  responseDescription: 'Each job, with its state.',
  response: JobList,
  access: 'admin',
} as const satisfies Route;

export const runJob = {
  method: 'POST',
  path: '/api/admin/jobs/{name}/run',
  operationId: 'runJob',
  summary: 'Run a job now, in the background',
  responseDescription: 'The run has started, or one already going carries on.',
  response: Ok,
  access: 'admin',
  params: JobParams,
} as const satisfies Route;

export const play = {
  method: 'POST',
  path: '/api/play',
  operationId: 'play',
  summary: 'Plan how to play an item, as the signed-in person',
  responseDescription: 'The tracks to play, streamed through this server, and where to start.',
  response: PlaybackPlan,
  access: 'member',
  body: PlayBody,
} as const satisfies Route;

export const mediaTrack = {
  method: 'GET',
  path: '/api/media/{ref}/tracks/{n}',
  operationId: 'getMediaTrack',
  summary: "One track of an item, with the signed-in person's own access, ranges and all",
  responseDescription: 'The whole track.',
  response: AudioBytes,
  access: 'member',
  params: MediaTrackParams,
  stream: 'audio',
} as const satisfies Route;

export const reportProgress = {
  method: 'POST',
  path: '/api/progress',
  operationId: 'reportProgress',
  summary: "Report where the person is in a plan's item, and how long they listened, to its server",
  responseDescription:
    "Whether the report was taken, reaching the item's server, and the number of the last one taken.",
  response: ProgressAnswer,
  access: 'member',
  body: ProgressBody,
} as const satisfies Route;

export const closePlay = {
  method: 'POST',
  path: '/api/play/{playId}/close',
  operationId: 'closePlay',
  summary: "Close a plan's open playback session, with a last progress report when given",
  responseDescription: 'The session is closed.',
  response: Ok,
  access: 'member',
  params: PlayParams,
  body: ProgressReport.optional(),
} as const satisfies Route;

export const tellPlays = {
  method: 'POST',
  path: '/api/plays',
  operationId: 'tellPlays',
  summary: 'Tell songs the person played, for what Home starts from; one told before adds nothing',
  responseDescription:
    'The plays are kept, but for songs the server does not know. A device need not tell of its plays: its songs are counted from its progress reports and commands. One that has told once is counted by what it tells alone.',
  response: Ok,
  access: 'member',
  body: SongPlaysBody,
} as const satisfies Route;

export const mediaHls = {
  method: 'GET',
  path: '/api/media/{ref}/hls/{playId}/{file}',
  operationId: 'getMediaHls',
  summary: "A transcode's playlist or one of its segments, with the signed-in person's own access",
  responseDescription: 'The playlist, its segment names relative to it, or the segment.',
  response: AudioBytes,
  access: 'member',
  params: MediaHlsParams,
  stream: 'audio',
} as const satisfies Route;

export const listBookmarks = {
  method: 'GET',
  path: '/api/bookmarks',
  operationId: 'listBookmarks',
  summary: "The signed-in person's bookmarks in one item, from its own server",
  responseDescription: "The item's bookmarks, in the order they sit in it.",
  response: BookmarkList,
  access: 'member',
  query: BookmarksQuery,
} as const satisfies Route;

export const createBookmark = {
  method: 'POST',
  path: '/api/bookmarks',
  operationId: 'createBookmark',
  summary: 'Bookmark a place in an item, on its own server, as the signed-in person',
  responseDescription: 'The bookmark made.',
  response: Bookmark,
  access: 'member',
  body: CreateBookmarkBody,
} as const satisfies Route;

export const deleteBookmark = {
  method: 'DELETE',
  path: '/api/bookmarks/{ref}/{time}',
  operationId: 'deleteBookmark',
  summary: "Delete one of the signed-in person's bookmarks, by its item and time",
  responseDescription: 'The bookmark is gone.',
  response: Ok,
  access: 'member',
  params: BookmarkParams,
} as const satisfies Route;

export const createRequest = {
  method: 'POST',
  path: '/api/requests',
  operationId: 'createRequest',
  summary: 'Request something for the household, or join the request already under way for it',
  responseDescription: 'The request, made, joined, or already in the library.',
  response: RequestView,
  access: 'member',
  body: CreateRequestBody,
} as const satisfies Route;

export const keepSong = {
  method: 'POST',
  path: '/api/keep',
  operationId: 'keepSong',
  summary: 'Keep a song from YouTube Music in the library, or join the keep already under way',
  responseDescription: 'The song request, made, joined, or already in the library.',
  response: RequestView,
  access: 'member',
  body: KeepBody,
} as const satisfies Route;

export const listRequests = {
  method: 'GET',
  path: '/api/requests',
  operationId: 'listRequests',
  summary: "The signed-in person's requests under way, the shows they are subscribing to apart",
  responseDescription: 'Requests in flight, and those waiting for a choice of release.',
  response: RequestList,
  access: 'member',
} as const satisfies Route;

export const getRequest = {
  method: 'GET',
  path: '/api/requests/{id}',
  operationId: 'getRequest',
  summary: "One of the signed-in person's requests",
  responseDescription: 'The request.',
  response: RequestView,
  access: 'member',
  params: RequestParams,
} as const satisfies Route;

export const retryRequest = {
  method: 'POST',
  path: '/api/requests/{id}/retry',
  operationId: 'retryRequest',
  summary: 'Resume a failed request at the step it failed in',
  responseDescription: 'The request, moved back to that step.',
  response: RequestView,
  access: 'member',
  params: RequestParams,
} as const satisfies Route;

export const cancelRequest = {
  method: 'POST',
  path: '/api/requests/{id}/cancel',
  operationId: 'cancelRequest',
  summary: 'Leave a request; the last person to leave ends it and drops its download',
  responseDescription: 'The signed-in person is no longer on the request.',
  response: Ok,
  access: 'member',
  params: RequestParams,
} as const satisfies Route;

export const chooseRelease = {
  method: 'POST',
  path: '/api/requests/{id}/choose',
  operationId: 'chooseRelease',
  summary: 'Take one of the candidates a request offers, one tap even from a failure',
  responseDescription: 'The request, queued with that release.',
  response: RequestView,
  access: 'member',
  params: RequestParams,
  body: ChooseReleaseBody,
} as const satisfies Route;

export const listSessions = {
  method: 'GET',
  path: '/api/sessions',
  operationId: 'listSessions',
  summary: "The signed-in person's listening sessions, one per device",
  responseDescription: 'Each device with a session, which one is asking, and what each plays.',
  response: ListeningSessionList,
  access: 'member',
} as const satisfies Route;

export const getSession = {
  method: 'GET',
  path: '/api/sessions/this',
  operationId: 'getSession',
  summary: "This device's session: both queues as the queue page shows them, and what plays next",
  responseDescription:
    "The session, each queue's position the newer of where this device was and where the upstream says. Each of a queue's lists shows its first hundred entries, and `more` how many follow.",
  response: SessionView,
  access: 'member',
} as const satisfies Route;

export const sendCommands = {
  method: 'POST',
  path: '/api/sessions/this/commands',
  operationId: 'sendCommands',
  summary: "Change this device's session: every change to a queue, live or made offline, in order",
  responseDescription:
    'The session after them, as `getSession` answers it, and what became of each, by its id: one sent again applies once. 409 `stale_revision`, with none applied, when `rev` is given and is not the session revision; 409 `other_person` when `person` is given and is not who is signed in.',
  response: CommandsAnswer,
  access: 'member',
  body: CommandsBody,
} as const satisfies Route;

export const getSettings = {
  method: 'GET',
  path: '/api/settings',
  operationId: 'getSettings',
  summary: "The signed-in person's settings, the same on every device of theirs",
  responseDescription: 'Every setting, a default for each one never changed.',
  response: Settings,
  access: 'member',
} as const satisfies Route;

export const putSettings = {
  method: 'PUT',
  path: '/api/settings',
  operationId: 'putSettings',
  summary: "Change the signed-in person's settings: only those named change",
  responseDescription: 'Every setting, as it stands after the change.',
  response: Settings,
  access: 'member',
  body: SettingsBody,
} as const satisfies Route;

export const getYoutubeAccount = {
  method: 'GET',
  path: '/api/settings/youtube-account',
  operationId: 'getYoutubeAccount',
  summary: "Whether the signed-in person's YouTube account is connected, and when it last synced",
  responseDescription: 'Its state; nothing of the sign-in itself is ever answered.',
  response: YoutubeAccount,
  access: 'member',
} as const satisfies Route;

export const putYoutubeAccount = {
  method: 'PUT',
  path: '/api/settings/youtube-account',
  operationId: 'putYoutubeAccount',
  summary: "Connect the signed-in person's YouTube account, or connect it again",
  responseDescription:
    'The account, connected once YouTube says it is signed in. 422 `no_youtube_cookies` when the text holds no YouTube sign-in, 422 `youtube_signed_out` when YouTube does not take it, 503 `youtube_resting` while YouTube turns the server away, 503 `streaming_unavailable` while YouTube is off here.',
  response: YoutubeAccount,
  access: 'member',
  body: YoutubeAccountBody,
} as const satisfies Route;

export const deleteYoutubeAccount = {
  method: 'DELETE',
  path: '/api/settings/youtube-account',
  operationId: 'deleteYoutubeAccount',
  summary: "Disconnect the signed-in person's YouTube account",
  responseDescription: 'The sign-in and what was last seen of each video are gone; places stay.',
  response: YoutubeAccount,
  access: 'member',
} as const satisfies Route;

export const listLibrary = {
  method: 'GET',
  path: '/api/library/{medium}',
  operationId: 'listLibrary',
  summary: "The signed-in person's books, podcast shows or albums",
  responseDescription:
    'Every indexed book, show or album in the libraries this person may open: by title, by author, host or artist, or shuffled by a seed.',
  response: LibraryList,
  access: 'member',
  params: LibraryParams,
  query: LibraryQuery,
} as const satisfies Route;

export const listMusicTracks = {
  method: 'GET',
  path: '/api/library/music/tracks',
  operationId: 'listMusicTracks',
  summary: "The signed-in person's albums with every track of each, in one answer",
  responseDescription:
    'The albums `GET /api/library/music` lists, by title, each with its tracks as the index holds them: for a player that keeps its own copy of the library. An album with no indexed track has none.',
  response: LibraryMusic,
  access: 'member',
} as const satisfies Route;

export const getFeed = {
  method: 'GET',
  path: '/api/feed',
  operationId: 'getFeed',
  summary: "Browse's Up next and second-most-recent shelves for the signed-in person",
  responseDescription:
    'Up next, then your second most recent book and show: each card is what plays next of something you listened to, and only what you own. An empty shelf is left out; someone with no Audiobookshelf link and no household account to play through gets no shelves, and its failure answers 502 `upstream_failed`.',
  response: Feed,
  access: 'member',
} as const satisfies Route;

export const getFeedHome = {
  method: 'GET',
  path: '/api/feed/home',
  operationId: 'getFeedHome',
  summary: 'What the signed-in person played last and most, and what they left',
  responseDescription:
    'For albums, books and podcasts apart, the one played last and the one played most in the last month; and those of each kind once played much or begun, and since left. When Audiobookshelf fails it answers 502 `upstream_failed`.',
  response: Home,
  access: 'member',
} as const satisfies Route;

export const getFeedShelves = {
  method: 'GET',
  path: '/api/feed/shelves',
  operationId: 'getFeedShelves',
  summary: 'What the signed-in person might like that the library lacks',
  responseDescription:
    'Shelves of songs, albums, books and shows from outside the library, each card with what it is suggested for. A job gathers them from what the person listened to, so this asks no other service, and there are none until it has run.',
  response: Browse,
  access: 'member',
} as const satisfies Route;

export const getFeedTop = {
  method: 'GET',
  path: '/api/feed/top',
  operationId: 'getFeedTop',
  summary: 'What the signed-in person played most',
  responseDescription:
    'Songs and albums, the most played first, from what the person played here and the histories imported for them.',
  query: TopQuery,
  response: Top,
  access: 'member',
} as const satisfies Route;

export const getArtists = {
  method: 'GET',
  path: '/api/library/artists',
  operationId: 'getArtists',
  summary: 'The library\u2019s artists that have a picture',
  responseDescription: 'Each artist of the music library that has a picture, by name.',
  response: ArtistPictures,
  access: 'member',
} as const satisfies Route;

export const getItem = {
  method: 'GET',
  path: '/api/items/{ref}',
  operationId: 'getItem',
  summary: 'One book, show, episode or album the signed-in person may open',
  responseDescription:
    "Its header, then a book's chapters, a show's episodes oldest or newest first as asked (when not, as the person chose, else the show's own order), an album's tracks, or an episode's show, notes and standing.",
  response: ItemDetail,
  access: 'member',
  params: ItemParams,
  query: ItemQuery,
} as const satisfies Route;

export const getFollowing = {
  method: 'GET',
  path: '/api/items/{ref}/following',
  operationId: 'getFollowing',
  summary: 'What plays by itself after an episode or a book',
  responseDescription:
    'The episodes this device goes on to after it, as the person last listened to its show, or the next book of the series, worked out now; empty when nothing follows.',
  response: Following,
  access: 'member',
  params: ItemParams,
} as const satisfies Route;

export const sortShow = {
  method: 'PUT',
  path: '/api/items/{ref}/sort',
  operationId: 'sortShow',
  summary: "Choose the order of a show's episodes, for yourself on every device",
  responseDescription:
    "The show's page lists its episodes in this order, and autoplay and Up next start from its top once nothing else of the show is left to go on with; 404 for anything but an indexed show. No upstream is asked.",
  body: SortBody,
  response: Ok,
  access: 'member',
  params: ItemParams,
} as const satisfies Route;

export const followShow = {
  method: 'PUT',
  path: '/api/subscriptions/{ref}',
  operationId: 'followShow',
  summary: 'Follow a show the household holds: it joins your library and The Digest',
  responseDescription:
    'You follow the show; 404 for anything but an indexed show. No upstream is asked.',
  response: Ok,
  access: 'member',
  params: ItemParams,
} as const satisfies Route;

export const unfollowShow = {
  method: 'DELETE',
  path: '/api/subscriptions/{ref}',
  operationId: 'unfollowShow',
  summary: 'Unfollow a show: it leaves your library and your digests, for you alone',
  responseDescription:
    'You no longer follow the show, and a play read from Audiobookshelf does not bring it back; it stays in the household for everyone else. When nobody follows it any more, it is deleted from Audiobookshelf a day later with its files, unless somebody follows it again by then. 404 for anything but an indexed show.',
  response: Ok,
  access: 'member',
  params: ItemParams,
} as const satisfies Route;

export const markPlayed = {
  method: 'PUT',
  path: '/api/played/{ref}',
  operationId: 'markPlayed',
  summary: 'Mark an episode played',
  responseDescription:
    'You have finished the episode, on your Audiobookshelf too where your account reaches it; its open plays are closed first. 404 for anything but an indexed episode you may open.',
  response: Ok,
  access: 'member',
  params: ItemParams,
} as const satisfies Route;

export const markUnplayed = {
  method: 'DELETE',
  path: '/api/played/{ref}',
  operationId: 'markUnplayed',
  summary: 'Mark an episode unplayed',
  responseDescription:
    'You have never finished the episode and are at its start, on your Audiobookshelf too where your account reaches it; its open plays are closed first. 404 for anything but an indexed episode you may open.',
  response: Ok,
  access: 'member',
  params: ItemParams,
} as const satisfies Route;

export const mediaArt = {
  method: 'GET',
  path: '/api/media/{ref}/art',
  operationId: 'getMediaArt',
  summary: "A book's, show's or album's art, with the signed-in person's own access",
  responseDescription: 'The image, at the size asked for, or as stored.',
  response: ImageBytes,
  access: 'member',
  params: ItemParams,
  query: ArtQuery,
  stream: 'image',
} as const satisfies Route;

export const getSearchSuggest = {
  method: 'GET',
  path: '/api/search/suggest',
  operationId: 'getSearchSuggest',
  summary: 'Suggestions as the signed-in person types a search',
  responseDescription:
    "Their own recent searches, then titles and names from the household's library index, best first.",
  response: SuggestionList,
  access: 'member',
  query: SuggestQuery,
} as const satisfies Route;

export const getSearch = {
  method: 'GET',
  path: '/api/search',
  operationId: 'getSearch',
  summary: "A search of the household's library, kept among the signed-in person's recent searches",
  responseDescription:
    'The best results first, of the kinds asked for, or of every kind, and the books the library lacks.',
  response: SearchResults,
  access: 'member',
  query: SearchQuery,
} as const satisfies Route;

export const searchBookArt = {
  method: 'GET',
  path: '/api/search/books/{asin}/art',
  operationId: 'getSearchBookArt',
  summary:
    "The cover of a book a search found, one the library lacks, from the catalogue's address",
  responseDescription: 'The image, as the catalogue holds it.',
  response: ImageBytes,
  access: 'member',
  params: SearchBookParams,
  query: ArtQuery,
  stream: 'image',
} as const satisfies Route;

export const getSearchAlbum = {
  method: 'GET',
  path: '/api/search/albums/{id}',
  operationId: 'getSearchAlbum',
  summary: 'An album a search found, with its songs, which play straight away',
  responseDescription: 'The album as a row to request it from, and its songs in their order.',
  response: SearchAlbumPage,
  access: 'member',
  params: SearchAlbumParams,
  query: SearchAlbumQuery,
} as const satisfies Route;

export const getArtistAlbums = {
  method: 'GET',
  path: '/api/search/artists/albums',
  operationId: 'getArtistAlbums',
  summary: 'The albums, EPs and singles of an artist that the library lacks',
  responseDescription: 'Albums first, then EPs and singles, each the newest first.',
  response: ArtistAlbums,
  access: 'member',
  query: ArtistAlbumsQuery,
} as const satisfies Route;

export const getSearchShow = {
  method: 'GET',
  path: '/api/search/shows',
  operationId: 'getSearchShow',
  summary: 'A podcast or YouTube channel a search found, to look at before following it',
  responseDescription:
    'Its row, what it says of itself and its newest episodes; 404 when its address answers no show, 503 `youtube_resting` while YouTube turns the server away.',
  response: SearchShowPage,
  access: 'member',
  query: SearchShowPageQuery,
} as const satisfies Route;

export const searchArtistArt = {
  method: 'GET',
  path: '/api/search/artists/{id}/art',
  operationId: 'getSearchArtistArt',
  summary: 'The picture of an artist a search found',
  responseDescription: 'The image, as it is held there.',
  response: ImageBytes,
  access: 'member',
  params: SearchArtistParams,
  query: ArtQuery,
  stream: 'image',
} as const satisfies Route;

export const searchAlbumArt = {
  method: 'GET',
  path: '/api/search/albums/{id}/art',
  operationId: 'getSearchAlbumArt',
  summary:
    'The front cover of an album a search found, one the library lacks, from where it was found',
  responseDescription: 'The image, as it is held there.',
  response: ImageBytes,
  access: 'member',
  params: SearchAlbumParams,
  query: ArtQuery,
  stream: 'image',
} as const satisfies Route;

export const searchPlaylistArt = {
  method: 'GET',
  path: '/api/search/playlists/{image}/art',
  operationId: 'getSearchPlaylistArt',
  summary: "The cover of a Spotify playlist a pasted link named, from Spotify's image host",
  responseDescription: 'The image, as Spotify holds it.',
  response: ImageBytes,
  access: 'member',
  params: SearchPlaylistParams,
  query: ArtQuery,
  stream: 'image',
} as const satisfies Route;

export const searchShowArt = {
  method: 'GET',
  path: '/api/search/shows/{itunesId}/art',
  operationId: 'getSearchShowArt',
  summary: "The cover of a podcast iTunes' search found, from Apple's image hosts",
  responseDescription: 'The image, as Apple holds it.',
  response: ImageBytes,
  access: 'member',
  params: SearchShowParams,
  query: ArtQuery,
  stream: 'image',
} as const satisfies Route;

export const searchIndexShowArt = {
  method: 'GET',
  path: '/api/search/index-shows/{indexId}/art',
  operationId: 'getSearchIndexShowArt',
  summary: 'The cover of a podcast PodcastIndex found, from the address it gave',
  responseDescription: 'The image, as its host holds it.',
  response: ImageBytes,
  access: 'member',
  params: SearchIndexShowParams,
  query: ArtQuery,
  stream: 'image',
} as const satisfies Route;

export const searchChannelArt = {
  method: 'GET',
  path: '/api/search/channels/{channelId}/art',
  operationId: 'getSearchChannelArt',
  summary: "The picture of a YouTube channel a search found, from YouTube's image hosts",
  responseDescription: 'The image, as YouTube holds it.',
  response: ImageBytes,
  access: 'member',
  params: SearchChannelParams,
  query: ArtQuery,
  stream: 'image',
} as const satisfies Route;

export const getLyrics = {
  method: 'GET',
  path: '/api/lyrics/{ref}',
  operationId: 'getLyrics',
  summary: "One track's lyrics, for a signed-in person who may open its album",
  responseDescription:
    "Jellyfin's own synced lines, else LRCLIB's, else plain lines, an instrumental or none, kept once found.",
  response: Lyrics,
  access: 'member',
  params: ItemParams,
} as const satisfies Route;

export const getSkips = {
  method: 'GET',
  path: '/api/skips/{ref}',
  operationId: 'getSkips',
  summary: 'The parts of a YouTube episode a player passes over by itself',
  responseDescription:
    'Sponsors, self-promotion and reminders, as SponsorBlock has them now. Asked for as the episode begins, so nothing waits for it; 502 when SponsorBlock cannot be asked, and the episode plays whole.',
  response: Skips,
  access: 'member',
  params: ItemParams,
} as const satisfies Route;

export const getDownload = {
  method: 'GET',
  path: '/api/downloads/{ref}',
  operationId: 'getDownload',
  summary: 'What a device needs to keep a book or an episode and play it offline',
  responseDescription:
    'Its files, chapters and where the person is in it. 404 for anything else, and 422 `unsupported_format` for one the clients do not play as it is.',
  response: Download,
  access: 'member',
  params: ItemParams,
} as const satisfies Route;

export const listLists = {
  method: 'GET',
  path: '/api/lists',
  operationId: 'listLists',
  summary: "The signed-in person's listening lists, podcast playlists, mixes and digests",
  responseDescription:
    'The Digest first, then In Progress, both made on the first ask, then the others, oldest first.',
  response: ListSummaryList,
  access: 'member',
} as const satisfies Route;

export const createList = {
  method: 'POST',
  path: '/api/lists',
  operationId: 'createList',
  summary: 'Make a listening list, a podcast playlist, a mix or a custom digest',
  responseDescription:
    'The list made; 400 `wrong_kind` for shows or an order on a list that is not a digest, or a show that is not one, 404 for a show not indexed or outside your libraries.',
  response: ListDetail,
  access: 'member',
  body: CreateListBody,
} as const satisfies Route;

export const getList = {
  method: 'GET',
  path: '/api/lists/{id}',
  operationId: 'getList',
  summary: "One of the signed-in person's lists, with its entries as they stand now",
  responseDescription:
    "Its summary, a digest's shows, and its entries: a digest's by its rule, a playlist's unplayed ones, a listening list's with finished ones crossed off, a mix's titles; 404 for a list not yours.",
  response: ListDetail,
  access: 'member',
  params: ListParams,
} as const satisfies Route;

export const updateList = {
  method: 'PATCH',
  path: '/api/lists/{id}',
  operationId: 'updateList',
  summary: "Rename a list, change a digest's order, or choose a custom digest's shows",
  responseDescription:
    'The list as it now is; 400 `fixed_list` for a new name or shows on The Digest or In Progress, `wrong_kind` for an order or shows on a list that is not a digest, and nothing changed.',
  response: ListDetail,
  access: 'member',
  params: ListParams,
  body: UpdateListBody,
} as const satisfies Route;

export const deleteList = {
  method: 'DELETE',
  path: '/api/lists/{id}',
  operationId: 'deleteList',
  summary: "Delete one of the signed-in person's lists",
  responseDescription:
    'The list is gone; 400 `fixed_list` for The Digest and In Progress, 404 for a list not yours.',
  response: Ok,
  access: 'member',
  params: ListParams,
} as const satisfies Route;

export const addListItem = {
  method: 'POST',
  path: '/api/lists/{id}/items',
  operationId: 'addListItem',
  summary:
    'Add a book or show to the end of a listening list or a mix, or an episode to a playlist',
  responseDescription:
    'The list as it now is; 404 for an entry not indexed or outside your libraries, whatever its kind, 400 `wrong_kind` for one the list does not take or any digest, `list_full` past the most a list holds.',
  response: ListDetail,
  access: 'member',
  params: ListParams,
  body: AddListItemBody,
} as const satisfies Route;

export const setListItems = {
  method: 'PUT',
  path: '/api/lists/{id}/items',
  operationId: 'setListItems',
  summary: 'Set the entries of a listening list, a playlist or a mix, whole and in order',
  responseDescription:
    'The list as it now is; refused as adding one entry is, and nothing changed.',
  response: ListDetail,
  access: 'member',
  params: ListParams,
  body: PutListItemsBody,
} as const satisfies Route;

export const playList = {
  method: 'POST',
  path: '/api/lists/{id}/play',
  operationId: 'playList',
  summary: "Play a list now, in its order, on this device's queue of its kind",
  responseDescription:
    'The queue it plays on, playing from the list: the same as an `add` of it with `how` `now` (`AddedOf`), which every list can be played by, offline too. A listening list or playlist plays its unplayed entries from `start` onwards, a book as its chapters and a show as its unplayed episodes; a finished `start` plays from its beginning. A music list plays every song from `start`. A mix plays the title whose turn it is, or `start`, one chapter or episode from where its latest run is, and keeps the queue `going` from then on. A digest plays in its own queue (`digest` names it), from `start` or the episode it was left on, at its position, and keeps that queue `going`, one episode of each of its shows in turn; the spoken queue it replaces is saved, and comes back when its current item, or its next once that finished, is played. 404 for a list not yours or a `start` not on it, 400 `nothing_to_play` when none is left, 409 `stale_revision`.',
  response: Queue,
  access: 'member',
  params: ListParams,
  body: PlayListBody,
} as const satisfies Route;

export const importList = {
  method: 'POST',
  path: '/api/lists/import',
  operationId: 'importList',
  summary: 'Import a public Spotify playlist as a music list of yours, in its order',
  responseDescription:
    "The list, made at once with the playlist's name and its import `reading`; its songs fill in, in Spotify's order, as each is found in your library or else on YouTube Music, one import at a time across the server. Importing a playlist you imported before replaces that list's songs, keeping its id and name. 400 `not_a_spotify_playlist`, 404 `playlist_not_found` for a playlist gone or private, 409 `importing` while your import of it runs, `medium_unavailable` while YouTube Music streaming is off, 503 `spotify_unavailable`.",
  response: ListDetail,
  access: 'member',
  body: ImportListBody,
} as const satisfies Route;

export const importSpotifyFile = {
  method: 'POST',
  path: '/api/lists/import/spotify-file',
  operationId: 'importSpotifyFile',
  summary: "Import the playlists of Spotify's account data export as music lists of yours",
  responseDescription:
    "The lists made, one per playlist that holds a track, in the file's order, and the playlists skipped, each with why. Each list's songs fill in as an imported link's do, and its import stops as `medium_unavailable` at the first song your library lacks while YouTube Music streaming is off. A file never changes a list: a playlist imported from a file before is skipped, and one that changed since is a new list. 409 `medium_unavailable` where importing is not set up, 413 past 8 MiB.",
  response: SpotifyFileImport,
  access: 'member',
  body: ImportSpotifyFileBody,
} as const satisfies Route;

export const reimportList = {
  method: 'POST',
  path: '/api/lists/{id}/import',
  operationId: 'reimportList',
  summary: 'Import a list again from its Spotify playlist',
  responseDescription:
    "The list, its import `reading` again: its songs become the playlist's as it is now, in its order, then those the person added, and it keeps its id and name. A stopped import goes on from where it stopped instead, one from a file by the entries it came with. 404 for a list not yours or not imported, 409 `importing` while its import runs, `imported_from_file` for a finished import of a file, `medium_unavailable` while YouTube Music streaming is off.",
  response: ListDetail,
  access: 'member',
  params: ListParams,
} as const satisfies Route;

/** Every route the API has. The generator and the server's route test both read this list. */
export const routes: readonly Route[] = [
  health,
  getSetup,
  postSetup,
  login,
  loginCallback,
  appToken,
  getMe,
  logout,
  listDevices,
  renameDevice,
  deleteDevice,
  listUsers,
  listJobs,
  runJob,
  play,
  reportProgress,
  closePlay,
  tellPlays,
  mediaTrack,
  mediaHls,
  getDownload,
  listBookmarks,
  createBookmark,
  deleteBookmark,
  createRequest,
  keepSong,
  listRequests,
  getRequest,
  retryRequest,
  cancelRequest,
  chooseRelease,
  listSessions,
  getSession,
  sendCommands,
  getSettings,
  putSettings,
  getYoutubeAccount,
  putYoutubeAccount,
  deleteYoutubeAccount,
  listLibrary,
  listMusicTracks,
  getFeed,
  getFeedHome,
  getFeedShelves,
  getFeedTop,
  getArtists,
  getItem,
  getFollowing,
  sortShow,
  followShow,
  unfollowShow,
  markPlayed,
  markUnplayed,
  mediaArt,
  getSearchSuggest,
  getSearch,
  searchBookArt,
  getArtistAlbums,
  getSearchAlbum,
  searchAlbumArt,
  searchArtistArt,
  searchPlaylistArt,
  searchShowArt,
  searchIndexShowArt,
  searchChannelArt,
  getLyrics,
  getSkips,
  listLists,
  createList,
  getList,
  updateList,
  deleteList,
  addListItem,
  setListItems,
  playList,
  importList,
  importSpotifyFile,
  reimportList,
];
