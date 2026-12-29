/**
 * Book requests' steps, when everything they need is here: Prowlarr, qBittorrent, Audiobookshelf,
 * their keys, and the folder holding Books and Downloads. With any of it missing, books cannot be
 * requested and the rest of the server runs as ever. Nothing here calls an upstream: one that is down
 * holds a request later, and never reaches the start of the server or its health.
 */
import { join } from 'node:path';
import { type AudibleClient } from '../../adapters/audible/client.js';
import { feedFetch, publicFetch } from '../../adapters/http/publicFetch.js';
import type { AppConfig } from '../../config.js';
import type { JobLog } from '../../jobs/schedule.js';
import type { Db } from '../../store/connection.js';
import { torrentDownload } from '../download/torrent.js';
import { folderLacking } from '../folder.js';
import type { MediumSteps } from '../steps.js';
import { bookCatalogue, type BookCatalogue } from '../../catalogues/books.js';
import { bookImport } from './import.js';
import { bookSearch } from './search.js';
import type { Services } from '../../services.js';

/** Books' own qBittorrent category. */
export const BOOKS_CATEGORY = 'auralis-books';

export interface BookStepsDeps {
  db: Db;
  log: JobLog;
  now: () => number;
  services: Pick<
    Services,
    'abs' | 'absAdmin' | 'prowlarr' | 'qbittorrent' | 'audible' | 'audnexus'
  >;
}

/** The steps, or which setting keeps books from being requested. */
export type BookSteps =
  | {
      steps: MediumSteps;
      catalogue: BookCatalogue;
      audible: Pick<AudibleClient, 'search' | 'similar' | 'chapters'>;
    }
  | { off: string };

export function bookSteps(config: AppConfig, deps: BookStepsDeps): BookSteps {
  const { mediaDir, downloadsPath } = config;
  const { db, log, now, services } = deps;
  const { abs, absAdmin, prowlarr, qbittorrent } = services;
  if (absAdmin === null) return { off: 'ABS_URL' };
  if (abs === null) return { off: 'ABS_API_KEY_FILE' };
  if (config.prowlarr === null) return { off: 'PROWLARR_URL and PROWLARR_API_KEY_FILE' };
  if (config.qbittorrent === null) return { off: 'QBITTORRENT_URL and QBITTORRENT_API_KEY_FILE' };
  if (downloadsPath === null) return { off: 'QBITTORRENT_DOWNLOADS_PATH' };
  if (mediaDir === null) return { off: 'MEDIA_DIR' };
  const lacking = folderLacking(join(mediaDir, 'Books'), 'Books');
  if (lacking !== null) return { off: lacking };

  if (prowlarr === null || qbittorrent === null) return { off: 'a key their files should hold' };
  // Without Audible no book is found or searched for; without Audnexus it only lacks a photo.
  const audible = services.audible ?? {
    product: async () => null,
    search: async () => [],
    similar: async () => [],
    chapters: async () => null,
  };
  const audnexus = services.audnexus ?? {
    author: async () => null,
    authorsNamed: async () => [],
  };

  const photoFetch = publicFetch();

  return {
    audible,
    catalogue: bookCatalogue({ audible, fetchArt: photoFetch, now, log }),
    steps: {
      medium: 'book',
      search: bookSearch({ audible, prowlarr, pages: feedFetch(), log }),
      download: torrentDownload({ category: BOOKS_CATEGORY, qbittorrent, prowlarr, now, log }),
      import: bookImport({
        audible,
        audnexus,
        qbittorrent,
        abs,
        provisioner: absAdmin,
        db,
        mediaDir,
        downloadsPath,
        photoFetch,
        now,
        log,
      }),
    },
  };
}
