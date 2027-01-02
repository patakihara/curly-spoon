/**
 * Podcast requests' steps, when Audiobookshelf and both its keys are here: Auralis's own, which
 * reads the Podcasts library, and the provisioning key, which alone may subscribe. Without them,
 * shows cannot be requested. Nothing here calls an upstream at start. A request walks its whole
 * route in one go (`prompt`): nothing downloads. With the steps comes what Search lists of shows:
 * iTunes' search, one client for the server so every search waits in its one queue, PodcastIndex's
 * where its key is, and a pasted feed address read through the same guard the steps read it through.
 */
import { feedFetch, publicFetch } from '../../adapters/http/publicFetch.js';
import type { JobLog } from '../../jobs/schedule.js';
import { type FoundShow, type ShowCatalogue, showCatalogue } from '../../catalogues/shows.js';
import type { AppConfig } from '../../config.js';
import { candidate } from '../../store/browse.js';
import { askForPass } from '../../stubs/requests.js';
import type { Db } from '../../store/connection.js';
import type { Channels } from '../../youtube/channels.js';
import type { MediumSteps } from '../steps.js';
import { podcastImport, podcastSearch } from './steps.js';
import type { Services } from '../../services.js';

export interface PodcastStepsDeps {
  db: Db;
  now: () => number;
  log: JobLog;
  services: Pick<Services, 'abs' | 'absAdmin' | 'feeds' | 'itunes' | 'podcastIndex'>;
  /** YouTube's channels, followed as shows; without them none is found or can be. */
  channels: Channels | null;
}

/** The steps, or which setting keeps shows from being requested. */
export type PodcastSteps = { steps: MediumSteps; catalogue: ShowCatalogue } | { off: string };

export function podcastSteps(
  config: Pick<AppConfig, 'dataDir'>,
  deps: PodcastStepsDeps,
): PodcastSteps {
  const { db, now, log, services, channels } = deps;
  const { abs, absAdmin, itunes, podcastIndex } = services;
  if (absAdmin === null) return { off: 'ABS_URL' };
  if (abs === null) return { off: 'ABS_API_KEY_FILE' };
  const feed = feedFetch();
  return {
    catalogue: showCatalogue({
      itunes,
      podcastIndex,
      keptArt: (id) => (candidate(db, 'podcasts', id) as FoundShow | undefined)?.art ?? null,
      feed,
      channels,
      now,
      fetchArt: publicFetch(),
      log,
    }),
    steps: {
      medium: 'podcast',
      prompt: true,
      search: podcastSearch({
        feed,
        provisioner: absAdmin,
        channels,
      }),
      import: podcastImport({
        db,
        abs,
        provisioner: absAdmin,
        now,
        feeds: services.feeds,
        stub: (itemId) => askForPass(config.dataDir, itemId),
      }),
    },
  };
}
