/** The radio of an episode, wired as it runs: Apple's shelf and iTunes, the guard for feeds, and its tidying. */
import { lookup } from 'node:dns/promises';
import { APPLE_PODCASTS_URL, ApplePodcastsClient } from '../adapters/applepodcasts/client.js';
import type { FetchLike } from '../adapters/http/fetch.js';
import { feedFetch } from '../adapters/http/publicFetch.js';
import type { ItunesClient } from '../adapters/itunes/client.js';
import { podcastSource } from '../browse/sources.js';
import { type JobLog, scheduleJob } from '../jobs/schedule.js';
import type { Db } from '../store/connection.js';
import { FORGOTTEN_AFTER_MS, forgetFeedEpisodes } from '../store/feedEpisodes.js';
import { FeedAudio } from './audio.js';
import { PodcastRadio } from './radio.js';

const TIDY_EVERY_MS = 24 * 60 * 60_000;
/** An episode's address often leads through half a dozen services that count its listeners. */
const MOST_REDIRECTS = 15;

export interface FeedEpisodes {
  radio: PodcastRadio;
  audio: FeedAudio;
}

export function podcastRadio(deps: {
  db: Db;
  fetch: FetchLike;
  itunes: ItunesClient;
  now: () => number;
  log: { warn(detail: object, message: string): void };
}): FeedEpisodes {
  const { db, fetch, itunes, now, log } = deps;
  const feed = feedFetch({
    lookup: async (host) => (await lookup(host, { all: true })).map(({ address }) => address),
    maxRedirects: MOST_REDIRECTS,
  });
  const audio = new FeedAudio(feed, now);
  const apple = new ApplePodcastsClient({ baseUrl: APPLE_PODCASTS_URL, fetch });
  const source = podcastSource({ db, itunes, apple });
  return { audio, radio: new PodcastRadio({ db, source, feed, audio, now, log }) };
}

/** Forgets, once a day, the episodes nobody has any use for; returns what stops it. */
export const startForgetting = (db: Db, log: JobLog): (() => void) =>
  scheduleJob(
    {
      name: 'feed-episodes',
      everyMs: TIDY_EVERY_MS,
      run: async () => {
        forgetFeedEpisodes(db, Date.now() - FORGOTTEN_AFTER_MS);
      },
    },
    log,
  );
