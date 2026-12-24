/** Starts Browse's job (job.ts) with each service a request could follow; returns what stops it. */
import { setTimeout as delay } from 'node:timers/promises';
import { APPLE_PODCASTS_URL, ApplePodcastsClient } from '../adapters/applepodcasts/client.js';
import type { AudibleClient } from '../adapters/audible/client.js';
import type { FetchLike } from '../adapters/http/fetch.js';
import type { ItunesClient } from '../adapters/itunes/client.js';
import type { MusicBrainzClient } from '../adapters/musicbrainz/client.js';
import type { BrowseConfig } from '../config.js';
import { type JobLog, scheduleJob } from '../jobs/schedule.js';
import type { Music } from '../music/index.js';
import type { Db } from '../store/connection.js';
import type { User } from '../store/users.js';
import type { Upstreams } from '../upstream/links.js';
import { runBrowse } from './job.js';
import { albumsBy, bookSource, type BrowseSources, musicSource, podcastSource } from './sources.js';

export function startBrowseJob(
  config: { browse: BrowseConfig },
  deps: {
    db: Db;
    clients: (user: User) => Upstreams;
    fetch: FetchLike;
    /** Null where songs do not stream, or that medium cannot be requested: nothing is gathered then. */
    music: Pick<Music, 'radio'> | null;
    audible: Pick<AudibleClient, 'search' | 'similar'> | null;
    itunes: ItunesClient | null;
    /** Null as well where albums cannot be requested. */
    musicBrainz: MusicBrainzClient | null;
    log: JobLog;
  },
): () => void {
  const { db, clients, fetch, music, audible, itunes, musicBrainz, log } = deps;
  const { everyMinutes } = config.browse;
  if (everyMinutes === 0) return () => undefined;
  const now = Date.now;
  const sources: BrowseSources = {
    ...(music === null ? {} : { music: musicSource(music.radio) }),
    ...(audible === null ? {} : { books: bookSource({ db, audible, now }) }),
    ...(itunes === null
      ? {}
      : {
          podcasts: podcastSource({
            db,
            itunes,
            apple: new ApplePodcastsClient({ baseUrl: APPLE_PODCASTS_URL, fetch }),
          }),
        }),
  };
  let stopped = false;
  const sleep = (ms: number) => delay(ms, undefined, { ref: false });
  const stop = scheduleJob(
    {
      name: 'browse',
      everyMs: everyMinutes * 60_000,
      run: () =>
        runBrowse({
          db,
          sources,
          ...(music?.radio.available() === true ? { songNamed: music.radio.songNamed } : {}),
          ...(musicBrainz === null
            ? {}
            : { albumsBy: (artist: string) => albumsBy(musicBrainz, artist) }),
          clients,
          now,
          sleep,
          log,
          stopped: () => stopped,
        }),
    },
    log,
  );
  return () => {
    stopped = true;
    stop();
  };
}
