/**
 * One book, show, episode or album opened, and a book's, show's or album's art. Each is one the
 * index holds, read through the person's own account where it reaches, else through Auralis's
 * (`upstream/reach.ts`), as playing it would: a book, show or album at the top level, or an episode
 * under its show. Anything else, a track included, or with neither account able to read it, answers
 * 404 before any image or detail is asked for.
 *
 * - A book's page: its header, its length and its chapters (chapters/kept.ts) from its own expanded answer.
 * - A show's page: its episodes in the order the person chose for it (`PUT …/sort`), else the show's
 *   own as the index holds it (oldest first when serial, newest first otherwise), or in the one
 *   this page alone asks for (`?sort`), undated and unnumbered episodes last in any but a random one, each with
 *   how far through the person is and whether they finished it, from their `GET /api/me` and what
 *   Auralis holds for them, and whether they ever did (`store/played.ts`). Autoplay and Up next start
 *   from the top of the order chosen, never of one only asked for.
 *   It says whether the person follows the show: it is in their own library, or they have begun it
 *   on Audiobookshelf and not unfollowed it, or they see everyone's library. While they do not,
 *   every episode is greyed out (`absent`); playing one follows the show (`routes/play.ts`).
 * - A book's and a show's page: the person's earlier listens of it (`queues/bookmarks.ts`).
 * - An album's page: its tracks as the index holds them, in disc and track order, and while albums
 *   can be requested, the request for its lossless copy when every track is a kept song
 *   (`albums/catalogue.ts`).
 * - An episode's page: its show's title and art, its length and published date as the index
 *   holds them, how far through the person is and whether they finished it, from their
 *   `GET /api/me`, whether they ever did, and its notes from its show's own answer.
 *   One a radio named, which plays from its show's feed, has the same page from what is kept of it
 *   (`store/feedEpisodes.ts`), for anyone signed in. Its show has no page here, so `episode.show` is itself.
 * - Art: the Audiobookshelf cover or the Jellyfin primary image, asked for through that account and
 *   passed on as it streams, at the size asked for. The client only ever sees this
 *   server's own `/api/media/{ref}/art`; it is kept a day, private to the person.
 *   An album Jellyfin has none for has the cover found for it (`covers/`), at its one size.
 *   An artist's picture is served the same way, to who may see something of theirs: the artists the
 *   index names carry their Jellyfin ids. Who may see
 *   art is checked once a minute per person, so a grid of covers costs one lookup of each
 *   upstream; a page always checks afresh, since it shows how far through the person is.
 */
import {
  type ArtSize,
  type EpisodeOrder,
  getItem,
  type ItemDetail,
  type ItemEpisode,
  type ItemTrack,
  mediaArt,
  type MediaRef,
  parseMediaRefKey,
  sortShow,
} from '@auralis/schema';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ImageHeaders, UpstreamFile } from '../adapters/stream.js';
import { type WholeAlbum, wholeAlbum } from '../library/discSets.js';
import { albumBy, episodesInOrder, indexedRow, type StoredRow } from '../libraryIndex/store.js';
import { shownChapters } from '../chapters/kept.js';
import { earlierListens, Reads } from '../queues/bookmarks.js';
import { accessOf, placeOf } from '../queues/place.js';
import type { Sessions } from '../queues/sessions.js';
import { Refusal, serve, serveStream, type StreamAnswer } from '../route.js';
import type { Db } from '../store/connection.js';
import { type FeedEpisode, feedEpisode } from '../store/feedEpisodes.js';
import { chooseSort, type Sorted, sortFor } from '../store/episodeSorts.js';
import type { Upstreams } from '../upstream/links.js';
import type { FeedAudio } from '../podcastRadio/audio.js';
import { playedOf } from '../store/played.js';
import { type AbsAccess, Reach, standingOf } from '../upstream/reach.js';
import { albumRequestOf } from '../requests/albums/catalogue.js';
import { artOf, PAGE_KINDS } from './art.js';
import { signedIn } from './auth.js';
import { albumEntry, entry } from './library.js';
import { coverFor } from '../covers/kept.js';
import { type Music, TrackRefused } from '../music/index.js';
import { refusalFor, type UpstreamAccess } from './play.js';
import { follows } from '../library/follows.js';
import { awaitedVideo, videoNotes } from '../youtube/awaited.js';

