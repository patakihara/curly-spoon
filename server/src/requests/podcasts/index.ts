/**
 * Podcast requests' steps, when Audiobookshelf and both its keys are here: Auralis's own, which
 * reads the Podcasts library, and the provisioning key, which alone may subscribe. Without them,
 * shows cannot be requested. Nothing here calls an upstream at start. A request walks its whole
 * route in one go (`prompt`): nothing downloads. With the steps comes what Search lists of shows:
 * iTunes' search, one client for the server so every search waits in its one queue, PodcastIndex's
 * where its key is, and a pasted feed address read through the same guard the steps read it through.
 */
import { lookup } from 'node:dns/promises';
import { AbsClient } from '../../adapters/audiobookshelf/client.js';
import { AbsProvisioner } from '../../adapters/audiobookshelf/provision.js';
import type { FetchLike } from '../../adapters/http/fetch.js';
import { type FeedFetch, feedFetch, publicFetch } from '../../adapters/http/publicFetch.js';
import { ITUNES_URL, ItunesClient } from '../../adapters/itunes/client.js';
import { PODCASTINDEX_URL, PodcastIndexClient } from '../../adapters/podcastindex/client.js';
import type { JobLog } from '../../jobs/schedule.js';
import { type FoundShow, type ShowCatalogue, showCatalogue } from '../../search/podcasts.js';
import type { AppConfig } from '../../config.js';
import { readSecretFile } from '../../secretFile.js';
import { candidate } from '../../store/browse.js';
import { askForPass } from '../../stubs/requests.js';
import type { Db } from '../../store/connection.js';
import type { Channels } from '../../youtube/channels.js';
import type { MediumSteps } from '../steps.js';
import { podcastImport, podcastSearch } from './steps.js';

export interface PodcastStepsDeps {
  db: Db;
  fetch: FetchLike;
  now: () => number;
  log: JobLog;
  /** How a feed address a client named is read; by default every name is looked up in DNS. */
  feed?: FeedFetch;
  /** YouTube's channels, followed as shows; without them none is found or can be. */
  channels?: Channels | null;
}

/** The steps, or which setting keeps shows from being requested. */
export type PodcastSteps =
  { steps: MediumSteps; catalogue: ShowCatalogue; itunes: ItunesClient } | { off: string };

/** Every address a name stands for, as the system's resolver answers. */
const addressesOf = async (host: string) =>
  (await lookup(host, { all: true })).map(({ address }) => address);

/** PodcastIndex, or null without its key and secret: Search then lists Apple's shows alone. */
function podcastIndex(keyFile: string | null, fetch: FetchLike, log: JobLog) {
  if (keyFile === null) return null;
  try {
    const key = readSecretFile(keyFile, 'PODCASTINDEX_API_KEY');
    const secret = readSecretFile(keyFile, 'PODCASTINDEX_API_SECRET');
    return new PodcastIndexClient({ baseUrl: PODCASTINDEX_URL, key, secret, fetch });
  } catch {
    log.error({}, 'PodcastIndex is off: PODCASTINDEX_KEY_FILE lacks its key or secret');
    return null;
  }
}

export function podcastSteps(config: AppConfig, deps: PodcastStepsDeps): PodcastSteps {
  const { abs, index } = config;
  if (abs === null) return { off: 'ABS_URL' };
  if (index.absKeyFile === null) return { off: 'ABS_API_KEY_FILE' };
  let absKey: string;
  let provisionKey: string;
  try {
    absKey = readSecretFile(index.absKeyFile, 'ABS_API_KEY');
    provisionKey = readSecretFile(abs.keyFile, 'ABS_PROVISION_KEY');
  } catch {
    return { off: 'a key their files should hold' };
  }
  const { db, fetch, now, log } = deps;
  const provisioner = new AbsProvisioner({ baseUrl: abs.url, provisionKey, fetch });
  const feed = deps.feed ?? feedFetch({ lookup: addressesOf });
  const itunes = new ItunesClient({ baseUrl: ITUNES_URL, fetch });
  return {
    itunes,
    catalogue: showCatalogue({
      itunes,
      podcastIndex: podcastIndex(config.podcastIndexKeyFile, fetch, log),
      keptArt: (id) => (candidate(db, 'podcasts', id) as FoundShow | undefined)?.art ?? null,
      feed,
      channels: deps.channels ?? null,
      now,
      fetchArt: publicFetch({ lookup: addressesOf }),
      log,
    }),
    steps: {
      medium: 'podcast',
      prompt: true,
      search: podcastSearch({
        feed,
        provisioner,
        channels: deps.channels ?? null,
      }),
      import: podcastImport({
        db,
        abs: new AbsClient({ baseUrl: abs.url, token: absKey, fetch }),
        provisioner,
        now,
        stub: (itemId) => askForPass(config.dataDir, itemId),
      }),
    },
  };
}
