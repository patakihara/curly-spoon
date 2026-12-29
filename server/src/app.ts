import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import fastifyCookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import { health, mediaRefKey } from '@auralis/schema';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { registerAccess } from './auth/access.js';
import type { SignOn } from './auth/oidc.js';
import { createProxyTrust, type ProxyTrust } from './auth/proxy.js';
import type { CookieSecure } from './config.js';
import { answerFailure, refuseConnection } from './failures.js';
import { scheduleJob } from './jobs/schedule.js';
import type { AlbumCatalogue } from './requests/albums/catalogue.js';
import type { BookCatalogue } from './requests/books/catalogue.js';
import { RequestTurns, Wake } from './requests/job.js';
import type { StepsRegistry } from './requests/steps.js';
import { retiredWorkerRoute } from './retiredWorker.js';
import { serve } from './route.js';
import { adminRoutes } from './routes/admin.js';
import { authRoutes } from './routes/auth.js';
import { bookmarkRoutes } from './routes/bookmarks.js';
import { deviceRoutes } from './routes/devices.js';
import { indexDiffers } from './libraryIndex/store.js';
import { browseRoutes } from './routes/browse.js';
import { feedRoutes } from './routes/feed.js';
import { itemRoutes } from './routes/items.js';
import { playedRoutes } from './routes/played.js';
import { subscriptionRoutes } from './routes/subscriptions.js';
import { libraryRoutes } from './routes/library.js';
import { type ListImports, listRoutes } from './routes/lists.js';
import type { Clock } from './adapters/musicbrainz/client.js';
import type { YtSong } from './adapters/ytmusic/client.js';
import { jellyfinOpens, type ListsContext, readerFor } from './lists/reader.js';
import { freshenInProgress } from './lists/inProgress.js';
import { getUserById } from './store/users.js';
import { ImportJob, type SpotifyReader } from './lists/import/job.js';
import { lyricsRoutes } from './routes/lyrics.js';
import { downloadRoutes } from './routes/downloads.js';
import { skipRoutes } from './routes/skips.js';
import { OpenPlays } from './routes/openPlays.js';
import type { Music } from './music/index.js';
import type { OutsideMusic } from './music/outside.js';
import type { FeedEpisodes } from './podcastRadio/index.js';
import { type PlaybackOptions, playRoutes, type UpstreamAccess } from './routes/play.js';
import { Lyrics } from './lyrics/service.js';
import { IndexLookup } from './queues/lookup.js';
import { Listens } from './queues/listens.js';
import { Positions } from './queues/positions.js';
import { Sessions } from './queues/sessions.js';
import { keepRoutes, songKeeper } from './routes/keep.js';
import { AutoKeep } from './music/autoKeep.js';
import { requestRoutes } from './routes/requests.js';
import { MOST_LIVE_REQUESTS } from './store/requests.js';
import { searchRoutes } from './routes/search.js';
import type { ShowCatalogue } from './search/podcasts.js';
import { renameRefs } from './youtube/awaited.js';
import type { Channels } from './youtube/channels.js';
import type { VideoSkips } from './youtube/skips.js';
import { TURN_EVERY_MS as SYNC_TURN_EVERY_MS, YoutubeSync } from './youtube/sync.js';
import type { SpotifyPlaylistSource } from './search/playlists.js';
import { sessionRoutes } from './routes/sessions.js';
import { settingsRoutes } from './routes/settings.js';
import { setupRoutes } from './routes/setup.js';
import { youtubeAccountRoutes } from './routes/youtubeAccount.js';
import { SIGN_IN_PAGE, signOnRoutes } from './routes/signOn.js';
import type { Db } from './store/connection.js';
import type { Random } from './store/signIn.js';
import { type Linker, upstreamFor } from './upstream/links.js';
import { Reach } from './upstream/reach.js';

