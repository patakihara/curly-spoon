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
import { Ahead, Download } from './download.js';
import { Feed, Following, NewEpisodes } from './feed.js';
import { Home } from './home.js';
import { JobList, JobParams } from './jobs.js';
import { type ErrorCode } from './errors.js';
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
  Speeds,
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
import { ListeningSessionList } from './sessions.js';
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
  /** One line: what it is for. */
  summary: string;
  /** What it does besides, where the summary does not say all. */
  description?: string;
  /** What the answer holds. */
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
  /**
   * Streams bytes instead of JSON, and `response` describes them. `audio` answers the whole file
   * with 200, or with `Range` 206 and that range; `image`
   * answers the whole image with 200 and takes no range. HEAD answers the same status and
   * headers with no body.
   */
  stream?: 'audio' | 'image';
  /** What it may refuse with besides `IMPLIED`; scripts/lint/refusals.mjs holds the server to it. */
  errors: readonly ErrorCode[];
}

/** What is refused before a route's own code runs, or for its stream alone, and which routes may. */
const IMPLIED = {
  ambiguous_credentials: () => true,
  bad_request: ({ body, query, params }) => (body ?? query ?? params) !== undefined,
  bad_range: ({ stream }) => stream === 'audio',
  unauthenticated: ({ access }) => access !== 'public',
  forbidden: ({ access }) => access === 'admin' || access === 'setup',
  cross_origin: ({ method }) => method !== 'GET',
  payload_too_large: ({ body }) => body !== undefined,
  unsupported_media_type: ({ body }) => body !== undefined,
  range_not_satisfiable: ({ stream }) => stream === 'audio',
} satisfies Partial<Record<ErrorCode, (route: Route) => boolean>>;

export const IMPLIED_ERRORS = Object.keys(IMPLIED) as (keyof typeof IMPLIED)[];

/** Every code a route may refuse with. */
export const refusalsOf = (route: Route): ErrorCode[] => [
  ...IMPLIED_ERRORS.filter((code) => IMPLIED[code](route)),
  ...route.errors,
];

export const health = {
  method: 'GET',
  path: '/api/health',
  operationId: 'getHealth',
  summary: 'Whether the server is up, and which one it is',
  responseDescription: 'The server is up.',
  response: HealthResponse,
  access: 'public',
  errors: [],
} as const satisfies Route;

export const getSetup = {
  method: 'GET',
  path: '/api/setup',
  operationId: 'getSetup',
  summary: 'Whether the server has been set up',
  responseDescription: 'Whether it has.',
  response: SetupStatus,
  access: 'public',
  errors: [],
} as const satisfies Route;

export const postSetup = {
  method: 'POST',
  path: '/api/setup',
  operationId: 'postSetup',
  summary: 'Claim admin with the one-time code, or, as an admin, make another username admin',
  description:
    "While nobody is admin, anyone may call this with the one-time code the server wrote to its data folder, and is signed in by the answer's session cookie. After that only an admin may, without a code.",
  responseDescription: 'The user who is now an admin.',
  response: Me,
  access: 'setup',
  body: SetupBody,
  errors: ['wrong_code'],
} as const satisfies Route;

export const login = {
  method: 'GET',
  path: '/api/auth/login',
  operationId: 'login',
  summary: 'Start signing in through the household sign-on',
  description:
    'Not called with a fetch: a browser is sent here. "Signing in", at the top, has each step.',
  responseDescription: 'Sent on to the sign-on.',
  response: Redirect,
  access: 'public',
  query: LoginQuery,
  redirect: true,
  errors: ['code_challenge_required', 'sign_on_off', 'too_many_attempts'],
} as const satisfies Route;

export const loginCallback = {
  method: 'GET',
  path: '/api/auth/callback',
  operationId: 'loginCallback',
  summary: 'Finish signing in: the sign-on sends the browser back here',
  description:
    "No client calls this itself. In a browser, a sign-in that fails after its `state` was known goes back to `/sign-in?error=<code>&return_to=<path>` with one of the codes below; an app's gets the refusal here.",
  responseDescription: 'Signed in: back to the web app, or on to the app with a code.',
  response: Redirect,
  access: 'public',
  query: CallbackQuery,
  redirect: true,
  errors: [
    'bad_state',
    'sign_on_refused',
    'bad_token',
    'not_household',
    'bad_username',
    'username_taken',
    'sign_on_off',
    'too_many_attempts',
    'sign_on_unavailable',
  ],
} as const satisfies Route;

