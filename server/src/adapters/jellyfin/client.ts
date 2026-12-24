/**
 * The Jellyfin client: the calls the recorder records, the index reads and playing makes, and the
 * lookups that find their ids. Every request carries the
 * `MediaBrowser` authorization header (see `auth.ts`) with the API key as `Token`, and never
 * reads the environment: `new JellyfinClient({ baseUrl, token, fetch })`.
 */
import { type z, type ZodType } from 'zod';
import { AdapterError, type FetchLike, requestJson } from '../http/fetch.js';
import {
  fileHeadersSchema,
  type ImageHeaders,
  imageHeadersSchema,
  openStream,
  type UpstreamFile,
} from '../stream.js';
import { buildAuthorizationHeader, type JellyfinDeviceInfo } from './auth.js';
import { inDiscs } from './discs.js';
import {
  baseItemDtoSchema,
  baseItemQueryResultSchema,
  type FolderItem,
  folderItemsSchema,
  type IndexItem,
  type IndexQueryResult,
  indexQueryResultSchema,
  type JellyfinLyrics,
  jellyfinLyricsSchema,
  noContentSchema,
  type PlayableItem,
  playableItemSchema,
  playableQueryResultSchema,
  playedTracksSchema,
  publicSystemInfoSchema,
  type UserItemData,
  userItemDataSchema,
  userListSchema,
  virtualFoldersSchema,
} from './schemas.js';

/** A track a person has played: how often, and when last, in milliseconds since the epoch. */
export interface PlayedTrack {
  id: string;
  albumId: string | null;
  plays: number;
  playedAt: number | null;
}

/** The music library a song is kept in: its id, and the folders it reads on Jellyfin's host. */
export interface MusicLibrary {
  id: string;
  locations: string[];
}

/** What `setUserData` writes of a person's state on an item. */
export type UserDataChange = Pick<
  UserItemData,
  'PlaybackPositionTicks' | 'PlayCount' | 'Played' | 'IsFavorite' | 'LastPlayedDate'
>;

/** How many tracks autoplay's radio asks Instant Mix for, and the recording records. */
export const INSTANT_MIX_LIMIT = 20;

/** Jellyfin counts time in 100 ns ticks. */
export const TICKS_PER_SECOND = 10_000_000;

/**
 * A lyrics answer larger than this is refused rather than read: a long song's lines with a cue
 * per word stay well under it.
 */
export const JELLYFIN_LYRICS_MAX_BYTES = 1024 * 1024;

/** One report of a track playing: where it is, in seconds, and whether it is paused. */
export interface PlaybackReport {
  itemId: string;
  position: number;
  paused: boolean;
  /** The play this report belongs to; Jellyfin ties a start, its progress and its stop by it. */
  playSessionId: string;
}

export interface JellyfinClientOptions {
  baseUrl: string;
  token: string;
  fetch: FetchLike;
  device?: JellyfinDeviceInfo;
  /** The token is the API key, with no user behind it: `getPlayable` asks by id, as it needs none. */
  serverKey?: boolean;
}

const SERVER_DEVICE: JellyfinDeviceInfo = {
  client: 'Auralis',
  device: 'Auralis server',
  deviceId: 'auralis-server',
  version: '0.0.0',
};

type BaseItemDto = z.infer<typeof baseItemDtoSchema>;

/** The fields the index reads beyond the defaults: external ids, genres and the change tag. */
const INDEX_FIELDS = 'ProviderIds,Genres,Etag';

/** The order played tracks page in: album, then disc and track, then name and when added. */
const PLAYED_ORDER = 'Album,ParentIndexNumber,IndexNumber,SortName,DateCreated';

export class JellyfinClient {
  private readonly device: JellyfinDeviceInfo;

  constructor(private readonly opts: JellyfinClientOptions) {
    this.device = opts.device ?? SERVER_DEVICE;
  }

  private url(path: string, query: Record<string, string> = {}): string {
    const base = this.opts.baseUrl.endsWith('/') ? this.opts.baseUrl : `${this.opts.baseUrl}/`;
    const url = new URL(path, base);
    for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
    return url.toString();
  }

  private get<T>(
    path: string,
    schema: ZodType<T>,
    query?: Record<string, string>,
    token = true,
    maxBytes?: number,
  ) {
    const authorization = buildAuthorizationHeader(
      this.device,
      token ? this.opts.token : undefined,
    );
    return requestJson(
      this.opts.fetch,
      this.url(path, query),
      { headers: { authorization }, ...(maxBytes === undefined ? {} : { maxBytes }) },
      schema,
    );
  }

  private post<T>(path: string, json: unknown, schema: ZodType<T>) {
    const authorization = buildAuthorizationHeader(this.device, this.opts.token);
    return requestJson(
      this.opts.fetch,
      this.url(path),
      { method: 'POST', headers: { authorization }, json },
      schema,
    );
  }

