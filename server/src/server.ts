/**
 * The one place that builds the server: the database, the upstreams' clients (`services.ts`), what people
 * listen to and ask for, the app on top (`app.ts`), and every job. `main.ts` starts it with the network's
 * `fetch`; anything else that runs the server (a harness on recordings) passes its own `fetch` here and
 * changes nothing else.
 */
import { mkdirSync } from 'node:fs';
import type { Server as HttpServer } from 'node:http';
import { join } from 'node:path';
import { mediaRefKey } from '@auralis/schema';
import type { FastifyInstance } from 'fastify';
import type { AlbumCatalogue } from './catalogues/albums.js';
import { type AlbumPages, OutsideMusic } from './catalogues/outsideMusic.js';
import type { AppConfig } from './config.js';
import { AdvertFinder } from './adverts/finder.js';
import { enclosureFetch } from './adapters/http/publicFetch.js';
import { type AppOptions, createApp, serveRoutes } from './app.js';
import { AutoKeep } from './requests/songs/autoKeep.js';
import type { BookCatalogue } from './catalogues/books.js';
import type { Clock } from './adapters/musicbrainz/client.js';
import { type Db, openDatabase } from './store/connection.js';
import type { FetchLike } from './adapters/http/fetch.js';
import { ImportJob, type SpotifyReader } from './lists/import/job.js';
import { IndexLookup } from './listening/lookup.js';
import { Linker, upstreamFor } from './upstream/links.js';
import type { ListImports } from './routes/lists.js';
import { type ListsContext, jellyfinOpens, readerFor } from './lists/reader.js';
import { Lyrics } from './lyrics/service.js';
import { type MediumSteps, stepsRegistry } from './requests/steps.js';
import { type Music, type MusicLog, ytMusic } from './streaming/index.js';
import { OpenPlays } from './listening/openPlays.js';
import { PlayCounts } from './listening/playCounts.js';
import { Positions } from './listening/positions.js';
import { Reach } from './upstream/reach.js';
import { RequestTurns, Wake } from './requests/job.js';
import { Sessions } from './queues/sessions.js';
import type { ShowCatalogue } from './catalogues/shows.js';
import type { SpotifyPlaylistSource } from './catalogues/playlists.js';
import { YoutubeSync } from './listening/youtubeSync.js';
import type { YtSong } from './adapters/ytmusic/client.js';
import { albumSteps } from './requests/albums/index.js';
import { bookSteps } from './requests/books/index.js';
import { buildServices } from './services.js';
import { createProxyTrust } from './auth/proxy.js';
import { freshenInProgress } from './home/inProgress.js';
import { getUserById, hasAdmin } from './store/users.js';
import { FeedAudio } from './adapters/feed/audio.js';
import { newEpisodesJob } from './libraryIndex/fed.js';
import { indexOneAbsItem } from './libraryIndex/job.js';
import { issueSetupCode } from './store/setupCode.js';
import { jellyfinPeople } from './requests/albums/replace.js';
import { loadSecretKey } from './crypto/secretBox.js';
import { episodeFetch, podcastRadio, forgettingJob } from './recommend/podcastRadio/index.js';
import { podcastSteps } from './requests/podcasts/index.js';
import { refreshSearchItems } from './libraryIndex/searchText.js';
import { songKeeper } from './requests/songs/keep.js';
import { songSteps } from './requests/songs/index.js';
import { youtubeChannels } from './youtube/index.js';
import { Jobs } from './jobs/jobs.js';
import type { ServerJob } from './jobs/schedule.js';
import { browseJob } from './recommend/scheduled.js';
import { chaptersJob } from './chapters/job.js';
import { coversJob } from './covers/job.js';
import { indexJob } from './libraryIndex/scheduled.js';
import { leftShowsJob } from './library/leftShows.js';
import { lyricsJob } from './lyrics/scheduled.js';
import { sessionSweepJob } from './store/signInSessions.js';

export interface Server {
  /** Built and ready, not yet listening. */
  app: FastifyInstance;
  /** YouTube channels' feeds, on their own port, not yet listening; null while channels are off. */
  feeds: { server: HttpServer; port: number } | null;
  /** Closes the app, stops every job, and closes the database. */
  close(): Promise<void>;
}

