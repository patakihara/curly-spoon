/**
 * The YouTube Music client: songs by search, and the radio that follows a song, from InnerTube, the
 * service's own API, with no key, cookie or account (checked live). Neither call needs the
 * extractor, so a broken extractor leaves both standing.
 *
 * Only official rows pass: an album's track (`ATV`) or an official video's song (`OMV`), never a
 * user's upload. A bad row is dropped alone, a bad whole answer is no rows, and each is told to
 * `onBad`. A refusal or a network failure is thrown, as every adapter's is.
 *
 * Every answer may carry a visitor id (`responseContext.visitorData`), which YouTube's player asks
 * for before it names a stream: the client keeps the newest in a `Visitor`, in memory only.
 *
 * `new YtMusicClient({ baseUrl, fetch, now, timeoutMs?, onBad?, visitor? })`.
 */
import { inspect } from 'node:util';
import { AdapterError, type FetchLike, requestJson } from '../http/fetch.js';
import {
  radioAnswerSchema,
  radioRowSchema,
  type ResponseContext,
  type Run,
  searchAnswerSchema,
  albumSongSchema,
  browseAnswerSchema,
  headSchema,
  type PageRow,
  pageRowSchema,
  releaseShelfSchema,
  searchRowSchema,
  tileSchema,
} from './schemas.js';

export const YTMUSIC_URL = 'https://music.youtube.com';

/** The search filter that lists songs alone: InnerTube's own opaque value (checked live). */
export const SONGS_FILTER = 'EgWKAQIIAWoKEAkQBRAKEAMQBA==';

/** The filters that list albums (with EPs and singles) and artists alone (checked live). */
export const ALBUMS_FILTER = 'EgWKAQIYAWoKEAkQAxAEEAoQBQ==';
export const ARTISTS_FILTER = 'EgWKAQIgAWoKEAkQAxAEEAoQBQ==';

/** The country asked for: what the server may stream is what its own country gets. */
export const YTMUSIC_COUNTRY = 'FI';

/** An answer larger than this is refused rather than read. A radio of 50 rows is about 600 KB. */
export const YTMUSIC_MAX_BYTES = 4 * 1024 * 1024;

const OFFICIAL_TYPES = {
  MUSIC_VIDEO_TYPE_ATV: 'ATV',
  MUSIC_VIDEO_TYPE_OMV: 'OMV',
} as const;
type OfficialType = (typeof OFFICIAL_TYPES)[keyof typeof OFFICIAL_TYPES];

/** One official song on YouTube Music. Art is the upstream's largest, and never reaches a client. */
export interface YtSong {
  id: string;
  title: string;
  artists: string[];
  album: string | null;
  /** Seconds. */
  duration: number;
  artUrl: string | null;
  type: OfficialType;
}

/** An album, an EP or a single on YouTube Music, by its page there. */
export interface YtAlbum {
  id: string;
  title: string;
  /** Its artists as one line, as the upstream writes them. */
  artist: string;
  year: number | null;
  type: 'album' | 'ep' | 'single';
  artUrl: string | null;
}

export interface YtArtist {
  id: string;
  name: string;
  artUrl: string | null;
}

/** A visitor id's form: base64 and its URL escapes, so it can only ever be one header's value. */
const VISITOR_ID = /^[\w%=-]{8,256}$/;

/**
 * The newest visitor id an InnerTube answer named. It never reaches a log, a file or a client: it
 * prints as a placeholder, and is read only by asking for it by name.
 */
export class Visitor {
  #id: string | null = null;

  /** The id held, or null. For the one header that carries it. */
  get(): string | null {
    return this.#id;
  }

  /** Keeps an answer's id, the newest winning; anything not shaped like one is ignored. */
  keep(id: string | undefined): void {
    if (id !== undefined && VISITOR_ID.test(id)) this.#id = id;
  }

  /** The id held was refused: the next ask gets a fresh one. */
  drop(): void {
    this.#id = null;
  }

  toString(): string {
    return '<visitor>';
  }

