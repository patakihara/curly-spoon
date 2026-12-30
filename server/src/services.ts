/**
 * Every upstream and public service the server asks, each client made once from the configuration, so
 * what paces its own calls paces all of them. Null where the configuration leaves it out; the features
 * say for themselves what they lack (`requests/books/index.ts` and its like).
 *
 * An Audiobookshelf or Jellyfin key that cannot be read stops the start. Prowlarr's, qBittorrent's and
 * PodcastIndex's only turn that service off. YouTube Music is asked by what streams its songs, which
 * makes its client (`streaming/index.ts`). Nothing here calls anything as it is made.
 */
import { APPLE_PODCASTS_URL, ApplePodcastsClient } from './adapters/applepodcasts/client.js';
import { AudibleClient } from './adapters/audible/client.js';
import { AbsClient } from './adapters/audiobookshelf/client.js';
import { AbsProvisioner } from './adapters/audiobookshelf/provision.js';
import { AudnexusClient } from './adapters/audnexus/client.js';
import { CoverArtClient } from './adapters/coverart/client.js';
import { type Feed, feedReader } from './adapters/feed/client.js';
import type { FetchLike } from './adapters/http/fetch.js';
import { feedFetch } from './adapters/http/publicFetch.js';
import { ITUNES_URL, ItunesClient } from './adapters/itunes/client.js';
import { JellyfinClient } from './adapters/jellyfin/client.js';
import { JellyfinProvisioner } from './adapters/jellyfin/quickConnect.js';
import { LRCLIB_USER_AGENT, LrclibClient } from './adapters/lrclib/client.js';
import { MUSICBRAINZ_USER_AGENT, MusicBrainzClient } from './adapters/musicbrainz/client.js';
import { PODCASTINDEX_URL, PodcastIndexClient } from './adapters/podcastindex/client.js';
import { ProwlarrClient } from './adapters/prowlarr/client.js';
import { SharedProwlarr } from './adapters/prowlarr/shared.js';
import { QbittorrentClient } from './adapters/qbittorrent/client.js';
import { SponsorblockClient } from './adapters/sponsorblock/client.js';
import {
  SPOTIFY_EMBED_URL,
  SPOTIFY_SPCLIENT_URL,
  SpotifyClient,
} from './adapters/spotify/client.js';
import { YOUTUBE_URL, YoutubeClient } from './adapters/youtube/client.js';
import { OidcClient } from './auth/oidc.js';
import type { AppConfig } from './config.js';
import { readSecretFile } from './secretFile.js';
import type { Db } from './store/connection.js';
import { spotifyTrackCache } from './store/spotifyTracks.js';

export interface Services {
  /** The household sign-on. */
  signOn: OidcClient | null;
  /** Audiobookshelf with Auralis's own listen-only key, for where a person's account does not reach. */
  abs: AbsClient | null;
  /** Audiobookshelf's admin side: accounts, their keys, and the podcasts it holds. */
  absAdmin: AbsProvisioner | null;
  /** Jellyfin with its API key. */
  jellyfin: JellyfinClient | null;
  /** Jellyfin's admin side: accounts and their sessions. */
  jellyfinAdmin: JellyfinProvisioner | null;
  /** The indexers' sites, asked one at a time, the gap apart, by books and albums alike. */
  prowlarr: SharedProwlarr | null;
  qbittorrent: QbittorrentClient | null;
  audible: AudibleClient | null;
  audnexus: AudnexusClient | null;
  /** Asked about once a second, songs, albums, Browse and covers all in its one queue. */
  musicBrainz: MusicBrainzClient | null;
  coverArt: CoverArtClient | null;
  lrclib: LrclibClient | null;
  itunes: ItunesClient;
  applePodcasts: ApplePodcastsClient;
  podcastIndex: PodcastIndexClient | null;
  /** Reads the feed of a podcast the household holds, its own YouTube channels' included. */
  feeds: (url: string) => Promise<Feed>;
  youtube: YoutubeClient;
  sponsorblock: SponsorblockClient | null;
  /** Every playlist import waits in its one queue. */
  spotify: SpotifyClient;
}

export interface ServicesLog {
  error: (details: Record<string, unknown>, message: string) => void;
  warn: (details: Record<string, unknown> | string, message?: string) => void;
}

/** `make` with the keys `names` in the file, or null when one of them is not there to read. */
function withKeys<T>(
  file: string,
  names: readonly string[],
  make: (keys: string[]) => T,
): T | null {
  let keys: string[];
  try {
    keys = names.map((name) => readSecretFile(file, name));
  } catch {
    return null;
  }
  return make(keys);
}

