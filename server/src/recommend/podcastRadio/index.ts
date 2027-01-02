/** The radio of an episode, wired as it runs: Apple's shelf and iTunes, the guard for feeds, and its tidying. */
import type { ApplePodcastsClient } from '../../adapters/applepodcasts/client.js';
import { type FeedFetch, feedFetch } from '../../adapters/http/publicFetch.js';
import type { ItunesClient } from '../../adapters/itunes/client.js';
import { podcastSource } from '../sources.js';
import type { ServerJob } from '../../jobs/schedule.js';
import type { Db } from '../../store/connection.js';
import { FORGOTTEN_AFTER_MS, forgetFeedEpisodes } from '../../store/feedEpisodes.js';
import type { FeedAudio } from '../../adapters/feed/audio.js';
import { PodcastRadio } from './radio.js';

const TIDY_EVERY_MS = 24 * 60 * 60_000;
/** An episode's address often leads through half a dozen services that count its listeners. */
const MOST_REDIRECTS = 15;

/** What a podcast's feed and its episodes' audio are fetched through. */
export const episodeFetch = (): FeedFetch => feedFetch({ maxRedirects: MOST_REDIRECTS });

export interface FeedEpisodes {
  radio: PodcastRadio;
}

export function podcastRadio(deps: {
  db: Db;
  feed: FeedFetch;
  audio: FeedAudio;
  itunes: ItunesClient;
  applePodcasts: ApplePodcastsClient;
  now: () => number;
  log: { warn(detail: object, message: string): void };
}): FeedEpisodes {
  const { db, feed, audio, itunes, applePodcasts, now, log } = deps;
  const source = podcastSource({ db, itunes, apple: applePodcasts });
  return { radio: new PodcastRadio({ db, source, feed, audio, now, log }) };
}

/** Forgets, once a day, the episodes nobody has any use for. */
export const forgettingJob = (db: Db): ServerJob => ({
  name: 'feed-episodes',
  everyMs: TIDY_EVERY_MS,
  run: async () => {
    forgetFeedEpisodes(db, Date.now() - FORGOTTEN_AFTER_MS);
  },
});