  toJSON(): string {
    return '<visitor>';
  }

  [inspect.custom](): string {
    return '<visitor>';
  }
}

export interface YtMusicClientOptions {
  baseUrl: string;
  fetch: FetchLike;
  /** Milliseconds since the epoch: today's date is the client version InnerTube is told. */
  now: () => number;
  /** The whole call's limit; the transport's default when not given. */
  timeoutMs?: number;
  /** Told of each row dropped as malformed, and of an answer not understood at all. */
  onBad?: (what: string) => void;
  /** Where each answer's visitor id is kept. */
  visitor?: Visitor;
}

/** `1.<today>.01.00`, the web player's own form. A year-old date also answers (checked live). */
export function clientVersion(now: number): string {
  const date = new Date(now).toISOString().slice(0, 10).replace(/-/g, '');
  return `1.${date}.01.00`;
}

/** `3:34` or `1:02:33` in seconds; null for anything else. */
function seconds(text: string): number | null {
  if (!/^\d+(?::\d{2}){1,2}$/.test(text)) return null;
  return text.split(':').reduce((sum, part) => sum * 60 + Number(part), 0);
}

/** A byline's parts, as ` • ` divides them. A name may hold a `•` of its own. */
function segments(byline: Run[]): Run[][] {
  const parts: Run[][] = [[]];
  for (const run of byline) {
    if (run.text === ' • ') parts.push([]);
    else parts[parts.length - 1]!.push(run);
  }
  return parts;
}

const pageType = (run: Run) =>
  run.navigationEndpoint?.browseEndpoint?.browseEndpointContextSupportedConfigs
    .browseEndpointContextMusicConfig.pageType;

/**
 * A byline's first part: each run a name, with the `, ` and ` & ` between them taken off. An `&`
 * touching a word belongs to the name, as in `&TEAM`.
 */
function artistsOf(first: Run[]): string[] {
  return first
    .map((run) => run.text.trim())
    .map((text) => (text === '&' ? '' : text))
    .map((text) => text.replace(/^(?:[,\s]|&\s)+|(?:[,\s]|\s&)+$/g, ''))
    .filter((name) => name !== '');
}

function albumOf(parts: Run[][]): string | null {
  return parts.flat().find((run) => pageType(run) === 'MUSIC_PAGE_TYPE_ALBUM')?.text ?? null;
}

function largest(thumbnails: { url: string; width: number }[]): string | null {
  return (
    thumbnails.reduce<{ url: string; width: number } | null>(
      (best, t) => (best === null || t.width > best.width ? t : best),
      null,
    )?.url ?? null
  );
}

const textOf = (runs: Run[]) => runs.map((run) => run.text).join('');

/** The row's official type; null for a user's upload, or a type this client does not know. */
function officialType(musicVideoType: string): OfficialType | null {
  return OFFICIAL_TYPES[musicVideoType as keyof typeof OFFICIAL_TYPES] ?? null;
}

const ALBUM_ID = /^MPREb_[\w-]{5,40}$/;
const ARTIST_ID = /^UC[\w-]{22}$/;

/** Every `name` anywhere in an answer, in its order, as where a page puts its rows moves about. */
function inside(value: unknown, name: string): unknown[] {
  if (typeof value !== 'object' || value === null) return [];
  if (Array.isArray(value)) return value.flatMap((one) => inside(one, name));
  return Object.entries(value).flatMap(([key, one]) => (key === name ? [one] : inside(one, name)));
}

function albumType(word: string): YtAlbum['type'] | null {
  const type = word.trim().toLowerCase();
  return type === 'album' || type === 'ep' || type === 'single' ? type : null;
}

const yearIn = (parts: Run[][]): number | null =>
  parts.map(textOf).flatMap((text) => (/^\d{4}$/.test(text) ? [Number(text)] : []))[0] ?? null;

const rowTitle = (row: PageRow) =>
  textOf(row.flexColumns[0]!.musicResponsiveListItemFlexColumnRenderer.text.runs ?? []);
