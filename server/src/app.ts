/**
 * The HTTP side of the server: Fastify with its hooks (`createApp`), then every route and the web app on
 * it (`serveRoutes`). Nothing is built here but answers: what the routes work with is made in `server.ts`,
 * between the two, since it logs through the app.
 */
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import fastifyCookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import { health } from '@auralis/schema';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import type { AlbumCatalogue } from './catalogues/albums.js';
import type { BookCatalogue } from './catalogues/books.js';
import { type Channels } from './youtube/channels.js';
import type { CookieSecure } from './auth/cookie.js';
import type { Db } from './store/connection.js';
import type { FeedAudio } from './adapters/feed/audio.js';
import type { FeedEpisodes } from './recommend/podcastRadio/index.js';
import { type Linker } from './upstream/links.js';
import { type ListImports, listRoutes } from './routes/lists.js';
import type { ListsContext } from './lists/reader.js';
import { type Lyrics } from './lyrics/service.js';
import { type Music } from './streaming/index.js';
import { type OpenPlays } from './listening/openPlays.js';
import { type OutsideMusic } from './catalogues/outsideMusic.js';
import { type PlayCounts } from './listening/playCounts.js';
import { playRoutes } from './routes/play.js';
import { type Positions } from './listening/positions.js';
import type { ProxyTrust } from './auth/proxy.js';
import { type Reach } from './upstream/reach.js';
import type { RequestDoorDeps } from './requests/ask.js';
import { SIGN_IN_PAGE, signOnRoutes } from './routes/signOn.js';
import { type Sessions } from './queues/sessions.js';
import type { ShowCatalogue } from './catalogues/shows.js';
import type { SignOn } from './auth/oidc.js';
import type { SpotifyPlaylistSource } from './catalogues/playlists.js';
import type { AdvertFinder } from './adverts/finder.js';
import { type VideoSkips } from './youtube/skips.js';
import { type Wake } from './requests/job.js';
import { type YoutubeSync } from './listening/youtubeSync.js';
import { adminRoutes } from './routes/admin.js';
import { answerFailure, refuseConnection } from './failures.js';
import { authRoutes } from './routes/auth.js';
import { bookmarkRoutes } from './routes/bookmarks.js';
import { browseRoutes } from './routes/browse.js';
import { deviceRoutes } from './routes/devices.js';
import { downloadRoutes } from './routes/downloads.js';
import { feedRoutes } from './routes/feed.js';
import { indexDiffers } from './libraryIndex/store.js';
import { itemRoutes } from './routes/items.js';
import { keepRoutes } from './routes/keep.js';
import { libraryRoutes } from './routes/library.js';
import { lyricsRoutes } from './routes/lyrics.js';
import { playedRoutes } from './routes/played.js';
import { registerAccess } from './auth/access.js';
import { renameRefs } from './libraryIndex/awaited.js';
import { requestRoutes } from './routes/requests.js';
import { retiredWorkerRoute } from './retiredWorker.js';
import { searchRoutes } from './routes/search.js';
import { Refusal, refuse, serve } from './route.js';
import { sessionRoutes } from './routes/sessions.js';
import { settingsRoutes } from './routes/settings.js';
import { speedRoutes } from './routes/speeds.js';
import { setupRoutes } from './routes/setup.js';
import { skipRoutes } from './routes/skips.js';
import { subscriptionRoutes } from './routes/subscriptions.js';
import { youtubeAccountRoutes } from './routes/youtubeAccount.js';

export interface AppOptions {
  db: Db;
  /** Who may set `X-Forwarded-*`. */
  proxy: ProxyTrust;
  cookieSecure: CookieSecure;
  /** Where browsers load the app from; a signed-in write from elsewhere is refused. */
  publicOrigin: string | undefined;
  /** `true` logs to stdout, a stream to it. */
  logger: boolean | { stream: { write(line: string): void } };
}