  /** The server's version, from the unauthenticated `GET /System/Info/Public`. */
  async getServerVersion(): Promise<string> {
    return (await this.get('System/Info/Public', publicSystemInfoSchema, undefined, false)).Version;
  }

  /** The top-level libraries: `GET /Library/MediaFolders`. */
  async getLibraries(): Promise<BaseItemDto[]> {
    return (await this.get('Library/MediaFolders', baseItemQueryResultSchema)).Items;
  }

  /**
   * One page of albums, from every library or from the one `parentId` names, oldest added first,
   * so a new album lands on the last page. `Etag` moves when Jellyfin saves the album again,
   * which is what the index compares.
   */
  getAlbums(page: {
    limit: number;
    startIndex: number;
    parentId?: string;
  }): Promise<IndexQueryResult> {
    return this.get('Items', indexQueryResultSchema, {
      ...(page.parentId === undefined ? {} : { ParentId: page.parentId }),
      IncludeItemTypes: 'MusicAlbum',
      Recursive: 'true',
      SortBy: 'DateCreated,SortName',
      SortOrder: 'Ascending',
      StartIndex: String(page.startIndex),
      Limit: String(page.limit),
      Fields: INDEX_FIELDS,
    });
  }

  /** How many albums and songs there are in one library, or under anything else. */
  async musicTotals(parentId: string): Promise<{ albums: number; songs: number }> {
    const count = async (type: string) => {
      const query = { ParentId: parentId, Recursive: 'true', IncludeItemTypes: type, Limit: '1' };
      return (await this.get('Items', indexQueryResultSchema, query)).TotalRecordCount;
    };
    return { albums: await count('MusicAlbum'), songs: await count('Audio') };
  }

  /**
   * One album by id, or undefined when Jellyfin no longer has it: `GET /Items?Ids=` answers an
   * empty list for an unknown id (recorded), and needs no user, unlike `GET /Items/{id}`.
   */
  async findAlbum(albumId: string): Promise<IndexItem | undefined> {
    const query = {
      Ids: albumId,
      IncludeItemTypes: 'MusicAlbum',
      Recursive: 'true',
      Fields: INDEX_FIELDS,
    };
    return (await this.get('Items', indexQueryResultSchema, query)).Items[0];
  }

  /**
   * The libraries the token's own user may see, with those they hid from their home screen:
   * `GET /UserViews?includeHidden=true`. A view's `Id` is its library's `Library/MediaFolders` id
   * (recorded).
   */
  async getUserViews(): Promise<BaseItemDto[]> {
    const query = { includeHidden: 'true' };
    return (await this.get('UserViews', baseItemQueryResultSchema, query)).Items;
  }

  /**
   * One page of the tracks the token's own user has played, with each one's album, and how many
   * there are in all: `GET /Items`, in album and track order so pages hold still and two tracks
   * that tie sit in one album, which is all a read wants of them. Jellyfin takes `Id` in `SortBy`
   * with a 200 and ignores it (checked live), so nothing here can sort on it.
   */
  async getPlayedTracks(page: {
    limit: number;
    startIndex: number;
  }): Promise<{ tracks: PlayedTrack[]; total: number }> {
    const answer = await this.get('Items', playedTracksSchema, {
      Recursive: 'true',
      IncludeItemTypes: 'Audio',
      Filters: 'IsPlayed',
      SortBy: PLAYED_ORDER,
      Fields: 'AlbumId',
      StartIndex: String(page.startIndex),
      Limit: String(page.limit),
    });
    return {
      tracks: answer.Items.map(({ Id, AlbumId, UserData }) => ({
        id: Id,
        albumId: AlbumId ?? null,
        plays: UserData?.PlayCount ?? 1,
        playedAt: UserData?.LastPlayedDate ? Date.parse(UserData.LastPlayedDate) : null,
      })),
      total: answer.TotalRecordCount,
    };
  }

  /** The artists who have a picture, `GET /Artists`. */
  async artistsPictured(): Promise<{ id: string; name: string }[]> {
    const answer = await this.get('Artists', indexQueryResultSchema, {
      Recursive: 'true',
      IncludeItemTypes: 'Audio,MusicAlbum',
      EnableImageTypes: 'Primary',
    });
    return answer.Items.flatMap(({ Id, Name, ImageTags }) =>
      ImageTags?.['Primary'] === undefined || !Name ? [] : [{ id: Id, name: Name }],
    );
  }