export const appToken = {
  method: 'POST',
  path: '/api/auth/token',
  operationId: 'appToken',
  summary: "Swap an app's one-time code for its bearer token",
  responseDescription: "The app's token and device.",
  response: AppToken,
  access: 'public',
  body: TokenBody,
  errors: ['bad_code', 'sign_on_off', 'too_many_attempts'],
} as const satisfies Route;

export const getMe = {
  method: 'GET',
  path: '/api/auth/me',
  operationId: 'getMe',
  summary: 'Who is signed in, on which device, and their accounts behind the server',
  responseDescription: 'The signed-in user.',
  response: Account,
  access: 'member',
  errors: [],
} as const satisfies Route;

export const logout = {
  method: 'POST',
  path: '/api/auth/logout',
  operationId: 'logout',
  summary: 'Sign out of this session',
  responseDescription: 'Signed out.',
  response: Ok,
  access: 'member',
  errors: [],
} as const satisfies Route;

export const listDevices = {
  method: 'GET',
  path: '/api/devices',
  operationId: 'listDevices',
  summary: "The signed-in user's own devices",
  responseDescription: 'Every device this user has signed in from.',
  response: DeviceList,
  access: 'member',
  errors: [],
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
  errors: ['not_found'],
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
  errors: ['not_found'],
} as const satisfies Route;

export const listUsers = {
  method: 'GET',
  path: '/api/admin/users',
  operationId: 'listUsers',
  summary: 'Who can sign in, and their role',
  responseDescription: 'Every user.',
  response: UserList,
  access: 'admin',
  errors: [],
} as const satisfies Route;

export const listJobs = {
  method: 'GET',
  path: '/api/admin/jobs',
  operationId: 'listJobs',
  summary: 'The extractor job: what is in use, and what its canary last said',
  responseDescription: 'Each job, with its state; none while streaming is off here.',
  response: JobList,
  access: 'admin',
  errors: [],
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
  errors: [],
} as const satisfies Route;

export const play = {
  method: 'POST',
  path: '/api/play',
  operationId: 'play',
  summary: 'Plan how to play an item, as the signed-in person',
  description:
    'Plays one book, episode, album or song on this device. It opens a play, `progressTarget`, which the listening is reported to, and closes the one this device had. The session follows: when the item is what a queue is on, or what comes next in it, that queue goes on from there; otherwise it plays now, as an `add` of it with `how` `now` would have it. "Playing", at the top, says when a player that keeps a session needs this.',
  responseDescription: 'The tracks to play, streamed through this server, and where to start.',
  response: PlaybackPlan,
  access: 'member',
  body: PlayBody,
  errors: [
    'not_found',
    'youtube_gone',
    'not_linked',
    'unsupported_format',
    'song_live',
    'song_premiere',
    'song_no_length',
    'song_region_blocked',
    'song_members_only',
    'upstream_failed',
    'streaming_unavailable',
    'youtube_resting',
  ],
} as const satisfies Route;

export const mediaTrack = {
  method: 'GET',
  path: '/api/media/{ref}/tracks/{n}',
  operationId: 'getMediaTrack',
  summary: "One track of an item, with the signed-in person's own access, ranges and all",
  description:
    "A player takes this address from a plan's, an entry's or a download's `tracks`. It opens no play and counts none.",
  responseDescription: 'The whole track.',
  response: AudioBytes,
  access: 'member',
  params: MediaTrackParams,
  stream: 'audio',
  errors: [
    'not_found',
    'youtube_gone',
    'not_linked',
    'unsupported_format',
    'song_live',
    'song_premiere',
    'song_no_length',
    'song_region_blocked',
    'song_members_only',
    'upstream_failed',
    'streaming_unavailable',
    'youtube_resting',
  ],
} as const satisfies Route;

export const reportProgress = {
  method: 'POST',
  path: '/api/progress',
  operationId: 'reportProgress',
  summary: 'Report where the person is in an open play, and how long they listened',
  description:
    'Send one every 10 seconds or so while it plays, and at each pause and seek. 404 `not_found` when the play is closed, idle for too long or lost with a restart: plan the item again, and report to that play.',
  responseDescription: 'Whether the report was taken, and the number of the last one taken.',
  response: ProgressAnswer,
  access: 'member',
  body: ProgressBody,
  errors: ['not_found', 'upstream_failed'],
} as const satisfies Route;