const byline = (row: PageRow) =>
  row.flexColumns[1]!.musicResponsiveListItemFlexColumnRenderer.text.runs ?? [];
const rowArt = (row: PageRow) =>
  largest(row.thumbnail?.musicThumbnailRenderer.thumbnail.thumbnails ?? []);

export class YtMusicClient {
  constructor(private readonly opts: YtMusicClientOptions) {}

  /** Official songs for `query`, best first. */
  async search(query: string): Promise<YtSong[]> {
    const answer = await this.ask('search', { query, params: SONGS_FILTER }, searchAnswerSchema);
    if (answer === null) return [];
    const sections = answer.contents.tabbedSearchResultsRenderer.tabs.flatMap(
      (tab) => tab.tabRenderer.content.sectionListRenderer.contents,
    );
    if (sections.length > 0 && sections.every((s) => s.musicShelfRenderer === undefined)) {
      this.opts.onBad?.('search: sections came with no shelf of songs');
    }
    const rows = sections.flatMap((section) => section.musicShelfRenderer?.contents ?? []);
    return this.official(rows, (row) => this.searchRow(row));
  }

  /** The radio YouTube Music makes from a song: official songs in order, the song itself left out. */
  async radio(id: string): Promise<YtSong[]> {
    return (await this.queueOf(id)).filter((song) => song.id !== id);
  }

  /** The song of this id as YouTube Music lists it; null for anything but an official song. */
  async songOf(id: string): Promise<YtSong | null> {
    return (await this.queueOf(id)).find((song) => song.id === id) ?? null;
  }

  /** What YouTube Music would play from a song on, itself first: the official songs of it. */
  private async queueOf(id: string): Promise<YtSong[]> {
    const answer = await this.ask(
      'next',
      { videoId: id, playlistId: `RDAMVM${id}`, isAudioOnly: true },
      radioAnswerSchema,
    );
    if (answer === null) return [];
    const panels =
      answer.contents.singleColumnMusicWatchNextResultsRenderer.tabbedRenderer.watchNextTabbedResultsRenderer.tabs.flatMap(
        (tab) => tab.tabRenderer.content?.musicQueueRenderer ?? [],
      );
    if (panels.length === 0) this.opts.onBad?.('next: no tab held the radio panel');
    const rows = panels.flatMap((panel) => panel.content.playlistPanelRenderer.contents);
    return this.official(rows, (row) => this.radioRow(row));
  }

  /** Albums, EPs and singles for `query`, best first. */
  async searchAlbums(query: string): Promise<YtAlbum[]> {
    return (await this.found(query, ALBUMS_FILTER)).flatMap(({ row, id }): YtAlbum[] => {
      const parts = segments(byline(row));
      const type = albumType(textOf(parts[0] ?? []));
      const artist = textOf(parts[1] ?? []).trim();
      if (!ALBUM_ID.test(id) || type === null || artist === '') return [];
      return [{ id, title: rowTitle(row), artist, type, year: yearIn(parts), artUrl: rowArt(row) }];
    });
  }

  /** Artists for `query`, best first. */
  async searchArtists(query: string): Promise<YtArtist[]> {
    return (await this.found(query, ARTISTS_FILTER)).flatMap(({ row, id }): YtArtist[] =>
      ARTIST_ID.test(id) ? [{ id, name: rowTitle(row), artUrl: rowArt(row) }] : [],
    );
  }