/** What a harness brings in place of what the configuration names. */
export interface ServerDeps {
  fetch: FetchLike;
  logger?: AppOptions['logger'];
  /** Steps of other media to request; books, albums, songs and shows come from the configuration. */
  steps?: readonly MediumSteps[];
  /** What Search lists of the books, the albums and the shows the library lacks. */
  bookCatalogue?: BookCatalogue;
  albumCatalogue?: AlbumCatalogue;
  showCatalogue?: ShowCatalogue;
  /** Songs from outside the library. */
  music?: (
    log: MusicLog,
    db: Db,
  ) => { music: Music; client?: AlbumPages; job?: ServerJob; stop: () => void | Promise<void> };
  /** Spotify playlist import's reader, song search, and the clock its searches are paced by. */
  spotifyImport?: {
    /** With a summary and covers, a pasted playlist link in Search answers its row. */
    spotify: SpotifyReader & Partial<SpotifyPlaylistSource>;
    search?: (query: string) => Promise<YtSong[]>;
    available?: () => boolean;
    clock?: Clock;
  };
}

const realClock: Clock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

/**
 * The import job and what its routes ask, or null when nothing can name its songs. The job goes on with
 * what was queued once the app is ready.
 */
function listImports(
  given: NonNullable<ServerDeps['spotifyImport']>,
  music: Music | null,
  { app, lists, sessions }: { app: FastifyInstance; lists: ListsContext; sessions: Sessions },
): ListImports | null {
  const { db } = lists;
  const search = given.search ?? (music === null ? null : (q: string) => music.importSearch(q));
  if (search === null) return null;
  const available = given.available ?? (() => music?.radio.available() ?? false);
  const job = new ImportJob({
    db,
    spotify: given.spotify,
    search,
    available,
    opens: async (userId) => {
      const user = getUserById(db, userId);
      return user === null ? () => false : jellyfinOpens(lists, user);
    },
    give: (userId, listId, found) => {
      const user = getUserById(db, userId);
      if (user !== null) sessions.giveFound(user, listId, found);
    },
    clock: given.clock ?? realClock,
    log: app.log,
  });
  app.addHook('onReady', async () => {
    job.wake();
  });
  return { job, spotify: given.spotify, available };
}