/** Pixel widths the art route asks the upstream for, by size. */
export const ART_WIDTH: Record<ArtSize, number> = { small: 192, medium: 512, large: 1024 };

/** How art is cached: a day, by the person's own client only, since who may see it is checked. */
const ART_CACHE = 'private, max-age=86400';

type Abs = NonNullable<Upstreams['abs']>;

/** A book, show, episode or album the person may open, with what was learned checking. */
type Openable =
  | {
      row: StoredRow;
      kind: 'book' | 'show';
      abs: Abs;
      access: AbsAccess;
      /** What their own account says. */
      own: AbsAccess | null;
      /** Whether the person follows it, for a show. */
      following: boolean;
    }
  | { row: StoredRow; kind: 'episode'; show: StoredRow; abs: Abs; access: AbsAccess }
  | {
      row: StoredRow;
      kind: 'album';
      jellyfin: NonNullable<Upstreams['jellyfin']>;
      /** Whose image its art is: its own, or its artist's when that was asked for. */
      image: string;
    };

const notFound = () => new Refusal(404, 'not_found');

/** Who an album's track names under its title: its own artists. */
function trackSub(row: StoredRow): string | null {
  const names = row.creators.filter((c) => c.role === 'artist').map((c) => c.name);
  return names.length > 0 ? names.join(', ') : null;
}

function episodes(
  db: Db,
  userId: string,
  show: StoredRow,
  access: AbsAccess,
  order: EpisodeOrder | number,
  absent: boolean,
): ItemEpisode[] {
  const played = playedOf(db, userId, 'abs');
  return episodesInOrder(db, show.id, order).map((row) => {
    const { progress, finished } = access.standing(row.id);
    return {
      ref: { source: 'abs', id: row.id },
      title: row.title,
      description: null,
      publishedAt: row.publishedAt,
      duration: row.duration,
      progress,
      finished,
      played: finished || played.has(row.id),
      absent,
    };
  });
}

function tracks(album: WholeAlbum): ItemTrack[] {
  return album.tracks().map(({ row }) => ({
    ref: { source: 'jellyfin', id: row.id },
    number: row.position !== null && row.position > 0 ? row.position : null,
    title: row.title,
    sub: trackSub(row),
    duration: row.duration,
  }));
}

/** The headers art is passed on with: the image's own, and this server's caching. */
/** A song's art cannot be served: it has none, or its host would not answer. */
export function artRefusal(error: unknown): never {
  if (error instanceof TrackRefused) throw new Refusal(404, 'not_found');
  return refusalFor(error);
}

export function artAnswer(opened: UpstreamFile<ImageHeaders>): StreamAnswer {
  const { 'content-type': type, 'content-length': length, etag } = opened.headers;
  const lastModified = opened.headers['last-modified'];
  return {
    status: 200,
    headers: {
      'content-type': type,
      'cache-control': ART_CACHE,
      ...(length === undefined ? {} : { 'content-length': length }),
      ...(etag === undefined ? {} : { etag }),
      ...(lastModified === undefined ? {} : { 'last-modified': lastModified }),
    },
    body: opened.body,
  };
}

