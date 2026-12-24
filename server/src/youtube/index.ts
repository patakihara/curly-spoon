/**
 * YouTube channels as podcasts, when `FEEDS_ORIGIN` says where Audiobookshelf reaches their feeds:
 * the channels, the listener that serves their feeds, and the job that reads them. Nothing is asked
 * of YouTube at start; the job's turns come `TURN_EVERY_MS` apart.
 */
import type { Server } from 'node:http';
import type { FetchLike } from '../adapters/http/fetch.js';
import { YOUTUBE_URL, YoutubeClient } from '../adapters/youtube/client.js';
import type { AppConfig } from '../config.js';
import { type JobLog, scheduleJob } from '../jobs/schedule.js';
import { Channels, type ChannelsDeps, TURN_EVERY_MS } from './channels.js';
import { feedServer } from './server.js';

export interface YoutubeDeps extends Pick<
  ChannelsDeps,
  'db' | 'music' | 'now' | 'log' | 'reindex'
> {
  fetch: FetchLike;
}

export interface Youtube {
  channels: Channels;
  /** Not yet listening. */
  server: Server;
  port: number;
  /** Starts the job and answers what stops it and the listener. */
  start: (log: JobLog) => () => void;
}

export function youtubeChannels(
  config: Pick<AppConfig, 'feeds'>,
  deps: YoutubeDeps,
): Youtube | null {
  if (config.feeds === null) return null;
  const { origin, port } = config.feeds;
  const { fetch, ...rest } = deps;
  const { now, log } = rest;
  const client = new YoutubeClient({ baseUrl: YOUTUBE_URL, fetch, now });
  const channels = new Channels({ ...rest, client, origin });
  const server = feedServer({ channels, now, log });
  return {
    channels,
    server,
    port,
    start: (jobLog) => {
      const stop = scheduleJob(
        { name: 'youtube-channels', everyMs: TURN_EVERY_MS, run: () => channels.turn() },
        jobLog,
      );
      return () => {
        stop();
        server.close();
        server.closeAllConnections();
      };
    },
  };
}