export const closePlay = {
  method: 'POST',
  path: '/api/play/{playId}/close',
  operationId: 'closePlay',
  summary: 'Close an open play, with a last progress report when given',
  description:
    'The report takes the next `seq`, as any other. A player that keeps a session need not close its plays: each closes as the next is planned, or by itself.',
  responseDescription: 'The play is closed.',
  response: Ok,
  access: 'member',
  params: PlayParams,
  body: ProgressReport.optional(),
  errors: ['not_found', 'upstream_failed'],
} as const satisfies Route;

export const tellPlays = {
  method: 'POST',
  path: '/api/plays',
  operationId: 'tellPlays',
  summary: 'Tell songs the person played, for what they play most and their home page',
  description:
    'For a player that plays songs without the server knowing, as from its own files. One told before adds nothing, and songs the server does not know are passed over. A device need not tell of its plays: its songs are counted from its progress reports and commands. One that has told once is counted by what it tells alone.',
  responseDescription: 'The plays are kept.',
  response: Ok,
  access: 'member',
  body: SongPlaysBody,
  errors: [],
} as const satisfies Route;

export const mediaHls = {
  method: 'GET',
  path: '/api/media/{ref}/hls/{playId}/{file}',
  operationId: 'getMediaHls',
  summary: "A transcode's playlist or one of its segments, with the signed-in person's own access",
  description:
    "A player of HLS comes here by itself from the playlist's address in `tracks`. Only the device that opened the play can.",
  responseDescription: 'The playlist, its segment names relative to it, or the segment.',
  response: AudioBytes,
  access: 'member',
  params: MediaHlsParams,
  stream: 'audio',
  errors: ['not_found', 'not_linked', 'upstream_failed'],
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
  errors: ['no_bookmarks', 'not_linked', 'upstream_failed'],
} as const satisfies Route;

export const createBookmark = {
  method: 'POST',
  path: '/api/bookmarks',
  operationId: 'createBookmark',
  summary: 'Bookmark a place in an item, on its own server, as the signed-in person',
  description: 'A second one at the same second takes the place of the first.',
  responseDescription: 'The bookmark made.',
  response: Bookmark,
  access: 'member',
  body: CreateBookmarkBody,
  errors: ['no_bookmarks', 'not_found', 'not_linked', 'upstream_failed'],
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
  errors: ['no_bookmarks', 'not_found', 'not_linked', 'upstream_failed'],
} as const satisfies Route;

export const createRequest = {
  method: 'POST',
  path: '/api/requests',
  operationId: 'createRequest',
  summary: 'Request something for the household, or join the request already under way for it',
  description:
    "Asks for a book, an album or a podcast the library lacks, named by a search row's `ref`. The same thing asked for by somebody else is one request, which you join. A show the household holds already is followed at once.",
  responseDescription: 'The request, made, joined, or already in the library.',
  response: RequestView,
  access: 'member',
  body: CreateRequestBody,
  errors: ['use_keep', 'medium_unavailable', 'album_unknown', 'too_many_requests'],
} as const satisfies Route;

export const keepSong = {
  method: 'POST',
  path: '/api/keep',
  operationId: 'keepSong',
  summary: 'Keep a song from YouTube Music in the library, or join the keep already under way',
  description:
    'The song is named by the ref a search, a list or a queue has it by, `ytmusic:…`; any other is `not_found`.',
  responseDescription: 'The song request, made, joined, or already in the library.',
  response: RequestView,
  access: 'member',
  body: KeepBody,
  errors: ['not_found', 'medium_unavailable', 'too_many_requests'],
} as const satisfies Route;

export const listRequests = {
  method: 'GET',
  path: '/api/requests',
  operationId: 'listRequests',
  summary: "The signed-in person's requests under way",
  responseDescription:
    'Requests under way, those waiting for a choice of release, and the shows being subscribed to. They move on about every 30 seconds, so ask no more often. A request leaves the lists once it is done or cancelled, and `GET /api/requests/{id}` then says which.',
  response: RequestList,
  access: 'member',
  errors: [],
} as const satisfies Route;

