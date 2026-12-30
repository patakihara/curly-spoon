/**
 * Search and suggestions over the household's whole library index, read with no upstream call:
 * every result plays, through the person's own account or Auralis's, and says whether it is in
 * their own library. A search is kept among the
 * person's recent searches once its results are ready, unless they asked by HEAD or with `remember=no`; a suggestion
 * keeps nothing. A search is kept even when its client has left: one that leaves right after
 * asking has its answer written before Node reads the close, and a written answer looks delivered
 * whether or not anyone reads it, so the server cannot tell it from one that read its results.
 * Either answer also says whether the person has any request, as the page offers them from there.
 *
 * A search, never a suggestion, also lists the books the library lacks, from the catalogue, while
 * books can be requested, and the albums it lacks, from YouTube Music, or from MusicBrainz where that names
 * none, while albums can. A call may ask for one source alone (`from`), and only then for artists. It waits for
 * each source only up to its catalogue's limit, and whatever goes
 * wrong there the library's results still answer. It lists the songs the library lacks the same way,
 * from YouTube Music, each playing straight away, and saying so when a keep the person is on is
 * under way; a kept song is the library's own track. While streaming is unavailable it lists none and
 * says so, and asks nothing. The top songs are readied ahead of their tap, after the answer's rows
 * are known and without waiting on it.
 *
 * A search for a Spotify playlist link searches nothing else and keeps no recent search: it answers
 * that playlist's row alone, while playlists can be imported (catalogues/playlists.ts), and its cover
 * by Spotify image id.
 *
 * While podcasts can be requested, a search also lists the podcasts iTunes finds, each naming the
 * household's podcast when it holds it (catalogues/podcasts.ts), and their covers by iTunes id. A search
 * for a feed address then searches nothing else either and keeps no recent search: it answers that
 * show alone once the feed guard has read its feed, so the address reaches no other upstream.
 */
import {
  getSearch,
  getArtistAlbums,
  getSearchAlbum,
  getSearchPodcast,
  getSearchSuggest,
  mediaRefKey,
  searchAlbumArt,
  searchArtistArt,
  searchBookArt,
  searchChannelArt,
  searchPlaylistArt,
  searchPodcastArt,
  searchIndexPodcastArt,
  type SearchAlbum,
  type SearchArtist,
  type SearchFrom,
  type SearchPodcast,
  type SearchSong,
  type SearchBook,
  type SearchKind,
  type SearchMissingWhy,
} from '@auralis/schema';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { spotifyPlaylistId } from '../adapters/spotify/link.js';
import { personalView } from '../library/personal.js';
import { pageSongs, songRows } from '../catalogues/songs.js';
import type { Music } from '../streaming/index.js';
import type { OutsideMusic } from '../catalogues/outsideMusic.js';
import { albumRows, type AlbumCatalogue } from '../catalogues/albums.js';
import { bookRows, type BookCatalogue } from '../catalogues/books.js';
import { clientGone, Refusal, serve, serveStream } from '../route.js';
import { librarySource } from '../search/library.js';
import { bestOf } from '../search/best.js';
import { playlistRows, type SpotifyPlaylistSource } from '../catalogues/playlists.js';
import {
  holdsAny,
  isFeedAddress,
  podcastRows,
  type PodcastCatalogue,
} from '../catalogues/podcasts.js';
import { rank, type SearchSource } from '../search/sources.js';
import { suggest } from '../search/suggest.js';
import type { Db } from '../store/connection.js';
import { recordSearch } from '../store/recentSearches.js';
import { requestsListed } from '../store/requests.js';
import type { User } from '../store/users.js';
import { type Reach } from '../upstream/reach.js';
import { signedIn } from './auth.js';
import { YoutubeResting } from '../youtube/channels.js';
import { artAnswer, artRefusal } from './items.js';

/** The kinds that name someone or a series, not an item. */
const NAME_KINDS: readonly SearchKind[] = ['artist', 'author', 'series'];

/** How long the one ranking waits for a source; one slower than that is left out of it. */
const BEST_LIMIT_MS = 2_000;

/** How a book or album row's cover is cached: a day, by the person's own client only. */
const ART_CACHE = 'private, max-age=86400';

/** What a source found, and why rows of it may be missing, if they may. */
interface Found<T> {
  rows: T[];
  why?: SearchMissingWhy;
}

/** Says why rows may be missing. */
type Says = (why: SearchMissingWhy) => void;