const at = <T>(baseUrl: string | null, make: (baseUrl: string) => T): T | null =>
  baseUrl === null ? null : make(baseUrl);

export function buildServices(
  config: AppConfig,
  deps: { db: Db; fetch: FetchLike; log: ServicesLog },
): Services {
  const { db, fetch, log } = deps;
  const { oidc, abs, absListenKeyFile, jellyfin, prowlarr, qbittorrent } = config;
  const absKey = abs && readSecretFile(abs.keyFile, 'ABS_PROVISION_KEY');
  const listenKey = absListenKeyFile && readSecretFile(absListenKeyFile, 'ABS_API_KEY');
  const jellyfinKey = jellyfin && readSecretFile(jellyfin.keyFile, 'JELLYFIN_API_KEY');

  const podcastIndex =
    config.podcastIndexKeyFile &&
    withKeys(
      config.podcastIndexKeyFile,
      ['PODCASTINDEX_API_KEY', 'PODCASTINDEX_API_SECRET'],
      ([key = '', secret = '']) =>
        new PodcastIndexClient({ baseUrl: PODCASTINDEX_URL, key, secret, fetch }),
    );
  if (config.podcastIndexKeyFile && !podcastIndex)
    log.error({}, 'PodcastIndex is off: PODCASTINDEX_KEY_FILE lacks its key or secret');

  return {
    signOn:
      oidc &&
      new OidcClient({
        issuer: oidc.issuer,
        clientId: oidc.clientId,
        clientSecret: readSecretFile(oidc.clientSecretFile, 'OIDC_CLIENT_SECRET'),
        redirectUri: oidc.redirectUri,
        fetch,
        now: Date.now,
      }),
    abs: abs && listenKey ? new AbsClient({ baseUrl: abs.url, token: listenKey, fetch }) : null,
    absAdmin:
      abs && absKey ? new AbsProvisioner({ baseUrl: abs.url, provisionKey: absKey, fetch }) : null,
    jellyfin:
      jellyfin && jellyfinKey
        ? new JellyfinClient({ baseUrl: jellyfin.url, token: jellyfinKey, fetch, serverKey: true })
        : null,
    jellyfinAdmin:
      jellyfin && jellyfinKey
        ? new JellyfinProvisioner({ baseUrl: jellyfin.url, apiKey: jellyfinKey, fetch })
        : null,
    prowlarr:
      prowlarr &&
      withKeys(prowlarr.keyFile, ['PROWLARR_API_KEY'], ([apiKey = '']) => {
        return new SharedProwlarr(new ProwlarrClient({ baseUrl: prowlarr.url, apiKey, fetch }));
      }),
    qbittorrent:
      qbittorrent &&
      withKeys(qbittorrent.keyFile, ['QBITTORRENT_API_KEY'], ([apiKey = '']) => {
        return new QbittorrentClient({ baseUrl: qbittorrent.url, apiKey, fetch });
      }),
    audible: at(config.audibleUrl, (baseUrl) => new AudibleClient({ baseUrl, fetch })),
    audnexus: at(config.audnexusUrl, (baseUrl) => new AudnexusClient({ baseUrl, fetch })),
    musicBrainz: at(
      config.musicBrainzUrl,
      (baseUrl) => new MusicBrainzClient({ baseUrl, fetch, userAgent: MUSICBRAINZ_USER_AGENT }),
    ),
    coverArt: at(config.coverArtUrl, (baseUrl) => new CoverArtClient({ baseUrl, fetch })),
    lrclib: at(
      config.lrclibUrl,
      (baseUrl) => new LrclibClient({ baseUrl, fetch, userAgent: LRCLIB_USER_AGENT }),
    ),
    itunes: new ItunesClient({ baseUrl: ITUNES_URL, fetch }),
    applePodcasts: new ApplePodcastsClient({ baseUrl: APPLE_PODCASTS_URL, fetch }),
    podcastIndex: podcastIndex || null,
    feeds: feedReader(feedFetch({ ownOrigin: config.feeds?.origin })),
    youtube: new YoutubeClient({ baseUrl: YOUTUBE_URL, fetch, now: Date.now }),
    sponsorblock: at(
      config.sponsorblockUrl,
      (baseUrl) => new SponsorblockClient({ baseUrl, fetch }),
    ),
    spotify: new SpotifyClient({
      embedUrl: SPOTIFY_EMBED_URL,
      spclientUrl: SPOTIFY_SPCLIENT_URL,
      fetch,
      cache: spotifyTrackCache(db, { now: Date.now }),
      log: (line) => log.warn(line),
    }),
  };
}