export const getRequest = {
  method: 'GET',
  path: '/api/requests/{id}',
  operationId: 'getRequest',
  summary: "One of the signed-in person's requests",
  description:
    'Of one that has left the lists it says how it ended: `inLibrary`, with the `item` it became, once it is done; and `not_found` when the person cancelled it, or when it turned out to be for the same thing as another request, which is then in the lists in its place.',
  responseDescription: 'The request.',
  response: RequestView,
  access: 'member',
  params: RequestParams,
  errors: ['not_found'],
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
  errors: ['not_found', 'medium_unavailable', 'not_failed'],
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
  errors: ['not_found', 'in_library', 'past_cancel'],
} as const satisfies Route;

export const chooseRelease = {
  method: 'POST',
  path: '/api/requests/{id}/choose',
  operationId: 'chooseRelease',
  summary: 'Take one of the candidates a request offers',
  responseDescription: 'The request, queued with that release.',
  response: RequestView,
  access: 'member',
  params: RequestParams,
  body: ChooseReleaseBody,
  errors: ['not_found', 'medium_unavailable', 'not_offered'],
} as const satisfies Route;

export const listSessions = {
  method: 'GET',
  path: '/api/sessions',
  operationId: 'listSessions',
  summary: "The signed-in person's listening sessions, one per device",
  responseDescription: 'Each device with a session, which one is asking, and what each plays.',
  response: ListeningSessionList,
  access: 'member',
  errors: [],
} as const satisfies Route;

export const getSession = {
  method: 'GET',
  path: '/api/sessions/this',
  operationId: 'getSession',
  summary: "This device's session: both queues as the queue page shows them, and what plays next",
  description: 'A device always has a session, an empty one at first. Reading it changes nothing.',
  responseDescription:
    'The session. Where the person is in what a queue is on is the newest place known of them, from any of their devices.',
  response: SessionView,
  access: 'member',
  errors: [],
} as const satisfies Route;

export const sendCommands = {
  method: 'POST',
  path: '/api/sessions/this/commands',
  operationId: 'sendCommands',
  summary: "Change this device's session: every change to a queue, live or made offline, in order",
  description:
    'The one way to change a queue. Each command applies as of the time it happened, so a player that was offline sends all it did, in order. A command that cannot apply is dropped, and the others apply; a refusal applies none.',
  responseDescription:
    'The session after them, as `GET /api/sessions/this` answers it, and what became of each.',
  response: CommandsAnswer,
  access: 'member',
  body: CommandsBody,
  errors: ['stale_revision', 'other_person'],
} as const satisfies Route;

export const getSettings = {
  method: 'GET',
  path: '/api/settings',
  operationId: 'getSettings',
  summary: "The signed-in person's settings, the same on every device of theirs",
  responseDescription: 'Every setting, a default for each one never changed.',
  response: Settings,
  access: 'member',
  errors: [],
} as const satisfies Route;

export const getSpeeds = {
  method: 'GET',
  path: '/api/speeds',
  operationId: 'getSpeeds',
  summary: 'How fast you play each book and podcast',
  description:
    'For a list that shows how long an episode takes at your speed. What plays says its own, in `speed`, and the command `speed` changes it.',
  responseDescription: 'Those you chose a speed for; empty when there are none.',
  response: Speeds,
  access: 'member',
  errors: [],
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
  errors: [],
} as const satisfies Route;

export const getYoutubeAccount = {
  method: 'GET',
  path: '/api/settings/youtube-account',
  operationId: 'getYoutubeAccount',
  summary: "Whether the signed-in person's YouTube account is connected, and when it last synced",
  responseDescription: 'Its state; nothing of the sign-in itself is ever answered.',
  response: YoutubeAccount,
  access: 'member',
  errors: [],
} as const satisfies Route;

export const putYoutubeAccount = {
  method: 'PUT',
  path: '/api/settings/youtube-account',
  operationId: 'putYoutubeAccount',
  summary: "Connect the signed-in person's YouTube account, or connect it again",
  description: 'YouTube is asked whether it takes the sign-in before it is kept.',
  responseDescription: 'The account, connected.',
  response: YoutubeAccount,
  access: 'member',
  body: YoutubeAccountBody,
  errors: [
    'no_youtube_cookies',
    'youtube_signed_out',
    'upstream_failed',
    'streaming_unavailable',
    'youtube_resting',
  ],
} as const satisfies Route;