  /** Every track of one album, those in a disc's own folder included, in disc and track order. */
  async getAlbumTracks(albumId: string): Promise<IndexItem[]> {
    const query = {
      ParentId: albumId,
      Recursive: 'true',
      IncludeItemTypes: 'Audio',
      SortBy: 'ParentIndexNumber,IndexNumber,SortName',
      Fields: `${INDEX_FIELDS},Path`,
    };
    return inDiscs(albumId, (await this.get('Items', indexQueryResultSchema, query)).Items);
  }

  /**
   * Jellyfin's Instant Mix for one track: up to `limit` similar tracks from the person's own
   * library, `GET /Items/{id}/InstantMix`, with the index's fields.
   */
  async getInstantMix(itemId: string, limit: number): Promise<IndexItem[]> {
    const query = { Limit: String(limit), Fields: INDEX_FIELDS };
    const path = `Items/${encodeURIComponent(itemId)}/InstantMix`;
    return (await this.get(path, indexQueryResultSchema, query)).Items;
  }

  /**
   * The one music library, from `GET /Library/VirtualFolders`; null when there is none or more
   * than one, as a kept song would have no one place to go.
   */
  async musicLibrary(): Promise<MusicLibrary | null> {
    const folders = await this.get('Library/VirtualFolders', virtualFoldersSchema);
    const music = folders.filter((folder) => folder.CollectionType === 'music');
    if (music.length !== 1) return null;
    return { id: music[0]!.ItemId, locations: music[0]!.Locations };
  }

  /**
   * Tells Jellyfin files were made at `paths`, as its host sees them, in one
   * `POST /Library/Media/Updated`: the report a path's watcher makes. Jellyfin refreshes what holds
   * each path after its monitor's delay, and never scans the whole library for it.
   */
  reportCreated(paths: readonly string[]): Promise<void> {
    return this.reportUpdated(paths, 'Created');
  }

  /**
   * Tells Jellyfin files and folders at `paths` were deleted, in one `POST /Library/Media/Updated`,
   * the route `reportCreated` takes (recorded for `Created`): Jellyfin drops what each path held
   * after its monitor's delay, never scanning the whole library for it.
   */
  reportDeleted(paths: readonly string[]): Promise<void> {
    return this.reportUpdated(paths, 'Deleted');
  }

  private async reportUpdated(paths: readonly string[], type: 'Created' | 'Deleted') {
    const json = { Updates: paths.map((path) => ({ Path: path, UpdateType: type })) };
    await this.post('Library/Media/Updated', json, noContentSchema);
  }

  /**
   * What one folder holds, each item with its path on Jellyfin's host: `GET /Items?ParentId=`, not
   * recursive. The music library's own id lists its artists' folders, an artist's folder its
   * albums, and an album's folder its tracks, each with its album (recorded). Walked a folder at a
   * time, a path is found however many other files arrived beside it.
   */
  async folderItems(parentId: string): Promise<FolderItem[]> {
    const query = { ParentId: parentId, Fields: 'Path' };
    return (await this.get('Items', folderItemsSchema, query)).Items;
  }

  /** The first administrator's id: `GET /Users`, which only an admin token may call. */
  async findAdministratorId(): Promise<string | undefined> {
    const users = await this.get('Users', userListSchema);
    return users.find((u) => u.Policy.IsAdministrator)?.Id;
  }

  /** Every user's id: `GET /Users`, which only an admin token may call. */
  async userIds(): Promise<string[]> {
    return (await this.get('Users', userListSchema)).map((user) => user.Id);
  }

  /**
   * One item: `GET /Items/{id}`. A person's token carries its user; an API key has none, and
   * Jellyfin 10.11 answers 400 unless `userId` names one (checked live).
   */
  getItem(itemId: string, userId?: string): Promise<BaseItemDto> {
    const query = userId === undefined ? undefined : { userId };
    return this.get(`Items/${encodeURIComponent(itemId)}`, baseItemDtoSchema, query);
  }

  /**
   * A track or an album as the token's own user sees it: `GET /Items/{id}`. The API key has no
   * user, and that route answers it 400 (checked live), so it asks `GET /Items?Ids=`, which needs
   * none and answers an empty list for an unknown id (recorded).
   */
  async getPlayable(itemId: string): Promise<PlayableItem> {
    if (this.opts.serverKey !== true) {
      return this.get(`Items/${encodeURIComponent(itemId)}`, playableItemSchema);
    }
    const query = { Ids: itemId, Fields: 'MediaStreams' };
    const [item] = (await this.get('Items', playableQueryResultSchema, query)).Items;
    if (item === undefined) throw new AdapterError('status', 'GET Items', 'no such item', 404);
    return item;
  }

  /** An album's tracks as the token's own user sees them, in disc and track order. */
  async getAlbumPlayables(albumId: string): Promise<PlayableItem[]> {
    const query = {
      ParentId: albumId,
      Recursive: 'true',
      IncludeItemTypes: 'Audio',
      SortBy: 'ParentIndexNumber,IndexNumber,SortName',
      Fields: 'MediaStreams,Path',
    };
    return inDiscs(albumId, (await this.get('Items', playableQueryResultSchema, query)).Items);
  }

