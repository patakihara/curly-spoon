/**
 * The whole server from its configuration: the database, the sign-on, each upstream's
 * provisioner, the app with its request job and Spotify import job, the library index job, the chapters job, the covers job, the job deleting shows nobody follows, the lyrics backfill and the extractor's update, wired as they run. `main.ts` starts it with the network's `fetch`;
 * anything else that runs the server (a harness on recordings) passes its own `fetch` here and
 * changes nothing else.
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Server as HttpServer } from 'node:http';
import type { FastifyInstance } from 'fastify';
import { AbsClient } from './adapters/audiobookshelf/client.js';
import { AbsProvisioner } from './adapters/audiobookshelf/provision.js';
import { CoverArtClient } from './adapters/coverart/client.js';
import { startLeftShows } from './library/leftShows.js';
import { feedReader } from './adapters/feed/client.js';
import { feedFetch } from './adapters/http/publicFetch.js';
import type { FetchLike } from './adapters/http/fetch.js';
import { JellyfinClient } from './adapters/jellyfin/client.js';
import {
  SPOTIFY_EMBED_URL,
  SPOTIFY_SPCLIENT_URL,
  SpotifyClient,
} from './adapters/spotify/client.js';
import { JellyfinProvisioner } from './adapters/jellyfin/quickConnect.js';
import { type BuildAppOptions, buildApp } from './app.js';
import { OidcClient } from './auth/oidc.js';
import { createProxyTrust } from './auth/proxy.js';
import { startBrowseJob } from './recommend/start.js';
import { startChaptersJob } from './chapters/job.js';
import { startCoversJob } from './covers/job.js';
import type { AppConfig } from './config.js';
import { loadSecretKey } from './crypto/secretBox.js';
import { indexOneAbsItem } from './libraryIndex/job.js';
import { refreshSearchItems } from './libraryIndex/searchText.js';
import { startIndexJob } from './libraryIndex/start.js';
import { lyricsService, startLyricsJob } from './lyrics/start.js';
import { type Music, type MusicLog, ytMusic } from './streaming/index.js';
import { albumSteps } from './requests/albums/index.js';
import { jellyfinPeople } from './requests/albums/replace.js';
import type { AlbumCatalogue } from './catalogues/albums.js';
import { bookSteps } from './requests/books/index.js';
import { Wake } from './requests/job.js';
import { type AlbumPages, OutsideMusic } from './catalogues/outsideMusic.js';
import { musicBrainzOf } from './requests/musicBrainz.js';
import { podcastRadio, startForgetting } from './recommend/podcastRadio/index.js';
import { podcastSteps } from './requests/podcasts/index.js';
import type { ShowCatalogue } from './catalogues/shows.js';
import { prowlarrOf } from './requests/prowlarr.js';
import { songSteps } from './requests/songs/index.js';
import type { BookCatalogue } from './catalogues/books.js';
import { type MediumSteps, stepsRegistry } from './requests/steps.js';
import type { Upstreams } from './upstream/links.js';
import { readSecretFile } from './secretFile.js';
import { type Db, openDatabase } from './store/connection.js';
import { startSessionSweep } from './store/signInSessions.js';
import { spotifyTrackCache } from './store/spotifyTracks.js';
import { issueSetupCode } from './store/setupCode.js';
import { getUserById, hasAdmin } from './store/users.js';
import { Linker, type Provisioner, upstreamFor } from './upstream/links.js';
import { Reach } from './upstream/reach.js';
import type { ChannelsDeps } from './youtube/channels.js';
import { youtubeChannels } from './youtube/index.js';

export interface Server {
  /** Built and ready, not yet listening. */
  app: FastifyInstance;
  /** YouTube channels' feeds, on their own port, not yet listening; null while channels are off. */
  feeds: { server: HttpServer; port: number } | null;
  /** Closes the app, stops the session sweep and every job, and closes the database. */
  close(): Promise<void>;
}

/**
 * Auralis's own clients, which act where a person's own account does not reach: the listen-only
 * Audiobookshelf key, and Jellyfin's API key.
 */