export const deleteYoutubeAccount = {
  method: 'DELETE',
  path: '/api/settings/youtube-account',
  operationId: 'deleteYoutubeAccount',
  summary: "Disconnect the signed-in person's YouTube account",
  responseDescription: 'The sign-in and what was last seen of each video are gone; places stay.',
  response: YoutubeAccount,
  access: 'member',
  errors: [],
} as const satisfies Route;

export const listLibrary = {
  method: 'GET',
  path: '/api/library/{medium}',
  operationId: 'listLibrary',
  summary: "The signed-in person's books, podcast shows or albums",
  responseDescription:
    'Theirs are those they asked for, added, follow or have played; with their setting `showEveryonesLibrary` on, all the household holds.',
  response: LibraryList,
  access: 'member',
  params: LibraryParams,
  query: LibraryQuery,
  errors: [],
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
  errors: [],
} as const satisfies Route;

export const getFeed = {
  method: 'GET',
  path: '/api/feed',
  operationId: 'getFeed',
  summary: 'What to go on with: the next of what the person listened to lately',
  responseDescription:
    'Up next, then their second most recent book and show: each card is what plays next of something they listened to, and only what the household holds. Someone with no Audiobookshelf account, where the household has none to play through either, gets no shelves.',
  response: Feed,
  access: 'member',
  errors: ['upstream_failed'],
} as const satisfies Route;

export const getFeedHome = {
  method: 'GET',
  path: '/api/feed/home',
  operationId: 'getFeedHome',
  summary: 'What the person played last and most, and what they left',
  responseDescription:
    'For albums, books and podcasts apart, the one played last and the one played most in the last month; and those of each kind once played much or begun, and since left.',
  response: Home,
  access: 'member',
  errors: ['upstream_failed'],
} as const satisfies Route;

export const getFeedShelves = {
  method: 'GET',
  path: '/api/feed/shelves',
  operationId: 'getFeedShelves',
  summary: 'What the person might like, most of it from outside the library',
  description:
    'A job gathers the cards from what the person listened to, and there are none until it has run. This asks no other service and answers fast.',
  responseDescription:
    'Shelves of songs, albums, books and shows from outside the library, each card with what it is suggested for; books to feature, some of them the library’s own; and the order of the rows of a home page.',
  response: Browse,
  access: 'member',
  errors: [],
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
  errors: [],
} as const satisfies Route;

export const getArtists = {
  method: 'GET',
  path: '/api/library/artists',
  operationId: 'getArtists',
  summary: 'The library\u2019s artists that have a picture',
  responseDescription: 'Each artist of the music library that has a picture, by name.',
  response: ArtistPictures,
  access: 'member',
  errors: ['upstream_failed'],
} as const satisfies Route;

export const getItem = {
  method: 'GET',
  path: '/api/items/{ref}',
  operationId: 'getItem',
  summary: 'One book, show, episode or album the signed-in person may open',
  description:
    'A book has its chapters, a show its episodes, an album its tracks, and an episode its show and notes. A song has no page: `not_found`, as is an artist, an author or a series, which Search names by a ref.',
  responseDescription: 'The page: a header every kind has, then what its kind has.',
  response: ItemDetail,
  access: 'member',
  params: ItemParams,
  query: ItemQuery,
  errors: ['not_found', 'upstream_failed'],
} as const satisfies Route;

export const getFeedNew = {
  method: 'GET',
  path: '/api/feed/new',
  operationId: 'getFeedNew',
  summary: 'The new episodes to notify you of',
  description:
    'Of the podcasts you follow, YouTube channels included: those out within the last 7 days, and since you followed the podcast, that you have neither begun nor played. An episode stays in the answer for as long, so keep which ones you have told of. Asking once an hour is enough, as new episodes are looked for hourly.',
  responseDescription: 'The episodes, the newest first; empty when there are none.',
  response: NewEpisodes,
  access: 'member',
  errors: ['upstream_failed'],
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
  errors: ['not_found', 'upstream_failed'],
} as const satisfies Route;