/** No rows, for this reason. */
const none = (says: Says, why: SearchMissingWhy): never[] => {
  says(why);
  return [];
};

const NOT_YET: Found<never> = { rows: [], why: 'failed' };

/** What is found once it comes, or nothing past the limit or when it fails. */
async function soon<T>(found: Promise<Found<T>>, limitMs: number): Promise<Found<T>> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<Found<T>>((resolve) => {
    timer = setTimeout(() => resolve(NOT_YET), limitMs);
  });
  try {
    return await Promise.race([found.catch(() => NOT_YET), late]);
  } finally {
    clearTimeout(timer);
  }
}

export function searchRoutes(
  app: FastifyInstance,
  options: {
    db: Db;
    now: () => number;
    catalogue?: BookCatalogue;
    albumCatalogue?: AlbumCatalogue;
    music?: Music | null;
    /** Albums and artists from YouTube Music; without it albums come from MusicBrainz. */
    outside?: OutsideMusic | null;
    /** Spotify, while a playlist can be imported: `importable` says whether it can now. */
    spotify?: { source: SpotifyPlaylistSource; importable: () => boolean } | null;
    /** The podcasts iTunes finds, while podcasts can be requested. */
    podcasts?: PodcastCatalogue;
    /** The person's own Audiobookshelf, which says which podcasts they have begun. */
    reach: Reach;
  },
): void {
  const { db, now, catalogue, albumCatalogue, podcasts } = options;
  const { reach } = options;
  const music = options.music ?? null;
  const outside = options.outside ?? null;
  const spotify = options.spotify ?? null;
  const sources: readonly SearchSource[] = [librarySource(db)];
  const playlists =
    spotify === null
      ? null
      : playlistRows({
          spotify: spotify.source,
          now,
          log: { warn: (details, message) => app.log.warn(details, message) },
        });

  /**
   * What a source is being asked for now, by who asks and for what. `best` looks everywhere a client asks
   * beside it, so both share the one asking; it stops once everyone waiting for it has gone.
   */
  const asking = new Map<string, { rows: Promise<unknown>; stop: AbortController; here: number }>();
  const shared = <T>(
    key: string,
    gone: AbortSignal,
    ask: (stop: AbortSignal) => Promise<T>,
  ): Promise<T> => {
    let one = asking.get(key);
    if (one === undefined) {
      const stop = new AbortController();
      const rows = ask(stop.signal).finally(() => {
        if (asking.get(key)?.stop === stop) asking.delete(key);
      });
      one = { rows, stop, here: 0 };
      asking.set(key, one);
    }
    const { stop } = one;
    const mine = one;
    mine.here += 1;
    gone.addEventListener(
      'abort',
      () => {
        mine.here -= 1;
        if (mine.here > 0) return;
        if (asking.get(key) === mine) asking.delete(key);
        stop.abort();
      },
      { once: true },
    );
    return mine.rows as Promise<T>;
  };

  /** Artists outside the library, for this search. */
  const artistsFound = async (
    q: string,
    kinds: readonly SearchKind[] | undefined,
    gone: AbortSignal,
    says: Says,
  ): Promise<SearchArtist[]> => {
    if (kinds !== undefined && !kinds.includes('artist')) return [];
    if (outside === null) return none(says, 'off');
    return outside.artists(q, gone, () => says('failed'));
  };

  /** Read after the channels are, as finding them may be what YouTube refused. */
  const resting = () => (podcasts?.youtubeResting() === true ? { youtubeResting: true } : {});

  /** The rows for this search; none for a search of other kinds, or when anything goes wrong. */
  const books = async (
    request: FastifyRequest,
    q: string,
    kinds: readonly SearchKind[] | undefined,
    userId: string,
    gone: AbortSignal,
    says: Says,
  ): Promise<SearchBook[]> => {
    if (kinds !== undefined && !kinds.includes('book')) return [];
    if (catalogue === undefined) return none(says, 'off');
    try {
      return bookRows(db, userId, await catalogue.search(q, gone, () => says('failed')));
    } catch (err) {
      says('failed');
      request.log.warn({ err }, 'no book rows');
      return [];
    }
  };

  /** The rows for this search; none for a search of other kinds, or when anything goes wrong. */
  const albums = async (
    request: FastifyRequest,
    q: string,
    kinds: readonly SearchKind[] | undefined,
    userId: string,
    gone: AbortSignal,
    says: Says,
  ): Promise<SearchAlbum[]> => {
    if (kinds !== undefined && !kinds.includes('album')) return [];
    if (albumCatalogue === undefined) return none(says, 'off');
    const failed = () => says('failed');
    try {
      const rows = await outside?.albums(q, userId, gone, failed);
      if (rows != null) return rows;
      const art = albumCatalogue.hasArt;
      return albumRows(db, userId, await albumCatalogue.search(q, gone, failed), { art });
    } catch (err) {
      failed();
      request.log.warn({ err }, 'no album rows');
      return [];
    }
  };

  /** The rows for this search; none for a search of other kinds, or when anything goes wrong. */
  const songs = async (
    request: FastifyRequest,
    q: string,
    kinds: readonly SearchKind[] | undefined,
    user: { id: string; deviceId: string },
    gone: AbortSignal,
    says: Says,
  ): Promise<SearchSong[]> => {
    if (kinds !== undefined && !kinds.includes('track')) return [];
    if (music === null) return none(says, 'off');
    if (!music.state.available) return none(says, 'failed');
    try {
      const found = await music.searchSongs(q, gone, () => says('failed'));
      const rows = songRows(db, user.id, found);
      music.resolveAhead(user.deviceId, rows);
      return rows;
    } catch (err) {
      says('failed');
      request.log.warn({ err }, 'no song rows');
      return [];
    }
  };

  /** The rows for this search; none for a search of other kinds, or when anything goes wrong. */
  const podcastsFound = async (
    request: FastifyRequest,
    q: string,
    kinds: readonly SearchKind[] | undefined,
    user: User,
    gone: AbortSignal,
    says: Says,
  ): Promise<SearchPodcast[]> => {
    if (kinds !== undefined && !kinds.includes('podcast')) return [];
    if (podcasts === undefined) return none(says, 'off');
    const failed = () => says('failed');
    try {
      const found = isFeedAddress(q)
        ? await podcasts.pasted(q, gone, failed)
        : await podcasts.search(q, gone, failed);
      // A held podcast they have begun on their own Audiobookshelf is theirs once that is read.
      if (holdsAny(db, found)) await reach.ownAbs(user).catch(() => null);
      return podcastRows(db, user.id, found);
    } catch (err) {
      failed();
      request.log.warn({ err: err instanceof Error ? err.message : 'unknown' }, 'no podcast rows');
      return [];
    }
  };

  serve(app, getSearchSuggest, (request, _reply, _body, { query }) => {
    const user = signedIn(request);
    return {
      suggestions: suggest(db, user.id, query.q),
      hasRequests: requestsListed(db, user.id).length > 0,
    };
  });

  serve(app, getSearch, async (request, reply, _body, { query }) => {
    const user = signedIn(request);
    const gone = clientGone(reply);
    const from = query.from;
    /** Whether this call looks there: everywhere but for artists, unless it says where. */
    const looks = (where: SearchFrom) =>
      from === undefined ? where !== 'artists' : from.includes(where);
    const missing = new Map<SearchFrom, SearchMissingWhy>();
    const noting =
      (where: SearchFrom): Says =>
      (why) =>
        void missing.set(where, why);
    /** Read last, once every source has answered or not. */
    const missed = () => ({ missing: [...missing].map(([from, why]) => ({ from, why })) });
    const playlist = spotifyPlaylistId(query.q);
    if (playlist !== null && looks('library')) {
      const importable = playlists !== null && spotify?.importable() === true;
      return {
        query: query.q,
        hasRequests: requestsListed(db, user.id).length > 0,
        results: [],
        books: [],
        albums: [],
        podcasts: [],
        songs: [],
        artists: [],
        ...missed(),
        playlists: importable ? await playlists.row(playlist, gone) : [],
        streaming:
          music === null || music.state.available ? ('ok' as const) : ('unavailable' as const),
      };
    }
    if (podcasts !== undefined && isFeedAddress(query.q) && looks('podcasts')) {
      return {
        query: query.q,
        hasRequests: requestsListed(db, user.id).length > 0,
        results: [],
        books: [],
        albums: [],
        podcasts: await podcastsFound(
          request,
          query.q,
          query.kinds,
          user,
          gone,
          noting('podcasts'),
        ),
        ...resting(),
        songs: [],
        artists: [],
        ...missed(),
        playlists: [],
        streaming:
          music === null || music.state.available ? ('ok' as const) : ('unavailable' as const),
      };
    }
    const asked = query.kinds === undefined ? { q: query.q } : { q: query.q, kinds: query.kinds };
    const best = from?.includes('best') === true;
    const { q, kinds } = query;
    /** A source's rows where the search looks there, or only for the best matches, or none. */
    const rows = async <T>(
      where: SearchFrom,
      ask: (stop: AbortSignal, says: Says) => Promise<T[]>,
    ) => {
      if (!looks(where) && !best) return { shown: [], ranked: [] };
      const key = JSON.stringify([where, user.id, user.deviceId, q, kinds]);
      const coming = shared(key, gone, async (stop): Promise<Found<T>> => {
        let why: SearchMissingWhy | undefined;
        const rows = await ask(stop, (said) => void (why = said));
        return { rows, ...(why === undefined ? {} : { why }) };
      });
      const [shown, ranked] = await Promise.all([
        looks(where) ? coming : null,
        best ? soon(coming, BEST_LIMIT_MS) : null,
      ]);
      const why = shown?.why ?? ranked?.why;
      if (why !== undefined) noting(where)(why);
      return { shown: shown?.rows ?? [], ranked: ranked?.rows ?? [] };
    };
    const held = async (stop: AbortSignal) => {
      const results = rank(await Promise.all(sources.map((source) => source.search(asked, stop))));
      const view = personalView(db, user.id);
      const names = results.some((r) => NAME_KINDS.includes(r.kind)) ? view.names() : null;
      return results.map((result) => {
        const top = result.parent?.ref ?? result.ref;
        const inYourLibrary =
          names !== null && NAME_KINDS.includes(result.kind)
            ? view.everyone || names.has(mediaRefKey(result.ref))
            : view.holds(top);
        return { ...result, inYourLibrary };
      });
    };
    const [results, found, foundAlbums, foundPodcasts, streamed, artists] = await Promise.all([
      rows('library', held),
      rows('books', (stop, says) => books(request, q, kinds, user.id, stop, says)),
      rows('albums', (stop, says) => albums(request, q, kinds, user.id, stop, says)),
      rows('podcasts', (stop, says) => podcastsFound(request, q, kinds, user, stop, says)),
      rows('songs', (stop, says) => songs(request, q, kinds, user, stop, says)),
      rows('artists', (stop, says) => artistsFound(q, kinds, stop, says)),
    ]);
    // A recent search is a convenience: failing to keep one never costs the results.
    if (request.method === 'GET' && query.remember !== 'no' && looks('library')) {
      try {
        recordSearch(db, user.id, query.q, now());
      } catch (err) {
        request.log.warn({ err }, 'recent search not kept');
      }
    }
    return {
      query: query.q,
      hasRequests: requestsListed(db, user.id).length > 0,
      books: found.shown,
      albums: foundAlbums.shown,
      podcasts: foundPodcasts.shown,
      ...resting(),
      songs: streamed.shown,
      artists: artists.shown,
      ...missed(),
      ...(best
        ? {
            best: bestOf(q, {
              results: results.ranked,
              books: found.ranked,
              albums: foundAlbums.ranked,
              podcasts: foundPodcasts.ranked,
              songs: streamed.ranked,
              artists: artists.ranked,
            }),
          }
        : {}),
      playlists: [],
      streaming:
        music === null || music.state.available ? ('ok' as const) : ('unavailable' as const),
      results: results.shown,
    };
  });

  serve(app, getSearchPodcast, async (request, reply, _body, { query }) => {
    const user = signedIn(request);
    if ((query.feedUrl === undefined) === (query.youtubeChannelId === undefined)) {
      throw new Refusal('one_address');
    }
    if (query.feedUrl !== undefined && !isFeedAddress(query.feedUrl)) {
      throw new Refusal('not_an_address');
    }
    let page;
    try {
      page = (await podcasts?.page(query, clientGone(reply))) ?? null;
    } catch (err) {
      if (err instanceof YoutubeResting) throw new Refusal('youtube_resting');
      request.log.warn({ err: err instanceof Error ? err.name : 'unknown' }, 'no podcast page');
      throw new Refusal('upstream_unavailable');
    }
    if (page === null) throw new Refusal('not_found');
    if (holdsAny(db, [page.podcast])) await reach.ownAbs(user).catch(() => null);
    const [podcast] = podcastRows(db, user.id, [page.podcast]);
    if (podcast === undefined) throw new Refusal('not_found');
    return { podcast, description: page.description, episodes: page.episodes };
  });

  serveStream(app, searchBookArt, async (request, { params, signal }) => {
    signedIn(request);
    const art = await catalogue?.art(params.asin, signal);
    if (art === undefined || art === null) throw new Refusal('not_found');
    return {
      status: 200,
      headers: {
        'content-type': art.type,
        'content-length': String(art.bytes.byteLength),
        'cache-control': ART_CACHE,
      },
      body: new Blob([art.bytes]).stream(),
    };
  });

  serve(app, getSearchAlbum, async (request, _reply, _body, { params, query }) => {
    const user = signedIn(request);
    const page = await outside?.page(params.id, query, user.id).catch((err: unknown) => {
      request.log.warn({ err: err instanceof Error ? err.message : 'unknown' }, 'no album page');
      throw new Refusal('upstream_unavailable');
    });
    if (page == null) throw new Refusal('not_found');
    return { album: page.album, songs: pageSongs(db, user.id, page.songs) };
  });

  serve(app, getArtistAlbums, async (request, _reply, _body, { query }) => {
    const user = signedIn(request);
    try {
      const rows = await outside?.albumsBy(query.name, user.id);
      if (rows != null) return { albums: rows };
    } catch (err) {
      request.log.warn({ err: err instanceof Error ? err.message : 'unknown' }, 'no artist page');
    }
    // MusicBrainz knows artists that YouTube Music does not, and answers in its own time.
    if (albumCatalogue === undefined) return { albums: [] };
    const hits = await albumCatalogue.albumsBy(query.name).catch(() => {
      throw new Refusal('catalogue_busy');
    });
    return { albums: albumRows(db, user.id, hits, { art: albumCatalogue.hasArt }) };
  });

  /** A picture YouTube Music has, of an album or an artist it was asked about here. */
  const pictured = async (id: string) => {
    const url = outside?.artUrl(id) ?? null;
    if (url === null || music === null) throw new Refusal('not_found');
    return artAnswer(await music.openImage(url).catch(artRefusal));
  };

  serveStream(app, searchArtistArt, (request, { params }) => {
    signedIn(request);
    return pictured(params.id);
  });

  serveStream(app, searchAlbumArt, async (request, { params, signal }) => {
    signedIn(request);
    if (params.id.startsWith('MPREb_')) return pictured(params.id);
    const art = await albumCatalogue?.art(params.id, signal);
    if (art === undefined || art === null) throw new Refusal('not_found');
    return {
      status: 200,
      headers: {
        'content-type': art.type,
        'content-length': String(art.bytes.byteLength),
        'cache-control': ART_CACHE,
      },
      body: new Blob([art.bytes]).stream(),
    };
  });

  serveStream(app, searchPodcastArt, async (request, { params, signal }) => {
    signedIn(request);
    const art = await podcasts?.art(params.itunesId, signal);
    if (art === undefined || art === null) throw new Refusal('not_found');
    return {
      status: 200,
      headers: {
        'content-type': art.type,
        'content-length': String(art.bytes.byteLength),
        'cache-control': ART_CACHE,
      },
      body: new Blob([art.bytes]).stream(),
    };
  });

  serveStream(app, searchIndexPodcastArt, async (request, { params, signal }) => {
    signedIn(request);
    const art = await podcasts?.indexArt(params.indexId, signal);
    if (art === undefined || art === null) throw new Refusal('not_found');
    return {
      status: 200,
      headers: {
        'content-type': art.type,
        'content-length': String(art.bytes.byteLength),
        'cache-control': ART_CACHE,
      },
      body: new Blob([art.bytes]).stream(),
    };
  });

  serveStream(app, searchChannelArt, async (request, { params, signal }) => {
    signedIn(request);
    const art = await podcasts?.channelArt(params.channelId, signal);
    if (art === undefined || art === null) throw new Refusal('not_found');
    return {
      status: 200,
      headers: {
        'content-type': art.type,
        'content-length': String(art.bytes.byteLength),
        'cache-control': ART_CACHE,
      },
      body: new Blob([art.bytes]).stream(),
    };
  });

  serveStream(app, searchPlaylistArt, async (request, { params, signal }) => {
    signedIn(request);
    let art = null;
    try {
      art = (await spotify?.source.cover(params.image, signal)) ?? null;
    } catch (err) {
      request.log.warn(
        { err: err instanceof Error ? err.message : 'unknown' },
        'no playlist cover',
      );
    }
    if (art === null) throw new Refusal('not_found');
    return {
      status: 200,
      headers: {
        'content-type': art.mime,
        'content-length': String(art.bytes.byteLength),
        'cache-control': ART_CACHE,
      },
      body: new Blob([art.bytes]).stream(),
    };
  });
}