export interface BuildAppOptions {
  /** web's build output; `null`, or a path that does not exist, serves no web app. */
  webDistDir: string | null;
  db: Db;
  /** Who may set `X-Forwarded-*`; trusts no one when omitted. */
  proxy?: ProxyTrust;
  cookieSecure?: CookieSecure;
  /** Where browsers load the app from; a signed-in write from elsewhere is refused. */
  publicOrigin?: string | undefined;
  /** Where the one-time setup code was written, removed once it is used. */
  setupCodeFile?: string | null;
  /** The household sign-on; without it the sign-in routes answer 404. */
  signOn?: SignOn | null;
  /** Links each person's upstream accounts at sign-in. */
  linker?: Linker | null;
  /** Acts upstream as each person; without it, playing answers 409. */
  upstreams?: UpstreamAccess | null;
  /** Tracks' lyrics, shared with the lyrics job; by default Jellyfin's alone, LRCLIB off. */
  lyrics?: Lyrics;
  /**
   * The advance job: each medium's steps, how often it runs, and how long the index may lag.
   * Without it, no medium can be requested.
   */
  /** How many of a person's played Jellyfin tracks one read asks for; a default otherwise. */
  playedPageSize?: number;
  requests?: {
    steps: StepsRegistry;
    everyMs: number;
    notIndexedAfterMs: number;
    stepTimeoutMs: number;
    stallAfterMs: number;
    holdAfterMs: number;
    /** How many live requests one person may be on; `MOST_LIVE_REQUESTS` otherwise. */
    maxLive?: number;
    /** What steps built before the app ask a turn through; the app's own otherwise. */
    wake?: Wake;
  };
  /** What Search lists of the books the library lacks, while books can be requested. */
  bookCatalogue?: BookCatalogue;
  /** What Search lists of the albums the library lacks, while albums can be requested. */
  albumCatalogue?: AlbumCatalogue;
  /**
   * YouTube's channels, what players pass over in their episodes, and the media folder those files are
   * seen in; null or absent while off.
   */
  youtube?: { channels: Channels; skips?: VideoSkips | null; mediaDir: string | null } | null;
  /** What Search lists of podcasts, while shows can be requested. */
  showCatalogue?: ShowCatalogue;
  /** How transcodes are held open and their segments waited for. */
  playback?: PlaybackOptions;
  /** Songs from outside the library. Null or absent, a streamed ref is not linked. */
  music?: Music | null;
  /** The radio of an episode, and what plays an episode from its show's feed; null or absent, neither is there. */
  feedEpisodes?: FeedEpisodes | null;
  /** Albums and artists outside the library, while YouTube Music can be asked. */
  outside?: OutsideMusic | null;
  /**
   * Spotify playlist import: the reader, and, in place of `music`'s, YouTube Music's song search,
   * whether streaming is on, and the clock the searches are paced by (as a harness brings). Off
   * when absent, or with neither `music` nor a search.
   */
  spotifyImport?: {
    /** With a summary and covers, a pasted playlist link in Search answers its row. */
    spotify: SpotifyReader & Partial<SpotifyPlaylistSource>;
    search?: (query: string) => Promise<YtSong[]>;
    available?: () => boolean;
    clock?: Clock;
  } | null;
  random?: Random;
  now?: () => number;
  /** The commit the image was built from, reported by the health check; none by default. */
  commit?: string | null;
  /** The release the image is, if it is one, reported beside it. */
  version?: string | null;
  /** Off by default; `true` logs to stdout, a stream to it (for a test). */
  logger?: boolean | { stream: { write(line: string): void } };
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

function loggerOptions(logger: BuildAppOptions['logger']) {
  if (logger === undefined || logger === false) return false;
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

const realClock: Clock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

/**
 * The import job and what its routes ask, or null when import is off. The job goes on with what
 * was queued once the app is ready, and stops after its current place when the app closes.
 */
function listImports(
  options: BuildAppOptions,
  app: FastifyInstance,
  context: ListsContext,
  sessions: Sessions,
): ListImports | null {
  const given = options.spotifyImport ?? null;
  const music = options.music ?? null;
  if (given === null) return null;
  const search = given.search ?? (music === null ? null : (q: string) => music.importSearch(q));
  if (search === null) return null;
  const available = given.available ?? (() => music?.radio.available() ?? false);
  const job = new ImportJob({
    db: options.db,
    spotify: given.spotify,
    search,
    available,
    opens: async (userId) => {
      const user = getUserById(options.db, userId);
      return user === null ? () => false : jellyfinOpens(context, user);
    },
    give: (userId, listId, found) => {
      const user = getUserById(options.db, userId);
      if (user !== null) sessions.giveFound(user, listId, found);
    },
    clock: given.clock ?? realClock,
    log: { warn: (details, message) => app.log.warn(details, message) },
  });
  app.addHook('onReady', async () => {
    job.wake();
  });
  app.addHook('onClose', () => job.stop());
  return { job, spotify: given.spotify, available };
}

export async function buildApp(options: BuildAppOptions): Promise<FastifyInstance> {
  const { db } = options;
  const proxy = options.proxy ?? createProxyTrust([]);
  const cookieSecure = options.cookieSecure ?? 'auto';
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
  await app.register(fastifyCookie);
  registerAccess(app, {
    db,
    proxy,
    cookieSecure,
    publicOrigin: options.publicOrigin,
    now: options.now ?? Date.now,
  });

  // Of an awaited episode's audio, a player goes on with what it began.
  app.addHook('preValidation', (request, _reply, done) => {
    if (request.routeOptions.url !== '/api/media/:ref/tracks/:n') {
      request.params = renameRefs(db, request.params);
      request.query = renameRefs(db, request.query);
      request.body = renameRefs(db, request.body);
    }
    done();
  });

  const commit = options.commit ?? null;
  const signOn = (options.signOn ?? null) !== null;
  serve(app, health, () => ({
    status: 'ok' as const,
    commit,
    ...(options.version ? { version: options.version } : {}),
    signOn,
    ...(indexDiffers(db) ? { libraryDiffers: true as const } : {}),
    ...(options.feedEpisodes ? { episodeRadio: true as const } : {}),
  }));
  setupRoutes(app, { db, cookieSecure, setupCodeFile: options.setupCodeFile ?? null });
  signOnRoutes(app, {
    db,
    cookieSecure,
    signOn: options.signOn ?? null,
    publicOrigin: options.publicOrigin,
    linker: options.linker ?? null,
    random: options.random ?? randomBytes,
    now: options.now ?? Date.now,
  });
  authRoutes(app, { db, cookieSecure });
  deviceRoutes(app, { db, cookieSecure });
  adminRoutes(app, { db, music: options.music ?? null });
  const upstreams = options.upstreams ?? null;
  const plays = new OpenPlays({ now: options.now ?? Date.now });
  const markReach = new Reach(db, upstreams);
  const wake = options.requests?.wake ?? new Wake();
  const requestDeps = {
    db,
    steps: options.requests?.steps ?? new Map(),
    log: app.log,
    now: options.now ?? Date.now,
    // With no steps registered, no step ever runs against this.
    stepTimeoutMs: options.requests?.stepTimeoutMs ?? 0,
    maxLive: options.requests?.maxLive ?? MOST_LIVE_REQUESTS,
    ...(options.showCatalogue === undefined ? {} : { shows: options.showCatalogue }),
    outside: options.outside ?? null,
    channels: options.youtube?.channels ?? null,
  };
  const listens = new Listens({
    db,
    reach: markReach,
    autoKeep: requestDeps.steps.has('song')
      ? new AutoKeep({
          db,
          keep: songKeeper({ ...requestDeps, wake }),
          now: options.now ?? Date.now,
          log: app.log,
        })
      : null,
    log: app.log,
  });
  const positions = new Positions({
    db,
    reach: markReach,
    open: plays,
    listens,
    now: options.now ?? Date.now,
    log: app.log,
  });
  const lists: ListsContext = { db, upstreams, now: options.now ?? Date.now };
  const sessions = new Sessions({
    db,
    lists: async (user, kind, named) => {
      const reader = await readerFor(lists, user, named, kind);
      if (kind === 'mix') await freshenInProgress(reader);
      return reader;
    },
    positions,
    listens,
    streamed: (id) => options.music?.mimeAhead(id) ?? null,
    lookup: new IndexLookup(db, app.log),
    clients: (caller) =>
      upstreams === null
        ? { abs: null, jellyfin: null }
        : upstreamFor({ db, ...upstreams }, caller),
    householdAbs: upstreams?.household?.abs ?? null,
    householdJellyfin: upstreams?.household?.jellyfin ?? null,
    ownReaches: (caller, row) => markReach.reaches(caller, row, true),
    now: options.now ?? Date.now,
    log: app.log,
    // Decision (M2.lists): an episode marked played has its play session closed first, so the
    // session's last sync never lands after the mark and undoes it.
    closePlay: async (caller, ref, before) => {
      await positions.settled(caller, ref);
      await plays.closeHeld(caller.id, mediaRefKey(ref), before);
    },
    // What a Next plays now is fetched ahead, in place of whatever the change left behind.
    onChange: (caller, next) => {
      if (next?.source === 'ytmusic') options.music?.preload(caller.deviceId, next.id);
      else options.music?.cancelPreload(caller.deviceId);
    },
    ...(options.music
      ? {
          ytmusic: {
            available: () => options.music!.radio.available(),
            radio: (id: string) => options.music!.radio.radio(id),
            seedFor: (id: string) => options.music!.radio.seedFor(id),
          },
        }
      : {}),
    ...(options.feedEpisodes ? { spokenRadio: options.feedEpisodes.radio } : {}),
    ...(options.playback?.autoplayWaitMs === undefined
      ? {}
      : { autoplayWaitMs: options.playback.autoplayWaitMs }),
  });
  // Marks still being sent finish before the server's store closes.
  app.addHook('onClose', () => sessions.settled());
  const youtubeSync =
    options.youtube == null || upstreams === null
      ? null
      : new YoutubeSync({
          db,
          key: upstreams.key,
          fetch: upstreams.fetch,
          channels: options.youtube.channels,
          reach: markReach,
          open: plays,
          positions,
          sessions,
          now: options.now ?? Date.now,
          log: app.log,
        });
  if (youtubeSync !== null) {
    const stop = scheduleJob(
      { name: 'youtube-sync', everyMs: SYNC_TURN_EVERY_MS, run: () => youtubeSync.turn() },
      app.log,
    );
    app.addHook('onClose', async () => {
      stop();
      await youtubeSync.stop();
    });
  }
  youtubeAccountRoutes(app, { db, sync: youtubeSync });
  sessionRoutes(app, { sessions });
  playRoutes(app, {
    db,
    upstreams,
    sessions,
    open: plays,
    music: options.music ?? null,
    feedAudio: options.feedEpisodes?.audio ?? null,
    listens,
    positions,
    youtube: options.youtube ?? null,
    youtubeSync,
    ...(options.playback ? { playback: options.playback } : {}),
    ...(options.now ? { now: options.now } : {}),
  });
  bookmarkRoutes(app, {
    db,
    upstreams,
    ...(options.now === undefined ? {} : { now: options.now }),
  });
  libraryRoutes(app, {
    db,
    upstreams,
    log: app.log,
    now: options.now ?? Date.now,
    ...(options.playedPageSize === undefined ? {} : { playedPageSize: options.playedPageSize }),
  });
  itemRoutes(app, {
    db,
    upstreams,
    sessions,
    music: options.music ?? null,
    feedAudio: options.feedEpisodes?.audio ?? null,
    albumRequests: requestDeps.steps.has('album'),
  });
  subscriptionRoutes(app, { db, now: options.now ?? Date.now });
  playedRoutes(app, {
    db,
    upstreams,
    closePlays: (userId, refKey, before) => plays.closeHeld(userId, refKey, before),
    sessions,
    youtube: youtubeSync,
    now: options.now ?? Date.now,
  });
  const imports = listImports(options, app, lists, sessions);
  listRoutes(app, { ...lists, sessions, imports });
  browseRoutes(app, { db, now: options.now ?? Date.now });
  feedRoutes(app, { db, upstreams, now: options.now ?? Date.now });
  const lyrics =
    options.lyrics ??
    new Lyrics({
      db,
      log: { warn: (details, message) => app.log.warn(details, message) },
      lrclib: null,
      now: options.now ?? Date.now,
    });
  lyricsRoutes(app, { db, upstreams, lyrics });
  downloadRoutes(app, { db, upstreams, now: options.now ?? Date.now });
  skipRoutes(app, { db, upstreams, skips: options.youtube?.skips ?? null });
  const spotify = options.spotifyImport?.spotify;
  const playlistSummary = spotify?.playlistSummary?.bind(spotify);
  const cover = spotify?.cover?.bind(spotify);
  searchRoutes(app, {
    db,
    upstreams,
    now: options.now ?? Date.now,
    music: options.music ?? null,
    outside: options.outside ?? null,
    // A playlist row is listed only while importing could take its tap.
    spotify:
      imports === null || playlistSummary === undefined || cover === undefined
        ? null
        : { source: { playlistSummary, cover }, importable: imports.available },
    // A row nothing could take the tap of is not listed.
    ...(options.bookCatalogue !== undefined && options.requests?.steps.has('book') === true
      ? { catalogue: options.bookCatalogue }
      : {}),
    ...(options.albumCatalogue !== undefined && options.requests?.steps.has('album') === true
      ? { albumCatalogue: options.albumCatalogue }
      : {}),
    ...(options.showCatalogue !== undefined && options.requests?.steps.has('podcast') === true
      ? { shows: options.showCatalogue }
      : {}),
  });
  settingsRoutes(app, { db, sessions, now: options.now ?? Date.now });

  requestRoutes(app, { ...requestDeps, wake });
  keepRoutes(app, { ...requestDeps, wake });

  if (options.requests !== undefined) {
    const { everyMs, maxLive: _maxLive, wake: _wake, ...requests } = options.requests;
    const deps = { db, ...requests, log: app.log, now: options.now ?? Date.now };
    const [prompt, slow] = [new RequestTurns(deps, true), new RequestTurns(deps, false)];
    wake.attach(() => prompt.wake());
    const stops = [prompt, slow].map((turns) =>
      scheduleJob({ name: 'requests', everyMs, run: () => turns.tick() }, app.log),
    );
    // A turn still going finishes before the server's store closes.
    app.addHook('onClose', async () => {
      for (const stop of stops) stop();
      wake.attach(null);
      await Promise.all([prompt.stop(), slow.stop()]);
    });
  }

  const distDir = options.webDistDir;
  if (distDir !== null && existsSync(distDir)) {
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
      void reply.code(404).send({ error: api ? 'no_such_route' : 'not_found' });
    });
  } else {
    app.setNotFoundHandler((_request, reply) => {
      void reply.code(404).send({ error: 'no_such_route' });
    });
    app.log.warn(`No web build at ${String(distDir)}; serving the API only.`);
  }

  return app;
}