export const sortShow = {
  method: 'PUT',
  path: '/api/items/{ref}/sort',
  operationId: 'sortShow',
  summary: "Choose the order of a show's episodes, for yourself on every device",
  description:
    "The show's page lists its episodes in this order, and an episode played from now on is followed by those below it there; with the newest first, one that comes out later goes before them. A listen under way keeps its order until Play on the page turns it. Autoplay and Up next start from the top once nothing else of the show is left to go on with.",
  responseDescription: 'The order is kept.',
  body: SortBody,
  response: Ok,
  access: 'member',
  params: ItemParams,
  errors: ['not_found'],
} as const satisfies Route;

export const followShow = {
  method: 'PUT',
  path: '/api/subscriptions/{ref}',
  operationId: 'followShow',
  summary: 'Follow a show the household holds: it joins your library and The Digest',
  description: 'For a show the household lacks, `POST /api/requests` asks for it, and follows it.',
  responseDescription: 'You follow the show.',
  response: Ok,
  access: 'member',
  params: ItemParams,
  errors: ['not_found'],
} as const satisfies Route;

export const unfollowShow = {
  method: 'DELETE',
  path: '/api/subscriptions/{ref}',
  operationId: 'unfollowShow',
  summary: 'Unfollow a show: it leaves your library and your digests, for you alone',
  description:
    'It stays in the household for everyone else. When nobody follows it any more, it is deleted from Audiobookshelf a day later with its files, unless somebody follows it again by then.',
  responseDescription: 'You no longer follow the show.',
  response: Ok,
  access: 'member',
  params: ItemParams,
  errors: ['not_found'],
} as const satisfies Route;

export const markPlayed = {
  method: 'PUT',
  path: '/api/played/{ref}',
  operationId: 'markPlayed',
  summary: 'Mark an episode played',
  description:
    'On your Audiobookshelf too, where your account reaches the episode. An open play of it, on any of your devices, is closed first. Anything but an episode is `not_found`, a book too.',
  responseDescription: 'You have finished the episode.',
  response: Ok,
  access: 'member',
  params: ItemParams,
  errors: ['not_found', 'upstream_failed'],
} as const satisfies Route;

export const markUnplayed = {
  method: 'DELETE',
  path: '/api/played/{ref}',
  operationId: 'markUnplayed',
  summary: 'Mark an episode unplayed',
  description:
    'On your Audiobookshelf too, where your account reaches the episode. An open play of it, on any of your devices, is closed first.',
  responseDescription: 'You have never finished the episode, and are at its start.',
  response: Ok,
  access: 'member',
  params: ItemParams,
  errors: ['not_found', 'upstream_failed'],
} as const satisfies Route;

export const mediaArt = {
  method: 'GET',
  path: '/api/media/{ref}/art',
  operationId: 'getMediaArt',
  summary: "An item's art",
  description: 'A client takes this address from an `art` field, and adds `size`.',
  responseDescription: 'The image, at the size asked for, or as stored.',
  response: ImageBytes,
  access: 'member',
  params: ItemParams,
  query: ArtQuery,
  stream: 'image',
  errors: ['not_found', 'upstream_failed'],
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
  errors: [],
} as const satisfies Route;

export const getSearch = {
  method: 'GET',
  path: '/api/search',
  operationId: 'getSearch',
  summary: 'Search the library and what is outside it',
  description:
    "Without `from` it asks every source at once and waits for the slowest. A client that shows each part as it comes asks once for each `from` it wants. A source that fails is named in `missing`, and never fails the search. The search is kept among the person's recent ones.",
  responseDescription: 'What each source found, best first. A list not asked for is empty.',
  response: SearchResults,
  access: 'member',
  query: SearchQuery,
  errors: [],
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
  errors: ['not_found'],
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
  errors: ['not_found', 'upstream_unavailable'],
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
  errors: ['catalogue_busy'],
} as const satisfies Route;

export const getSearchShow = {
  method: 'GET',
  path: '/api/search/shows',
  operationId: 'getSearchShow',
  summary: 'A podcast or YouTube channel a search found, to look at before following it',
  responseDescription: 'Its row, what it says of itself and its newest episodes.',
  response: SearchShowPage,
  access: 'member',
  query: SearchShowPageQuery,
  errors: ['one_address', 'not_an_address', 'not_found', 'upstream_unavailable', 'youtube_resting'],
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
  errors: ['not_found', 'upstream_failed'],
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
  errors: ['not_found', 'upstream_failed'],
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
  errors: ['not_found'],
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
  errors: ['not_found'],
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
  errors: ['not_found'],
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
  errors: ['not_found'],
} as const satisfies Route;

