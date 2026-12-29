/**
 * The feeds' own door: a listener apart from the app's, for Audiobookshelf and the podcast stubs, which
 * send no sign-in. It serves channels' feeds and their episodes' audio and nothing else, so its port
 * is to be reachable by those two alone, never by a proxy or the network.
 *
 * A range is answered as a range (the stubs read each file's start, then the whole), and HEAD like
 * GET. While YouTube turns the server away, audio answers 503 with `Retry-After`; a video gone for
 * good, 404.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { RangeRefused } from '../streaming/streamCache.js';
import { channelOfFeed, videoOfAudio } from '../libraryIndex/channelFeed.js';
import { type Channels, NoSuchVideo, YoutubeResting } from './channels.js';

export interface FeedServerDeps {
  channels: Pick<Channels, 'feed' | 'audio'>;
  now: () => number;
  log: { warn: (details: Record<string, unknown>, message: string) => void };
}

function refuse(res: ServerResponse, status: number, headers: Record<string, string> = {}) {
  res.writeHead(status, { 'content-length': '0', ...headers }).end();
}

async function answer(
  { channels, now }: FeedServerDeps,
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  if (req.method !== 'GET' && req.method !== 'HEAD') return refuse(res, 405);
  const path = (req.url ?? '').split('?')[0]!;
  const channelId = channelOfFeed(path);
  if (channelId !== null) {
    const feed = channels.feed(channelId);
    if (feed === null) return refuse(res, 404);
    const body = Buffer.from(feed);
    res.writeHead(200, {
      'content-type': 'application/rss+xml; charset=utf-8',
      'content-length': String(body.byteLength),
    });
    res.end(req.method === 'HEAD' ? undefined : body);
    return;
  }
  const video = videoOfAudio(path);
  if (video === null) return refuse(res, 404);
  const left = new AbortController();
  res.once('close', () => left.abort());
  try {
    const found = await channels.audio(video.videoId, req.headers.range, left.signal);
    res.writeHead(found.status, found.headers);
    if (req.method === 'HEAD') {
      await found.body.cancel();
      res.end();
      return;
    }
    await pipeline(Readable.fromWeb(found.body as never), res);
  } catch (error) {
    if (res.headersSent) {
      // Cut short, so the reader sees a file that did not arrive and never a short one that did.
      res.destroy();
      throw error;
    }
    if (error instanceof NoSuchVideo) return refuse(res, 404);
    if (error instanceof RangeRefused) return refuse(res, 416);
    if (!(error instanceof YoutubeResting)) {
      refuse(res, 502);
      throw error;
    }
    const seconds = Math.ceil((error.until - now()) / 1000);
    refuse(res, 503, { 'retry-after': String(Math.max(seconds, 1)) });
  }
}

export function feedServer(deps: FeedServerDeps): Server {
  return createServer((req, res) => {
    answer(deps, req, res).catch((error: unknown) => {
      if (req.destroyed && res.destroyed) return;
      const reason = error instanceof Error ? error.name : 'unknown';
      deps.log.warn({ reason }, 'a channel episode could not be served');
      if (!res.headersSent) refuse(res, 500);
    });
  });
}