export function itemRoutes(
  app: FastifyInstance,
  options: {
    db: Db;
    upstreams: UpstreamAccess | null;
    /** Whose autoplay may start from the top of a show, in the order a person chooses for it. */
    sessions: Pick<Sessions, 'reworkAutoplay'>;
    music?: Music | null;
    /** Reads the picture of an episode that plays from its show's feed. */
    feedAudio?: Pick<FeedAudio, 'picture'> | null;
    /** Whether albums can be requested, so a kept-only album's page offers its lossless copy. */
    albumRequests?: boolean;
  },
): void {
  const { db, upstreams } = options;
  const reach = new Reach(db, upstreams);

  /**
   * The book, show or album `key` names, or for a page an episode, if the person may open it; else
   * 404. `forArt` takes the person's access from the last minute's check, where there is one, and
   * opens no episode: an episode's art is its show's.
   */
  const openable = async (
    request: FastifyRequest,
    key: string,
    forArt = false,
  ): Promise<Openable> => {
    const user = signedIn(request);
    const ref = parseMediaRefKey(key);
    const own = ref === null ? undefined : indexedRow(db, ref.source, ref.id);
    // An artist is no row: their picture is asked for as something of theirs would be.
    const by = forArt && own === undefined && ref?.source === 'jellyfin' ? ref.id : null;
    const row = by === null ? own : albumBy(db, by);
    const show =
      !forArt && row?.kind === 'episode' && row.parentId !== null
        ? indexedRow(db, row.source, row.parentId)
        : undefined;
    const topLevel = row?.parentId === null && PAGE_KINDS.includes(row.kind);
    if (row === undefined || !(topLevel || show?.kind === 'show')) throw notFound();
    try {
      if (row.kind === 'album') {
        const acting = await reach.pick(user, 'jellyfin', row, !forArt);
        if (acting === null) throw notFound();
        return { row, kind: 'album', jellyfin: acting.client, image: by ?? row.id };
      }
      const { acting, own } = await reach.pickAbs(user, show ?? row, !forArt);
      if (acting === null) throw notFound();
      const access = accessOf(new Reads(db, user.id), own, reach.household('abs') !== null)!;
      if (show !== undefined) return { row, kind: 'episode', show, abs: acting.client, access };
      const following = follows(db, user.id, { source: row.source, id: row.id }, own);
      return { row, kind: row.kind as 'book' | 'show', abs: acting.client, access, own, following };
    } catch (error) {
      if (error instanceof Refusal) throw error;
      return refusalFor(error);
    }
  };

  /** An episode's page: headed by its show, as the show's page heads it, with its own standing. */
  const episodePage = async (
    userId: string,
    { row, show, abs, access }: Extract<Openable, { kind: 'episode' }>,
  ): Promise<ItemDetail> => {
    const ref: MediaRef = { source: 'abs', id: row.id };
    const description =
      videoNotes(db, ref) ??
      (awaitedVideo(ref) === null
        ? await abs.getEpisodeNotes(show.id, row.id).catch(refusalFor)
        : null);
    const { progress, finished } = access.standing(row.id);
    const played = finished || playedOf(db, userId, 'abs').has(row.id);
    const head = entry(show, 'show', progress);
    return {
      ...head,
      ref: { source: 'abs', id: row.id },
      kind: 'episode',
      title: row.title,
      sub: show.title,
      duration: row.duration,
      chapters: [],
      episodes: [],
      tracks: [],
      listens: [],
      episode: { show: head.ref, description, publishedAt: row.publishedAt, finished, played },
      request: null,
    };
  };

  /** The page of an episode that plays from its show's feed. */
  const feedPage = (userId: string, ref: MediaRef, known: FeedEpisode): ItemDetail => {
    const { progress, finished } = accessOf(new Reads(db, userId), null, true)!.standing(ref.id);
    const { title, showTitle: sub, duration, description, publishedAt } = known;
    const played = finished || playedOf(db, userId, 'abs').has(ref.id);
    return {
      ref,
      kind: 'episode',
      title,
      sub,
      art: artOf(db, ref),
      progress,
      duration,
      availability: { kind: 'owned' },
      chapters: [],
      episodes: [],
      tracks: [],
      listens: [],
      episode: { show: ref, description, publishedAt, finished, played },
      request: null,
    };
  };

  serve(app, getItem, async (request, _reply, _body, { params, query }): Promise<ItemDetail> => {
    const named = parseMediaRefKey(params.ref);
    const known = named === null ? undefined : feedEpisode(db, named);
    if (known !== undefined) return feedPage(signedIn(request).id, named!, known);
    const item = await openable(request, params.ref);
    const { row } = item;
    const none = { chapters: [], episodes: [], tracks: [], listens: [], request: null };
    if (item.kind === 'album') {
      const album = wholeAlbum(db, row);
      return {
        ...albumEntry(album),
        duration: album.duration,
        ...none,
        tracks: tracks(album),
        request: options.albumRequests === true ? albumRequestOf(db, row) : null,
      };
    }
    if (item.kind === 'show') {
      const { sort, seed }: Sorted =
        query.sort === undefined
          ? sortFor(db, signedIn(request).id, row)
          : { sort: query.sort, seed: null };
      const order = sort === 'random' ? seed : sort;
      const { following } = item;
      const list = episodes(db, signedIn(request).id, row, item.access, order, !following);
      return {
        ...entry(row, 'show', null),
        duration: null,
        ...none,
        episodes: list,
        listens: earlierListens(new Reads(db, signedIn(request).id), row),
        sort,
        ...(seed === null ? {} : { seed }),
        following,
      };
    }
    if (item.kind === 'episode') return episodePage(signedIn(request).id, item);
    const detail = await item.abs.getBookDetail(row.id).catch(refusalFor);
    const chapters = shownChapters(db, row.id, detail);
    const reads = new Reads(db, signedIn(request).id);
    const place = placeOf(
      reads,
      { source: 'abs', id: row.id },
      { own: item.own?.stand(row.id) ?? null, chapters },
    );
    return {
      ...entry(row, 'book', standingOf(place).progress),
      duration: detail.duration,
      ...none,
      chapters,
      listens: earlierListens(reads, row, chapters),
    };
  });

  serve(app, sortShow, (request, _reply, { sort }, { params }) => {
    const user = signedIn(request);
    const ref = parseMediaRefKey(params.ref);
    const row = ref === null ? undefined : indexedRow(db, ref.source, ref.id);
    if (row?.kind !== 'show') throw new Refusal(404, 'not_found');
    chooseSort(db, user.id, row.id, sort);
    options.sessions.reworkAutoplay(user);
    return { ok: true };
  });

  serveStream(app, mediaArt, async (request, { params, query }) => {
    const width = query.size === undefined ? undefined : ART_WIDTH[query.size];
    if (params.ref.startsWith('ytmusic:')) {
      const id = params.ref.slice('ytmusic:'.length);
      if (!options.music) throw new Refusal(404, 'not_found');
      return artAnswer(await options.music.openArt(id, width).catch(artRefusal));
    }
    const named = parseMediaRefKey(params.ref);
    const known = named === null ? undefined : feedEpisode(db, named);
    if (known !== undefined) {
      if (known.artUrl === null || !options.feedAudio) throw notFound();
      const picture = await options.feedAudio.picture(known.artUrl, width).catch(refusalFor);
      const headers = { ...picture.headers, 'cache-control': ART_CACHE };
      return { ...picture, headers };
    }
    const item = await openable(request, params.ref, true);
    const found =
      item.kind === 'album' && item.image === item.row.id ? coverFor(db, item.image) : null;
    if (found !== null) {
      const { mime, bytes } = found;
      const headers = { 'content-type': mime, 'content-length': String(bytes.length) };
      return artAnswer({ status: 200, headers, body: new Blob([bytes]).stream() });
    }
    const opened =
      item.kind === 'album'
        ? item.jellyfin.openImage(item.image, width)
        : item.abs.openCover(item.row.id, width);
    return artAnswer(await opened.catch(refusalFor));
  });
}