export const getLyrics = {
  method: 'GET',
  path: '/api/lyrics/{ref}',
  operationId: 'getLyrics',
  summary: "One track's lyrics, for a signed-in person who may open its album",
  description:
    'Only a track of the library, `jellyfin:…`, has lyrics; any other ref is `not_found`. A track nobody has lyrics for answers `status` `none`.',
  responseDescription:
    "Jellyfin's own synced lines, else LRCLIB's, else plain lines, an instrumental or none, kept once found.",
  response: Lyrics,
  access: 'member',
  params: ItemParams,
  errors: ['not_found', 'upstream_failed'],
} as const satisfies Route;

export const getSkips = {
  method: 'GET',
  path: '/api/skips/{ref}',
  operationId: 'getSkips',
  summary: 'The parts of an episode a player passes over, by itself or with a button',
  description:
    'Ask as the episode begins, and let nothing wait for it: when it fails, the episode plays whole. It fails too while a podcast’s file is still searched for adverts, and can be asked again in half a minute. Any item that is no episode has none.',
  responseDescription:
    'The kinds of part your settings skip or ask about: as SponsorBlock has them now, or the adverts in a podcast’s file.',
  response: Skips,
  access: 'member',
  params: ItemParams,
  errors: ['not_found', 'upstream_failed'],
} as const satisfies Route;

export const getAhead = {
  method: 'GET',
  path: '/api/downloads',
  operationId: 'getAhead',
  summary: "What this device's spoken queue plays next, to keep before it does",
  description:
    "The book or episode it is on, unless that is finished, then those queued, then autoplay's picks, each once, whichever queue the controls drive. Ask again when the spoken queue changed, some seconds later, as the picks are worked out after the change.",
  responseDescription: 'At most four, in the order they play.',
  response: Ahead,
  access: 'member',
  errors: [],
} as const satisfies Route;

export const getDownload = {
  method: 'GET',
  path: '/api/downloads/{ref}',
  operationId: 'getDownload',
  summary: 'What a device needs to keep a book or an episode and play it offline',
  description:
    'It opens no play, so what the device plays goes on. A player asks it too for what a session leaves out of a book it is on: all the chapters and files. Anything but a book or an episode is `not_found`.',
  responseDescription: 'Its files, its chapters and where the person is in it.',
  response: Download,
  access: 'member',
  params: ItemParams,
  errors: ['not_found', 'unsupported_format', 'upstream_failed'],
} as const satisfies Route;

export const listLists = {
  method: 'GET',
  path: '/api/lists',
  operationId: 'listLists',
  summary: "The signed-in person's lists",
  responseDescription:
    'The Digest first, then In Progress, both made on the first ask, then the others, oldest first.',
  response: ListSummaryList,
  access: 'member',
  errors: ['upstream_failed'],
} as const satisfies Route;

export const createList = {
  method: 'POST',
  path: '/api/lists',
  operationId: 'createList',
  summary: 'Make a listening list, a podcast playlist, a mix or a custom digest',
  description:
    'Any list but a digest starts empty. `not_found` is for a show named that is not indexed or not yours to open.',
  responseDescription: 'The list made.',
  response: ListDetail,
  access: 'member',
  body: CreateListBody,
  errors: ['wrong_kind', 'list_full', 'not_found', 'upstream_failed'],
} as const satisfies Route;

export const getList = {
  method: 'GET',
  path: '/api/lists/{id}',
  operationId: 'getList',
  summary: "One of the signed-in person's lists, with its entries as they stand now",
  responseDescription:
    "Its summary, a digest's shows, and its entries: a digest's shows with something new, a playlist's unplayed ones, a listening list's with finished ones crossed off, and a mix's titles, each with what it plays next.",
  response: ListDetail,
  access: 'member',
  params: ListParams,
  errors: ['not_found', 'upstream_failed'],
} as const satisfies Route;

export const updateList = {
  method: 'PATCH',
  path: '/api/lists/{id}',
  operationId: 'updateList',
  summary: "Rename a list, change a digest's order, or choose a custom digest's shows",
  description:
    'A refused change changes nothing. The Digest and In Progress keep their name and shows; only a digest has an order and shows.',
  responseDescription: 'The list as it now is.',
  response: ListDetail,
  access: 'member',
  params: ListParams,
  body: UpdateListBody,
  errors: ['wrong_kind', 'fixed_list', 'list_full', 'not_found', 'upstream_failed'],
} as const satisfies Route;