/** What the routes work with, each made once. */
export interface RouteDeps {
  db: Db;
  now: () => number;
  /** web's build output; a path that does not exist serves no web app. */
  webDistDir: string;
  cookieSecure: CookieSecure;
  publicOrigin: string | undefined;
  /** The commit the image was built from, and the release it is, if it is one. */
  commit: string | null;
  version: string | null;
  /** Where the one-time setup code was written, removed once it is used. */
  setupCodeFile: string;
  /** The household sign-on; without it the sign-in routes answer 404. */
  signOn: SignOn | null;
  /** Links each person's upstream accounts at sign-in. */
  linker: Linker;
  reach: Reach;
  plays: OpenPlays;
  playCounts: PlayCounts;
  positions: Positions;
  sessions: Sessions;
  lists: ListsContext;
  /** Spotify playlist import; null while nothing can name its songs. */
  imports: ListImports | null;
  /** The playlist a pasted link names, for Search's row; null where the import's reader does not say. */
  playlists: SpotifyPlaylistSource | null;
  transcodeIdleMs: number;
  /** Songs from outside the library. Null, a streamed ref is not linked. */
  music: Music | null;
  /** Albums and artists outside the library, while YouTube Music can be asked. */
  outside: OutsideMusic | null;
  /** The radio of an episode, and what plays an episode from its show's feed; null, neither is there. */
  feedEpisodes: FeedEpisodes | null;
  /** What episodes that play from a feed are read through. */
  feedAudio: FeedAudio;
  /**
   * YouTube's channels, what players pass over in their episodes, and the media folder those files are
   * seen in; null while off.
   */
  youtube: { channels: Channels; skips: VideoSkips | null; mediaDir: string | null } | null;
  /** Finds the adverts in podcasts' files; null where those are not seen. */
  adverts: AdvertFinder | null;
  youtubeSync: YoutubeSync | null;
  lyrics: Lyrics;
  /** What asking for something takes: a medium with no steps cannot be requested. */
  requests: RequestDoorDeps & { wake: Wake };
  /** What Search lists of what the library lacks, each while its medium can be requested. */
  bookCatalogue: BookCatalogue | null;
  albumCatalogue: AlbumCatalogue | null;
  showCatalogue: ShowCatalogue | null;
}

/** The routes whose query the log leaves out. */
const UNLOGGED_QUERIES = ['/api/auth', '/api/search'];

/**
 * Every `/api/auth` route's query is left out of the log: the callback's carries the one-time code and
 * state, and the others say where a person was going. Every `/api/search` route's is too: it is what a
 * person searched, and a pasted feed address can name a private one.
 */
export function loggedUrl(url: string): string {
  const q = url.indexOf('?');
  const path = q === -1 ? url : url.slice(0, q);
  return q !== -1 && UNLOGGED_QUERIES.some((root) => path === root || path.startsWith(`${root}/`))
    ? `${path}?<redacted>`
    : url;
}

function loggerOptions(logger: AppOptions['logger']) {
  if (logger === false) return false;
  const serializers = {
    req: (req: { method: string; url: string; ip?: string }) => ({
      method: req.method,
      url: loggedUrl(req.url),
      remoteAddress: req.ip,
    }),
  };
  return logger === true ? { serializers } : { stream: logger.stream, serializers };
}

const INDEX_FILE = 'index.html';

/** The pages a signed-out visitor may open: signing in and first-run setup, nav.json's bare pages. */
export const OPEN_PAGES: readonly string[] = [SIGN_IN_PAGE, '/setup'];

/** A page (index.html, gallery.html): it names hashed assets, so it is never cached. */
function isPage(path: string): boolean {
  return path.endsWith('.html');
}

/** The app with its hooks and no routes: who asks is known, and a failure answers as a refusal does. */
export async function createApp(options: AppOptions): Promise<FastifyInstance> {
  const { db, proxy, cookieSecure, publicOrigin } = options;
  // Every failure answers `{ error }`, as a refusal does (failures.ts): a thrown or handed-on
  // error, a path that does not decode, and a connection whose request never parsed.
  const app = Fastify({
    logger: loggerOptions(options.logger),
    trustProxy: proxy.trust,
    frameworkErrors: answerFailure,
    clientErrorHandler(this: FastifyInstance, error, socket) {
      refuseConnection(this.log, error, socket);
    },
  });
  app.setErrorHandler(answerFailure);
  // Fastify reads text too, which no route takes: it is refused as any other type is.
  app.removeContentTypeParser('text/plain');
  await app.register(fastifyCookie);
  registerAccess(app, { db, proxy, cookieSecure, publicOrigin, now: Date.now });

  // Of an awaited episode's audio, a player goes on with what it began.
  app.addHook('preValidation', (request, _reply, done) => {
    if (request.routeOptions.url !== '/api/media/:ref/tracks/:n') {
      request.params = renameRefs(db, request.params);
      request.query = renameRefs(db, request.query);
      request.body = renameRefs(db, request.body);
    }
    done();
  });
  return app;
}

