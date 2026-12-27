/**
 * YouTube channels as podcasts, when `FEEDS_ORIGIN` says where Audiobookshelf reaches their feeds:
 * the channels, the listener that serves their feeds, and the job that reads them. Nothing is asked
 * of YouTube at start; the job's turns come `TURN_EVERY_MS` apart.
 */
import { writeFile } from 'node:fs/promises';
import type { Server } from 'node:http';
import { join } from 'node:path';
import type { FetchLike } from '../adapters/http/fetch.js';
import { SponsorblockClient } from '../adapters/sponsorblock/client.js';
import { YOUTUBE_URL, YoutubeClient } from '../adapters/youtube/client.js';
import type { AppConfig } from '../config.js';
import { type JobLog, scheduleJob } from '../jobs/schedule.js';
import { askForPass } from '../stubs/requests.js';
import { Channels, type ChannelsDeps, TURN_EVERY_MS } from './channels.js';
import { feedServer } from './server.js';
import { VideoSkips } from './skips.js';

/**
 * The empty file made in the data folder when a feed lists new episodes. The host's podcast stubs watch
 * for it, take it away and list them; with nothing watching it only stays there. It goes when Auralis's
 * own stubs, asked in the same moment (stubs/requests.ts), take over from the host's.
 */
export const NEW_EPISODES_FILE = 'new-channel-episodes';

export async function tellStubs(dataDir: string): Promise<void> {
  await writeFile(join(dataDir, NEW_EPISODES_FILE), '');
  await askForPass(dataDir);
}

export interface YoutubeDeps extends Pick<
  ChannelsDeps,
  'db' | 'music' | 'now' | 'log' | 'reindex'
> {
  fetch: FetchLike;
}

export interface Youtube {
  channels: Channels;
  /** What players pass over; null while SponsorBlock is off. */
  skips: VideoSkips | null;
  /** Not yet listening. */
  server: Server;
  port: number;
  /** Starts the job and answers what stops it and the listener. */
  start: (log: JobLog) => () => void;
}

export function youtubeChannels(
  config: Pick<AppConfig, 'feeds' | 'dataDir' | 'sponsorblockUrl'>,
  deps: YoutubeDeps,
): Youtube | null {
  if (config.feeds === null) return null;
  const { origin, port } = config.feeds;
  const { fetch, ...rest } = deps;
  const { now, log } = rest;
  const client = new YoutubeClient({ baseUrl: YOUTUBE_URL, fetch, now });
  const channels = new Channels({
    ...rest,
    client,
    origin,
    tell: () => tellStubs(config.dataDir),
  });
  const { sponsorblockUrl } = config;
  const skips =
    sponsorblockUrl === null
      ? null
      : new VideoSkips({
          client: new SponsorblockClient({ baseUrl: sponsorblockUrl, fetch }),
          now,
        });
  const server = feedServer({ channels, now, log });
  return {
    channels,
    skips,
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