export const deleteList = {
  method: 'DELETE',
  path: '/api/lists/{id}',
  operationId: 'deleteList',
  summary: "Delete one of the signed-in person's lists",
  description: 'What a queue plays from it stays queued.',
  responseDescription: 'The list is gone.',
  response: Ok,
  access: 'member',
  params: ListParams,
  errors: ['fixed_list', 'not_found', 'upstream_failed'],
} as const satisfies Route;

export const addListItem = {
  method: 'POST',
  path: '/api/lists/{id}/items',
  operationId: 'addListItem',
  summary: 'Add an entry to the end of a list',
  description:
    'A listening list and a mix take books and shows, a playlist episodes, and a music list songs. A digest takes none. An entry already on the list stays where it is.',
  responseDescription: 'The list as it now is.',
  response: ListDetail,
  access: 'member',
  params: ListParams,
  body: AddListItemBody,
  errors: ['wrong_kind', 'fixed_list', 'list_full', 'not_found', 'upstream_failed'],
} as const satisfies Route;

export const setListItems = {
  method: 'PUT',
  path: '/api/lists/{id}/items',
  operationId: 'setListItems',
  summary: 'Set the entries of a list, whole and in order',
  description:
    'This is how entries are reordered and removed. Of a mix or a music list, entries that `GET` left out, as those the library no longer holds, are kept, last.',
  responseDescription: 'The list as it now is.',
  response: ListDetail,
  access: 'member',
  params: ListParams,
  body: PutListItemsBody,
  errors: ['wrong_kind', 'fixed_list', 'list_full', 'not_found', 'importing', 'upstream_failed'],
} as const satisfies Route;

export const importList = {
  method: 'POST',
  path: '/api/lists/import',
  operationId: 'importList',
  summary: 'Import a public Spotify playlist as a music list of yours, in its order',
  description:
    "The list is made at once, with the playlist's name and its import `reading`. Its songs fill in, in Spotify's order, as each is found in your library or else on YouTube Music; read the list again to see how far it is. One import runs at a time. Importing a playlist you imported before replaces that list's songs, keeping its id and name.",
  responseDescription: 'The list made, or the one from before.',
  response: ListDetail,
  access: 'member',
  body: ImportListBody,
  errors: [
    'not_a_spotify_playlist',
    'playlist_not_found',
    'importing',
    'medium_unavailable',
    'upstream_failed',
    'spotify_unavailable',
  ],
} as const satisfies Route;

export const importSpotifyFile = {
  method: 'POST',
  path: '/api/lists/import/spotify-file',
  operationId: 'importSpotifyFile',
  summary: "Import the playlists of Spotify's account data export as music lists of yours",
  description:
    "One list is made for each playlist that holds a track. Their songs fill in as an imported link's do; the import of one stops as `medium_unavailable` at the first song your library lacks while YouTube Music streaming is off. A file never changes a list: a playlist imported from a file before is skipped, and one that changed since is a new list. The body may be up to 8 MiB.",
  responseDescription:
    "The lists made, in the file's order, and the playlists skipped, each with why.",
  response: SpotifyFileImport,
  access: 'member',
  body: ImportSpotifyFileBody,
  errors: ['medium_unavailable', 'upstream_failed'],
} as const satisfies Route;

export const reimportList = {
  method: 'POST',
  path: '/api/lists/{id}/import',
  operationId: 'reimportList',
  summary: 'Import a list again from its Spotify playlist',
  description:
    "Its songs become the playlist's as it is now, in its order, then those you added; it keeps its id and name. A stopped import goes on from where it stopped instead, one from a file by the entries it came with. `not_found` is also for a list never imported.",
  responseDescription: 'The list, its import `reading` again.',
  response: ListDetail,
  access: 'member',
  params: ListParams,
  errors: ['not_found', 'importing', 'imported_from_file', 'medium_unavailable', 'upstream_failed'],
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
  getAhead,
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
  getSpeeds,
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
  getFeedNew,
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
  getSearchShow,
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
  importList,
  importSpotifyFile,
  reimportList,
];