  /**
   * Tells Jellyfin a track started playing: `POST /Sessions/Playing`. Jellyfin times the play
   * itself from the start, progress and stop it is sent; it takes no listening time.
   */
  async reportStart(report: PlaybackReport): Promise<void> {
    await this.post('Sessions/Playing', playbackInfo(report), noContentSchema);
  }

  /** Where the track is, and whether it is paused: `POST /Sessions/Playing/Progress`. */
  async reportProgress(report: PlaybackReport): Promise<void> {
    await this.post('Sessions/Playing/Progress', playbackInfo(report), noContentSchema);
  }

  /**
   * The play ended at `position`: `POST /Sessions/Playing/Stopped`. Jellyfin counts a music track
   * played at its start and keeps no resume point for it, wherever it stopped (recorded).
   */
  async reportStopped(report: Omit<PlaybackReport, 'paused'>): Promise<void> {
    const json = {
      ItemId: report.itemId,
      PositionTicks: Math.round(report.position * TICKS_PER_SECOND),
      PlaySessionId: report.playSessionId,
    };
    await this.post('Sessions/Playing/Stopped', json, noContentSchema);
  }

  /**
   * A track's lyrics, from its lyrics file: `GET /Audio/{id}/Lyrics`. Null when Jellyfin has none
   * for it, which it answers 404 (checked live). The API key needs no user here.
   */
  async getLyrics(itemId: string): Promise<JellyfinLyrics | null> {
    try {
      return await this.get(
        `Audio/${encodeURIComponent(itemId)}/Lyrics`,
        jellyfinLyricsSchema,
        undefined,
        true,
        JELLYFIN_LYRICS_MAX_BYTES,
      );
    } catch (error) {
      if (error instanceof AdapterError && error.kind === 'status' && error.status === 404) {
        return null;
      }
      throw error;
    }
  }

  /** The token's own user's state on one item: `GET /UserItems/{id}/UserData`. */
  getUserData(itemId: string): Promise<UserItemData> {
    return this.get(`UserItems/${encodeURIComponent(itemId)}/UserData`, userItemDataSchema);
  }

  /**
   * Sets the token's own user's state on one item: `POST /UserItems/{id}/UserData`, which answers
   * the state as saved. The progress recorder's revert sends this body live and reads that answer.
   */
  setUserData(itemId: string, data: UserDataChange): Promise<UserItemData> {
    const json = {
      PlaybackPositionTicks: data.PlaybackPositionTicks,
      PlayCount: data.PlayCount,
      Played: data.Played,
      IsFavorite: data.IsFavorite,
      ...(data.LastPlayedDate == null ? {} : { LastPlayedDate: data.LastPlayedDate }),
    };
    return this.post(`UserItems/${encodeURIComponent(itemId)}/UserData`, json, userItemDataSchema);
  }

  /**
   * A track's own file, untranscoded, passing `range` through: `GET /Audio/{id}/stream?static=true`.
   * Jellyfin serves this route to anyone who has the id (checked live), so a caller first checks
   * the person can see the track with `getPlayable`.
   */
  openAudio(itemId: string, range?: string): Promise<UpstreamFile> {
    const url = this.url(`Audio/${encodeURIComponent(itemId)}/stream`, { static: 'true' });
    const authorization = buildAuthorizationHeader(this.device, this.opts.token);
    return openStream(this.opts.fetch, url, { authorization }, range, fileHeadersSchema);
  }

  /**
   * An item's primary image, as Jellyfin stores it or scaled down to at most `maxWidth` pixels
   * wide: `GET /Items/{id}/Images/Primary`. With no `Accept` asking for another format, Jellyfin
   * answers JPEG (recorded).
   */
  openImage(itemId: string, maxWidth?: number): Promise<UpstreamFile<ImageHeaders>> {
    const query: Record<string, string> =
      maxWidth === undefined ? {} : { maxWidth: String(maxWidth) };
    const url = this.url(`Items/${encodeURIComponent(itemId)}/Images/Primary`, query);
    const authorization = buildAuthorizationHeader(this.device, this.opts.token);
    return openStream(this.opts.fetch, url, { authorization }, undefined, imageHeadersSchema);
  }
}

/** A start or progress report's body: `PlaybackStartInfo` and `PlaybackProgressInfo` share it. */
function playbackInfo(report: PlaybackReport) {
  return {
    ItemId: report.itemId,
    PositionTicks: Math.round(report.position * TICKS_PER_SECOND),
    IsPaused: report.paused,
    PlayMethod: 'DirectPlay',
    PlaySessionId: report.playSessionId,
  };
}