function householdClients(config: AppConfig, fetch: FetchLike): Upstreams {
  const { abs, jellyfin, index } = config;
  return {
    abs:
      abs === null || index.absKeyFile === null
        ? null
        : new AbsClient({
            baseUrl: abs.url,
            token: readSecretFile(index.absKeyFile, 'ABS_API_KEY'),
            fetch,
          }),
    jellyfin:
      jellyfin === null
        ? null
        : new JellyfinClient({
            baseUrl: jellyfin.url,
            token: readSecretFile(jellyfin.keyFile, 'JELLYFIN_API_KEY'),
            fetch,
            serverKey: true,
          }),
  };
}

export async function assembleServer(
  config: AppConfig,
  deps: {
    fetch: FetchLike;
    logger?: BuildAppOptions['logger'];
    /** Steps of other media to request, as a harness brings; books, albums and songs come from the configuration. */
    steps?: readonly MediumSteps[];
    /** What Search lists of the books the library lacks, in place of the configured one. */
    bookCatalogue?: BookCatalogue;
    /** What Search lists of the albums the library lacks, in place of the configured one. */
    albumCatalogue?: AlbumCatalogue;
    /** What Search lists of the shows the household lacks, in place of the configured one. */
    showCatalogue?: ShowCatalogue;
    /** Songs from outside the library, in place of the configured extractor, as a harness brings. */
    music?: (
      log: MusicLog,
      db: Db,
    ) => { music: Music; client?: AlbumPages; stop: () => void | Promise<void> };
    /** Spotify playlist import's reader, search and pace, in place of Spotify's own, as a harness brings. */
    spotifyImport?: NonNullable<BuildAppOptions['spotifyImport']>;
  },
): Promise<Server> {
  const { fetch } = deps;
  mkdirSync(config.dataDir, { recursive: true });
  const db = openDatabase(join(config.dataDir, 'auralis.sqlite'));
  refreshSearchItems(db);
  const stopSessionSweep = startSessionSweep(db);
  const proxy = createProxyTrust(config.trustProxy);
  await proxy.refresh();

  const secretKey = loadSecretKey({ file: config.secretKeyFile, env: config.secretKey });

  const signOn =
    config.oidc === null
      ? null
      : new OidcClient({
          issuer: config.oidc.issuer,
          clientId: config.oidc.clientId,
          clientSecret: readSecretFile(config.oidc.clientSecretFile, 'OIDC_CLIENT_SECRET'),
          redirectUri: config.oidc.redirectUri,
          fetch,
          now: Date.now,
        });

  const provisioners: Provisioner[] = [];
  const absProvisioner =
    config.abs === null
      ? null
      : new AbsProvisioner({
          baseUrl: config.abs.url,
          provisionKey: readSecretFile(config.abs.keyFile, 'ABS_PROVISION_KEY'),
          fetch,
        });
  if (absProvisioner !== null) provisioners.push(absProvisioner);
  if (config.jellyfin !== null) {
    provisioners.push(
      new JellyfinProvisioner({
        baseUrl: config.jellyfin.url,
        apiKey: readSecretFile(config.jellyfin.keyFile, 'JELLYFIN_API_KEY'),
        fetch,
      }),
    );
  }
  const linker = new Linker({ db, key: secretKey, provisioners });

  // One lyrics service for the route and the backfill; it logs through the app once built.
  const lyrics = lyricsService(config, {
    db,
    fetch,
    log: { warn: (details, message) => app.log.warn(details, message) },
  });

  // One Prowlarr, so books and albums ask the indexers' sites one at a time, the gap apart.
  const prowlarr = prowlarrOf(config, fetch);
  const books = bookSteps(config, {
    db,
    fetch,
    log: { error: (details, message) => app.log.error(details, message) },
    now: Date.now,
    prowlarr,
  });

  // An album's import carries each person's plays onto its tracks, acting as them.
  const upstreamConfig = { absUrl: config.abs?.url, jellyfinUrl: config.jellyfin?.url };
  const jellyfinAs = (userId: string) => {
    const user = getUserById(db, userId);
    return user === null
      ? null
      : upstreamFor({ db, key: secretKey, config: upstreamConfig, fetch, linker }, user).jellyfin;
  };
  // One MusicBrainz client, so songs and albums wait in one queue for its one call a second.
  const musicBrainz = musicBrainzOf(config, fetch);
  // Makes no upstream call at start, so a server with no network still starts.
  const musicLog: MusicLog & Pick<ChannelsDeps['log'], 'info'> = {
    info: (details, message) => app.log.info(details, message),
    warn: (details, message) => app.log.warn(details, message),
    error: (details, message) => app.log.error(details, message),
  };
  const streamed =
    deps.music?.(musicLog, db) ?? ytMusic(config, { db, fetch, log: musicLog, now: Date.now });

  // Albums and artists come from YouTube Music, as songs do; MusicBrainz says which album to request.
  const outside =
    streamed?.client === undefined
      ? null
      : new OutsideMusic({
          client: streamed.client,
          db,
          now: Date.now,
          log: musicLog,
          musicBrainz,
        });

  const albums = albumSteps(config, {
    db,
    fetch,
    log: { error: (details, message) => app.log.error(details, message) },
    now: Date.now,
    people: () => jellyfinPeople(db, jellyfinAs),
    musicBrainz,
    prowlarr,
    ...(outside === null ? {} : { match: (id: string) => outside.match(id) }),
    youtube:
      outside === null || streamed === null ? null : { pages: outside, music: streamed.music },
  });

  /** Reads the feed of a show the household holds, its own YouTube channels' included. */
  const feeds = feedReader(feedFetch({ ownOrigin: config.feeds?.origin }));
  const household = householdClients(config, fetch);
  // Channels play through the songs' extractor and cache, so they are off without it.
  const youtube =
    streamed === null
      ? null
      : youtubeChannels(config, {
          db,
          fetch,
          music: streamed.music,
          log: musicLog,
          now: Date.now,
          ...(household.abs === null
            ? {}
            : {
                reindex: async (showId: string) => {
                  await indexOneAbsItem(db, household.abs!, showId, Date.now(), feeds);
                },
              }),
        });

  const podcasts = podcastSteps(config, {
    db,
    fetch,
    now: Date.now,
    log: { error: (details, message) => app.log.error(details, message) },
    channels: youtube?.channels ?? null,
  });

  // The song steps wake the job, which only the app starts.
  const wake = new Wake();
  const songs = songSteps(config, {
    db,
    fetch,
    log: { error: (details, message) => app.log.error(details, message) },
    music: streamed?.music ?? null,
    wake: () => wake.now(),
    musicBrainz,
  });

  // One Spotify reader for the server, so every import waits in its one queue; it asks nothing
  // until an import is made.
  const spotify = new SpotifyClient({
    embedUrl: SPOTIFY_EMBED_URL,
    spclientUrl: SPOTIFY_SPCLIENT_URL,
    fetch,
    cache: spotifyTrackCache(db, { now: Date.now }),
    log: (line) => app.log.warn(line),
  });

  const feedEpisodes =
    'steps' in podcasts
      ? podcastRadio({
          db,
          fetch,
          itunes: podcasts.itunes,
          now: Date.now,
          log: { warn: (details, message) => app.log.warn(details, message) },
        })
      : null;

  const setupCodeFile = join(config.dataDir, 'setup-code');
  const upstreams = { key: secretKey, config: upstreamConfig, fetch, linker, household };
  const app = await buildApp({
    webDistDir: config.webDistDir,
    db,
    proxy,
    cookieSecure: config.cookieSecure,
    publicOrigin: config.publicOrigin,
    commit: config.commit,
    version: config.version,
    setupCodeFile,
    signOn,
    linker,
    upstreams,
    playback: { idleMs: config.playIdleMinutes * 60_000 },
    music: streamed?.music ?? null,
    feedEpisodes,
    outside,
    youtube:
      youtube === null
        ? null
        : {
            channels: youtube.channels,
            skips: youtube.skips,
            mediaDir: config.books.mediaDir,
          },
    spotifyImport: deps.spotifyImport ?? { spotify },
    lyrics,
    // A medium with no steps here cannot be requested.
    requests: {
      steps: stepsRegistry([
        ...(deps.steps ?? []),
        ...('steps' in books ? [books.steps] : []),
        ...('steps' in albums ? [albums.steps] : []),
        ...('steps' in songs ? [songs.steps] : []),
        ...('steps' in podcasts ? [podcasts.steps] : []),
      ]),
      wake,
      everyMs: config.requests.everySeconds * 1_000,
      notIndexedAfterMs: config.requests.notIndexedAfterHours * 3_600_000,
      stepTimeoutMs: config.requests.stepTimeoutSeconds * 1_000,
      stallAfterMs: config.requests.stallAfterMinutes * 60_000,
      holdAfterMs: config.requests.holdAfterMinutes * 60_000,
      maxLive: config.requests.maxLive,
    },
    ...(deps.bookCatalogue !== undefined
      ? { bookCatalogue: deps.bookCatalogue }
      : 'steps' in books
        ? { bookCatalogue: books.catalogue }
        : {}),
    ...(deps.albumCatalogue !== undefined
      ? { albumCatalogue: deps.albumCatalogue }
      : 'steps' in albums
        ? { albumCatalogue: albums.catalogue }
        : {}),
    ...(deps.showCatalogue !== undefined
      ? { showCatalogue: deps.showCatalogue }
      : 'steps' in podcasts
        ? { showCatalogue: podcasts.catalogue }
        : {}),
    logger: deps.logger ?? true,
  });

  if ('off' in books) app.log.info({ missing: books.off }, 'Books cannot be requested');
  if ('off' in albums) app.log.info({ missing: albums.off }, 'Albums cannot be requested');
  if ('off' in songs) app.log.info({ missing: songs.off }, 'Songs cannot be kept');
  if (youtube === null)
    app.log.info({ missing: 'FEEDS_ORIGIN' }, 'YouTube channels cannot be followed');
  if ('off' in podcasts) app.log.info({ missing: podcasts.off }, 'Shows cannot be requested');

  if (!hasAdmin(db)) {
    issueSetupCode(db, setupCodeFile);
    app.log.info(`No admin yet: the one-time setup code is in ${setupCodeFile}`);
  }

  const stopIndexJob = startIndexJob(config, { db, fetch, feeds, log: app.log });
  const stopBrowseJob = startBrowseJob(config, {
    db,
    reach: new Reach(db, upstreams, Date.now),
    fetch,
    music: streamed?.music ?? null,
    audible: 'steps' in books ? books.audible : null,
    itunes: 'steps' in podcasts ? podcasts.itunes : null,
    musicBrainz: 'steps' in albums ? musicBrainz : null,
    log: app.log,
  });
  const stopChaptersJob = startChaptersJob(config, {
    db,
    abs: household.abs,
    audible: 'steps' in books ? books.audible : null,
    log: app.log,
  });
  const { coverArtUrl } = config.songs;
  const stopCoversJob = startCoversJob({
    db,
    musicBrainz,
    coverArt: coverArtUrl === null ? null : new CoverArtClient({ baseUrl: coverArtUrl, fetch }),
    log: app.log,
  });
  const stopLeftShows = startLeftShows(config, { db, abs: absProvisioner, log: app.log });
  const stopLyricsJob = startLyricsJob(config, { db, fetch, lyrics, log: app.log });

  const stopForgetting = startForgetting(db, app.log);

  const stopYoutube = youtube?.start(app.log) ?? (() => undefined);

  return {
    app,
    feeds: youtube === null ? null : { server: youtube.server, port: youtube.port },
    async close() {
      await app.close();
      stopYoutube();
      stopForgetting();
      stopSessionSweep();
      stopIndexJob();
      stopBrowseJob();
      stopChaptersJob();
      stopCoversJob();
      stopLeftShows();
      stopLyricsJob();
      await streamed?.stop();
      db.close();
      app.log.info('Database closed');
    },
  };
}