/** Every route, then the web app under what is left. */
export async function serveRoutes(app: FastifyInstance, deps: RouteDeps): Promise<void> {
  const { db, now, cookieSecure, publicOrigin, commit, version, linker, setupCodeFile } = deps;
  const { reach, sessions, playCounts, positions, plays, lists, imports } = deps;
  const { music, outside, youtube, youtubeSync, requests } = deps;
  const signOn = deps.signOn !== null;
  const { feedAudio } = deps;

  serve(app, health, () => ({
    status: 'ok' as const,
    commit,
    ...(version ? { version } : {}),
    signOn,
    ...(indexDiffers(db) ? { libraryDiffers: true as const } : {}),
    ...(deps.feedEpisodes ? { episodeRadio: true as const } : {}),
  }));
  setupRoutes(app, { db, cookieSecure, setupCodeFile });
  signOnRoutes(app, {
    db,
    cookieSecure,
    signOn: deps.signOn,
    publicOrigin,
    linker,
    random: randomBytes,
    now,
  });
  authRoutes(app, { db, cookieSecure });
  deviceRoutes(app, { db, cookieSecure });
  adminRoutes(app, { db, music });

  youtubeAccountRoutes(app, { db, sync: youtubeSync });
  sessionRoutes(app, { sessions });
  playRoutes(app, {
    db,
    reach,
    sessions,
    open: plays,
    music,
    feedAudio,
    playCounts,
    positions,
    youtube,
    youtubeSync,
    transcodeIdleMs: deps.transcodeIdleMs,
    now,
  });
  bookmarkRoutes(app, { db, reach, now });
  libraryRoutes(app, { db, reach, log: app.log, now });
  itemRoutes(app, {
    db,
    reach,
    sessions,
    music,
    feedAudio,
    albumRequests: requests.steps.has('album'),
  });
  subscriptionRoutes(app, { db, now });
  playedRoutes(app, {
    db,
    reach,
    closePlays: (userId, refKey, before) => plays.closeHeld(userId, refKey, before),
    sessions,
    youtube: youtubeSync,
    now,
  });
  listRoutes(app, { ...lists, sessions, imports });
  browseRoutes(app, { db, reach, now });
  feedRoutes(app, lists);
  lyricsRoutes(app, { db, reach, lyrics: deps.lyrics });
  downloadRoutes(app, { db, reach, sessions, feedAudio, now });
  skipRoutes(app, { db, reach, skips: youtube?.skips ?? null, adverts: deps.adverts });
  const { bookCatalogue, albumCatalogue, showCatalogue } = deps;
  searchRoutes(app, {
    db,
    reach,
    now,
    music,
    outside,
    // A playlist row is listed only while importing could take its tap.
    spotify:
      imports === null || deps.playlists === null
        ? null
        : { source: deps.playlists, importable: imports.available },
    ...(bookCatalogue === null ? {} : { catalogue: bookCatalogue }),
    ...(albumCatalogue === null ? {} : { albumCatalogue }),
    ...(showCatalogue === null ? {} : { shows: showCatalogue }),
  });
  settingsRoutes(app, { db, sessions, now });
  speedRoutes(app, { db });
  requestRoutes(app, requests);
  keepRoutes(app, requests);

  await serveWeb(app, deps.webDistDir, signOn);
}

/** The web app's files and pages, or the API alone where none was built. */
async function serveWeb(app: FastifyInstance, distDir: string, signOn: boolean): Promise<void> {
  if (existsSync(distDir)) {
    // The plugin only lends `reply.sendFile`; the routes are declared here, public, so the
    // access hook has no undeclared route to guess about.
    await app.register(fastifyStatic, {
      root: distDir,
      serve: false,
      index: false,
      cacheControl: false,
      // Built assets carry content hashes, so they can be cached forever; a page names them
      // and must always be revalidated.
      setHeaders(res, path) {
        res.setHeader(
          'Cache-Control',
          isPage(path) ? 'no-cache' : 'public, max-age=31536000, immutable',
        );
      },
    });

    // Each handler sends and returns nothing: a returned reply is awaited, and every await adds
    // close listeners to the response, which a deep link (a missed file, then the not-found
    // handler) piles past Node's warning limit.
    const publicRoute = { config: { access: 'public' as const } };
    retiredWorkerRoute(app);
    // A signed-out visitor opening a page goes to sign in first, keeping where they were going.
    // With no sign-on nobody can sign in, so every page is served as it is.
    const sendPage = (request: FastifyRequest, reply: FastifyReply) => {
      const path = request.url.split('?')[0]!;
      const open = OPEN_PAGES.includes(path);
      if (signOn && request.user === null && !open) {
        const query = new URLSearchParams({ return_to: request.url });
        void reply.redirect(`${SIGN_IN_PAGE}?${query.toString()}`);
        return;
      }
      void reply.sendFile(INDEX_FILE);
    };
    app.get('/', publicRoute, sendPage);
    app.route({
      ...publicRoute,
      method: ['GET', 'HEAD'],
      url: '/*',
      handler: (request, reply) => {
        void reply.sendFile((request.params as { '*': string })['*']);
      },
    });

    // Client-side routes: a browser navigating to a path the server does not know gets the
    // app, which routes it. The access hook lets every not-found request through. Anything else
    // (an API client, a missing asset, any path under /api) gets a JSON 404.
    app.setNotFoundHandler((request, reply) => {
      const api = /^\/api(?:[/?]|$)/.test(request.url);
      if (
        !api &&
        request.method === 'GET' &&
        (request.headers.accept ?? '').includes('text/html')
      ) {
        sendPage(request, reply);
        return;
      }
      void refuse(reply, new Refusal(api ? 'no_such_route' : 'not_found'));
    });
  } else {
    app.setNotFoundHandler((_request, reply) => {
      void refuse(reply, new Refusal('no_such_route'));
    });
    app.log.warn(`No web build at ${distDir}; serving the API only.`);
  }
}