export async function assembleServer(config: AppConfig, deps: ServerDeps): Promise<Server> {
  const { fetch } = deps;
  const now = Date.now;
  mkdirSync(config.dataDir, { recursive: true });
  const db = openDatabase(join(config.dataDir, 'auralis.sqlite'));
  refreshSearchItems(db);
  const proxy = createProxyTrust(config.trustProxy);
  await proxy.refresh();
  const { cookieSecure, publicOrigin, mediaDir } = config;
  const app = await createApp({
    db,
    proxy,
    cookieSecure,
    publicOrigin,
    logger: deps.logger ?? true,
  });
  const { log } = app;
  const services = buildServices(config, { db, fetch, log });
  const { musicBrainz } = services;

  // Who acts upstream for whom.
  const key = loadSecretKey({ file: config.secretKeyFile, env: config.secretKey });
  const linker = new Linker({
    db,
    key,
    provisioners: [services.absAdmin, services.jellyfinAdmin].filter((one) => one !== null),
  });
  const upstreams = {
    key,
    config: { absUrl: config.abs?.url, jellyfinUrl: config.jellyfin?.url },
    fetch,
    linker,
    household: { abs: services.abs, jellyfin: services.jellyfin },
  };
  const reach = new Reach(db, upstreams, now);
  const jellyfinAs = (userId: string) => {
    const user = getUserById(db, userId);
    return user === null ? null : upstreamFor({ db, ...upstreams }, user).jellyfin;
  };

  // What is found and played outside the library.
  const streamed = deps.music?.(log, db) ?? ytMusic(config, { db, fetch, log, now });
  const music = streamed?.music ?? null;
  // Albums and artists come from YouTube Music, as songs do; MusicBrainz says which album to request.
  const outside =
    streamed?.client === undefined
      ? null
      : new OutsideMusic({ client: streamed.client, db, now, log, musicBrainz });
  // Channels play through the songs' extractor and cache, so they are off without it.
  const adverts =
    mediaDir === null
      ? null
      : new AdvertFinder({
          db,
          folder: join(mediaDir, 'Podcasts'),
          fetchEnclosure: enclosureFetch({}),
          ownOrigin: config.feeds?.origin ?? null,
          now,
          log,
        });
  const youtube =
    music === null
      ? null
      : youtubeChannels(config, {
          db,
          client: services.youtube,
          sponsorblock: services.sponsorblock,
          music,
          log,
          now,
          ...(services.abs === null
            ? {}
            : {
                reindex: async (showId: string) => {
                  await indexOneAbsItem(db, services.abs!, showId, now(), services.feeds);
                },
              }),
        });
  const channels = youtube?.channels ?? null;

  // What can be asked for. A medium with no steps here cannot be requested.
  const wake = new Wake();
  const books = bookSteps(config, { db, log, now, services });
  const albums = albumSteps(config, {
    db,
    log,
    now,
    services,
    // An album's import carries each person's plays onto its tracks, acting as them.
    people: () => jellyfinPeople(db, jellyfinAs),
    ...(outside === null ? {} : { match: (id: string) => outside.match(id) }),
    youtube: outside === null || music === null ? null : { pages: outside, music },
  });
  const songs = songSteps(config, { db, log, services, music, wake: () => wake.now() });
  const podcasts = podcastSteps(config, { db, now, log, services, channels });
  const canRequest = (one: object): one is { steps: MediumSteps } => 'steps' in one;
  const steps = stepsRegistry([
    ...(deps.steps ?? []),
    ...[books, albums, songs, podcasts].filter(canRequest).map((one) => one.steps),
  ]);
  const catalogues = {
    book: deps.bookCatalogue ?? ('steps' in books ? books.catalogue : null),
    album: deps.albumCatalogue ?? ('steps' in albums ? albums.catalogue : null),
    show: deps.showCatalogue ?? ('steps' in podcasts ? podcasts.catalogue : null),
  };
  const requests = {
    db,
    steps,
    log,
    now,
    stepTimeoutMs: config.requests.stepTimeoutSeconds * 1_000,
    maxLive: config.requests.maxLive,
    ...(catalogues.show === null ? {} : { shows: catalogues.show }),
    outside,
    channels,
    wake,
  };
  const feed = episodeFetch();
  const feedAudio = new FeedAudio(feed, now);
  const feedEpisodes =
    'steps' in podcasts
      ? podcastRadio({
          db,
          feed,
          audio: feedAudio,
          itunes: services.itunes,
          applePodcasts: services.applePodcasts,
          now,
          log,
        })
      : null;

  // What each person listens to, on which device.
  const plays = new OpenPlays({ now });
  const playCounts = new PlayCounts({
    db,
    reach,
    autoKeep: steps.has('song') ? new AutoKeep({ db, keep: songKeeper(requests), now, log }) : null,
    now,
    log,
  });
  const positions = new Positions({ db, reach, open: plays, playCounts, now, log });
  const lists: ListsContext = { db, reach, now };
  const sessions = new Sessions({
    db,
    lists: async (user, kind, named) => {
      const reader = await readerFor(lists, user, named, kind);
      if (kind === 'mix') await freshenInProgress(reader);
      return reader;
    },
    positions,
    playCounts,
    streamed: (id) => music?.mimeAhead(id) ?? null,
    lookup: new IndexLookup(db, log),
    reach,
    now,
    log,
    // Decision (M2.lists): an episode marked played has its play session closed first, so the
    // session's last sync never lands after the mark and undoes it.
    closePlay: async (caller, ref, before) => {
      await positions.settled(caller, ref);
      await plays.closeHeld(caller.id, mediaRefKey(ref), before);
    },
    // What a Next plays now is fetched ahead, in place of whatever the change left behind.
    onChange: (caller, next) => {
      if (next?.source === 'ytmusic') music?.preload(caller.deviceId, next.id);
      else music?.cancelPreload(caller.deviceId);
    },
    ...(music === null
      ? {}
      : {
          ytmusic: {
            available: () => music.radio.available(),
            radio: (id: string) => music.radio.radio(id),
            seedFor: (id: string) => music.radio.seedFor(id),
          },
        }),
    ...(feedEpisodes === null ? {} : { spokenRadio: feedEpisodes.radio }),
  });
  const youtubeSync =
    channels === null
      ? null
      : new YoutubeSync({
          db,
          key,
          fetch,
          channels,
          reach,
          open: plays,
          positions,
          sessions,
          now,
          log,
        });
  const spotifyImport = deps.spotifyImport ?? { spotify: services.spotify };
  const imports = listImports(spotifyImport, music, { app, lists, sessions });
  const { spotify } = spotifyImport;
  const playlistSummary = spotify.playlistSummary?.bind(spotify);
  const cover = spotify.cover?.bind(spotify);

  // One lyrics service for the route and the backfill.
  const lyrics = new Lyrics({ db, log, lrclib: services.lrclib, now });

  const setupCodeFile = join(config.dataDir, 'setup-code');
  await serveRoutes(app, {
    db,
    now,
    webDistDir: config.webDistDir,
    cookieSecure,
    publicOrigin,
    commit: config.commit,
    version: config.version,
    setupCodeFile,
    signOn: services.signOn,
    linker,
    reach,
    plays,
    playCounts,
    positions,
    sessions,
    lists,
    imports,
    playlists:
      playlistSummary === undefined || cover === undefined ? null : { playlistSummary, cover },
    transcodeIdleMs: config.playIdleMinutes * 60_000,
    music,
    outside,
    feedEpisodes,
    feedAudio,
    youtube:
      youtube === null ? null : { channels: youtube.channels, skips: youtube.skips, mediaDir },
    adverts,
    youtubeSync,
    lyrics,
    requests,
    bookCatalogue: steps.has('book') ? catalogues.book : null,
    albumCatalogue: steps.has('album') ? catalogues.album : null,
    showCatalogue: steps.has('podcast') ? catalogues.show : null,
  });

  if ('off' in books) log.info({ missing: books.off }, 'Books cannot be requested');
  if ('off' in albums) log.info({ missing: albums.off }, 'Albums cannot be requested');
  if ('off' in songs) log.info({ missing: songs.off }, 'Songs cannot be kept');
  if (youtube === null)
    log.info({ missing: 'FEEDS_ORIGIN' }, 'YouTube channels cannot be followed');
  if ('off' in podcasts) log.info({ missing: podcasts.off }, 'Shows cannot be requested');

  if (!hasAdmin(db)) {
    issueSetupCode(db, setupCodeFile);
    log.info(`No admin yet: the one-time setup code is in ${setupCodeFile}`);
  }

  const jobs = new Jobs(log);
  jobs.add(sessionSweepJob(db));
  jobs.add(plays.sweepJob());
  jobs.add(youtubeSync?.job() ?? null);
  const turnDeps = {
    ...requests,
    notIndexedAfterMs: config.requests.notIndexedAfterHours * 3_600_000,
    stallAfterMs: config.requests.stallAfterMinutes * 60_000,
    holdAfterMs: config.requests.holdAfterMinutes * 60_000,
  };
  const [prompt, slow] = [new RequestTurns(turnDeps, true), new RequestTurns(turnDeps, false)];
  wake.attach(() => prompt.wake());
  for (const turns of [prompt, slow]) {
    const everyMs = config.requests.everySeconds * 1_000;
    jobs.add({ name: 'requests', everyMs, run: () => turns.tick() });
  }

  const { abs, jellyfin } = services;
  const audible = 'steps' in books ? books.audible : null;
  jobs.add(streamed?.job ?? null);
  jobs.add(indexJob(config, { db, abs, jellyfin, feeds: services.feeds, log }));
  jobs.add(
    browseJob(config, {
      db,
      reach,
      music,
      audible,
      itunes: 'steps' in podcasts ? services.itunes : null,
      applePodcasts: services.applePodcasts,
      musicBrainz: 'steps' in albums ? musicBrainz : null,
      log,
    }),
  );
  jobs.add(chaptersJob(config, { db, abs, audible, log }));
  jobs.add(coversJob({ db, musicBrainz, coverArt: services.coverArt, log }));
  jobs.add(leftShowsJob(config, { db, abs: services.absAdmin, log }));
  jobs.add(lyricsJob(config, { db, jellyfin, lyrics, log }));
  if (abs !== null) jobs.add(newEpisodesJob({ db, feed, now, log }));
  jobs.add(forgettingJob(db));
  jobs.add(youtube?.job ?? null);
  jobs.add(adverts?.job() ?? null);

  // What is under way ends before the store closes, the last to begin first.
  app.addHook('onClose', async () => {
    const stopped = jobs.stop();
    wake.attach(null);
    // In order, and each whatever became of the one before.
    const steps: [part: string, end: () => Promise<unknown> | undefined][] = [
      ['requests', () => Promise.all([prompt.stop(), slow.stop()])],
      ['imports', () => imports?.job.stop()],
      ['open plays', () => plays.closeAll()],
      ['YouTube sync', () => youtubeSync?.stop()],
      ['marks being sent', () => sessions.settled()],
      ['jobs', () => stopped],
    ];
    for (const [part, end] of steps)
      try {
        await end();
      } catch (err) {
        log.error({ err, part }, 'did not stop cleanly');
      }
  });

  return {
    app,
    feeds: youtube === null ? null : { server: youtube.server, port: youtube.port },
    async close() {
      await app.close();
      youtube?.server.close();
      youtube?.server.closeAllConnections();
      await streamed?.stop();
      db.close();
      log.info('Database closed');
    },
  };
}