  /** An album's page: the album, and its songs in their order. Null when there is no such page. */
  async album(id: string): Promise<{ album: YtAlbum; songs: YtSong[] } | null> {
    const answer = await this.ask('browse', { browseId: id }, browseAnswerSchema);
    if (answer === null) return null;
    const head = headSchema.safeParse(inside(answer, 'musicResponsiveHeaderRenderer')[0]);
    if (!head.success) return null;
    const { title, subtitle, straplineTextOne, thumbnail } = head.data;
    const parts = segments(subtitle.runs);
    const artist = textOf(straplineTextOne?.runs ?? []).trim();
    const album: YtAlbum = {
      id,
      title: textOf(title.runs),
      artist,
      year: yearIn(parts),
      type: albumType(textOf(parts[0] ?? [])) ?? 'album',
      artUrl: largest(thumbnail?.musicThumbnailRenderer.thumbnail.thumbnails ?? []),
    };
    const by = artistsOf(straplineTextOne?.runs ?? []);
    const shelf = inside(answer, 'musicShelfRenderer')[0];
    const songs = inside(shelf, 'musicResponsiveListItemRenderer').flatMap((raw): YtSong[] => {
      const row = albumSongSchema.safeParse(raw);
      if (!row.success) return [];
      const [name, credit] = row.data.flexColumns;
      const runs = name!.musicResponsiveListItemFlexColumnRenderer.text.runs ?? [];
      const type = officialType(
        runs[0]?.navigationEndpoint?.watchEndpoint?.watchEndpointMusicSupportedConfigs
          .watchEndpointMusicConfig.musicVideoType ?? '',
      );
      const own = artistsOf(credit?.musicResponsiveListItemFlexColumnRenderer.text.runs ?? []);
      const duration = seconds(
        textOf(
          row.data.fixedColumns[0]?.musicResponsiveListItemFixedColumnRenderer.text.runs ?? [],
        ),
      );
      const artists = own.length > 0 ? own : by;
      if (type === null || duration === null || artists.length === 0) return [];
      const { videoId } = row.data.playlistItemData;
      const { title: named, artUrl } = album;
      return [{ id: videoId, title: textOf(runs), artists, album: named, duration, artUrl, type }];
    });
    return { album, songs };
  }

  /** Every album, then every EP and single, on an artist's page. */
  async albumsOf(artist: YtArtist): Promise<YtAlbum[]> {
    const page = await this.ask('browse', { browseId: artist.id }, browseAnswerSchema);
    const lists = await Promise.all(
      inside(page, 'musicCarouselShelfRenderer').map(async (raw) => {
        const shelf = releaseShelfSchema.safeParse(raw);
        if (!shelf.success) return [];
        const { header, contents } = shelf.data;
        const { title, moreContentButton } = header.musicCarouselShelfBasicHeaderRenderer;
        // The page is asked for in English, so its headings are these.
        if (!/^(?:Albums|Singles)/.test(textOf(title.runs))) return [];
        const more = moreContentButton?.buttonRenderer.navigationEndpoint.browseEndpoint;
        const all = more === undefined ? null : await this.ask('browse', more, browseAnswerSchema);
        const tiles = inside(all ?? contents, 'musicTwoRowItemRenderer');
        return tiles.flatMap((tile): YtAlbum[] => {
          const row = tileSchema.safeParse(tile);
          if (!row.success) return [];
          const { navigationEndpoint, subtitle, thumbnailRenderer } = row.data;
          const id = navigationEndpoint.browseEndpoint.browseId;
          const parts = segments(subtitle.runs);
          if (!ALBUM_ID.test(id)) return [];
          return [
            {
              id,
              title: textOf(row.data.title.runs),
              artist: artist.name,
              year: yearIn(parts),
              type: albumType(textOf(parts[0] ?? [])) ?? 'album',
              artUrl: largest(thumbnailRenderer.musicThumbnailRenderer.thumbnail.thumbnails),
            },
          ];
        });
      }),
    );
    return lists.flat();
  }

  /** The rows of a filtered search that lead to a page, each with that page's id. */
  private async found(query: string, params: string): Promise<{ row: PageRow; id: string }[]> {
    const answer = await this.ask('search', { query, params }, searchAnswerSchema);
    return inside(answer, 'musicResponsiveListItemRenderer').flatMap((raw) => {
      const row = pageRowSchema.safeParse(raw);
      if (row.success) {
        return [{ row: row.data, id: row.data.navigationEndpoint.browseEndpoint.browseId }];
      }
      this.opts.onBad?.('a row is not understood');
      return [];
    });
  }

