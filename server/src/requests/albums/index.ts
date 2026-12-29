/**
 * Album requests' steps, when everything they need is here: Prowlarr and qBittorrent with their keys,
 * where qBittorrent sees Downloads, a Music folder in MEDIA_DIR, Jellyfin and its key, and MusicBrainz,
 * whose release group names the album. With any of it missing, albums cannot be requested and the
 * rest of the server runs as ever. The Cover Art Archive is optional: without it an album takes the
 * torrent's own cover or none, and Search's rows show none. Nothing here calls an upstream: one that
 * is down holds a request later, and never reaches the start of the server or its health.
 *
 * Search's album rows come with the steps, so a row is listed only while its tap can be taken.
 */
import { join } from 'node:path';
import type { AppConfig } from '../../config.js';
import type { JobLog } from '../../jobs/schedule.js';
import type { Db } from '../../store/connection.js';
import { folderLacking } from '../folder.js';
import type { MediumSteps } from '../steps.js';
import { albumCatalogue, type AlbumCatalogue } from '../../catalogues/albums.js';
import type { Clone } from './clone.js';
import { albumDownload } from './download.js';
import { AlbumEditions } from './editions.js';
import { albumImport } from './import.js';
import { ProwlarrCache } from './prowlarrCache.js';
import type { JellyfinPerson } from './replace.js';
import { albumSearch } from './search.js';
import type { SongStream } from '../staging.js';
import { artCover, type SongArt } from '../songs/index.js';
import { eitherDownload, youtubeDownload, youtubeRelease } from './youtube.js';
import type { OutsideMusic } from '../../catalogues/outsideMusic.js';
import type { Services } from '../../services.js';

export interface AlbumStepsDeps {
  db: Db;
  log: JobLog;
  now: () => number;
  services: Pick<Services, 'jellyfin' | 'musicBrainz' | 'coverArt' | 'prowlarr' | 'qbittorrent'>;
  /** Everyone linked on Jellyfin, each with a client acting as them; asked only by an import. */
  people: () => JellyfinPerson[];
  /** Finds an album's release group by its page on YouTube Music (`OutsideMusic.match`). */
  match?: (youtubeAlbumId: string) => Promise<string | null>;
  /** YouTube Music's album pages and streams, the last resort; null or absent without them. */
  youtube?: { pages: Pick<OutsideMusic, 'whole'>; music: SongStream & SongArt } | null;
  /** The clone into staging; only a test passes its own, on a filesystem that cannot clone. */
  clone?: Clone;
}

/** The steps with Search's catalogue, or which setting keeps albums from being requested. */
export type AlbumSteps = { steps: MediumSteps; catalogue: AlbumCatalogue } | { off: string };

export function albumSteps(config: AppConfig, deps: AlbumStepsDeps): AlbumSteps {
  const { mediaDir, downloadsPath } = config;
  const { db, log, now, people, clone, match, youtube = null } = deps;
  const { jellyfin, musicBrainz, coverArt, prowlarr, qbittorrent } = deps.services;
  if (config.prowlarr === null) return { off: 'PROWLARR_URL and PROWLARR_API_KEY_FILE' };
  if (config.qbittorrent === null) return { off: 'QBITTORRENT_URL and QBITTORRENT_API_KEY_FILE' };
  if (downloadsPath === null) return { off: 'QBITTORRENT_DOWNLOADS_PATH' };
  if (mediaDir === null) return { off: 'MEDIA_DIR' };
  if (jellyfin === null) return { off: 'JELLYFIN_URL and JELLYFIN_API_KEY_FILE' };
  if (musicBrainz === null) return { off: 'MUSICBRAINZ_URL' };
  const lacking = folderLacking(join(mediaDir, 'Music'), 'Music');
  if (lacking !== null) return { off: lacking };

  if (prowlarr === null || qbittorrent === null) return { off: 'a key their files should hold' };

  const editions = new AlbumEditions({ db, musicBrainz, now });
  const torrents = albumDownload({ editions, qbittorrent, prowlarr, now, log });
  const fromYoutube =
    youtube === null ? null : youtubeDownload({ stream: youtube.music, mediaDir, log });

  return {
    catalogue: albumCatalogue({ musicBrainz, coverArt, now, log }),
    steps: {
      medium: 'album',
      search: albumSearch({
        db,
        editions,
        prowlarr: new ProwlarrCache({ db, prowlarr, log }),
        log,
        ...(match === undefined ? {} : { match }),
        ...(youtube === null
          ? {}
          : {
              youtube: async (wanted) => {
                const page = await youtube.pages.whole(wanted);
                return page === null ? null : youtubeRelease(page);
              },
            }),
      }),
      download: fromYoutube === null ? torrents : eitherDownload(torrents, fromYoutube),
      import: albumImport({
        db,
        mediaDir,
        downloadsPath,
        qbittorrent,
        editions,
        musicBrainz,
        coverArt,
        jellyfin,
        people,
        youtube:
          fromYoutube === null || youtube === null
            ? null
            : { staging: fromYoutube, art: (id) => artCover(youtube.music, id) },
        ...(clone === undefined ? {} : { clone }),
        now,
        log,
      }),
    },
  };
}