  private async ask<T extends { responseContext?: ResponseContext }>(
    endpoint: string,
    body: Record<string, unknown>,
    schema: Parameters<typeof requestJson<T>>[3],
  ): Promise<T | null> {
    const { baseUrl, fetch, now, timeoutMs } = this.opts;
    const url = new URL(`youtubei/v1/${endpoint}`, baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`);
    url.searchParams.set('prettyPrint', 'false');
    const context = {
      client: {
        clientName: 'WEB_REMIX',
        clientVersion: clientVersion(now()),
        hl: 'en',
        gl: YTMUSIC_COUNTRY,
      },
    };
    try {
      const answer = await requestJson(
        fetch,
        url.toString(),
        {
          method: 'POST',
          json: { context, ...body },
          maxBytes: YTMUSIC_MAX_BYTES,
          ...(timeoutMs === undefined ? {} : { timeoutMs }),
        },
        schema,
      );
      this.opts.visitor?.keep(answer.responseContext?.visitorData);
      return answer;
    } catch (error) {
      if (error instanceof AdapterError && error.kind === 'parse') {
        this.opts.onBad?.(`${endpoint}: the answer is not understood`);
        return null;
      }
      throw error;
    }
  }

  private official(rows: unknown[], parse: (row: unknown) => YtSong | 'upload' | 'bad'): YtSong[] {
    const songs: YtSong[] = [];
    for (const row of rows) {
      const song = parse(row);
      if (song === 'bad') this.opts.onBad?.('a row is not understood');
      else if (song !== 'upload') songs.push(song);
    }
    return songs;
  }

  private searchRow(raw: unknown): YtSong | 'upload' | 'bad' {
    const parsed = searchRowSchema.safeParse(raw);
    if (!parsed.success) return 'bad';
    const row = parsed.data.musicResponsiveListItemRenderer;
    const [titleColumn, bylineColumn] = row.flexColumns;
    const titleRuns = titleColumn!.musicResponsiveListItemFlexColumnRenderer.text.runs;
    const watch = titleRuns[0]!.navigationEndpoint?.watchEndpoint;
    if (watch === undefined) return 'bad';
    const parts = segments(bylineColumn!.musicResponsiveListItemFlexColumnRenderer.text.runs);
    const length = textOf(parts[parts.length - 1]!);
    return this.song({
      id: row.playlistItemData.videoId,
      title: textOf(titleRuns),
      musicVideoType:
        watch.watchEndpointMusicSupportedConfigs.watchEndpointMusicConfig.musicVideoType,
      parts,
      length,
      thumbnails: row.thumbnail.musicThumbnailRenderer.thumbnail.thumbnails,
    });
  }

  private radioRow(raw: unknown): YtSong | 'upload' | 'bad' {
    const parsed = radioRowSchema.safeParse(raw);
    if (!parsed.success) return 'bad';
    const row = parsed.data.playlistPanelVideoRenderer;
    return this.song({
      id: row.videoId,
      title: textOf(row.title.runs),
      musicVideoType:
        row.navigationEndpoint.watchEndpoint.watchEndpointMusicSupportedConfigs
          .watchEndpointMusicConfig.musicVideoType,
      parts: segments(row.longBylineText.runs),
      length: textOf(row.lengthText.runs),
      thumbnails: row.thumbnail.thumbnails,
    });
  }

  private song(row: {
    id: string;
    title: string;
    musicVideoType: string;
    parts: Run[][];
    length: string;
    thumbnails: { url: string; width: number }[];
  }): YtSong | 'upload' | 'bad' {
    const type = officialType(row.musicVideoType);
    if (type === null) return 'upload';
    const artists = artistsOf(row.parts[0]!);
    const duration = seconds(row.length);
    if (artists.length === 0 || duration === null) return 'bad';
    return {
      id: row.id,
      title: row.title,
      artists,
      album: albumOf(row.parts),
      duration,
      artUrl: largest(row.thumbnails),
      type,
    };
  }
}
