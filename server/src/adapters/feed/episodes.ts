/**
 * A show's public feed as what plays of it: its order, and each full episode with its audio's address. What
 * the feed itself calls a trailer or a bonus (`itunes:episodeType`) is left out, and so is what has no
 * audio. Reading one takes this process a moment in which it does nothing else, so of a feed past `HEAD_BYTES`
 * only the start is read, up to its last whole episode: most begin with the newest, so only old ones are
 * lost. A serial show's first are at the end, so its feed is read whole, and past `SERIAL_BYTES` answers none.
 */
import { z } from 'zod';
import { AdapterError } from '../http/fetch.js';
import type { FeedFetch } from '../http/publicFetch.js';
import {
  durationSeconds,
  type EpisodeOrder,
  feedParser,
  firstOf,
  present,
  textOf,
} from './client.js';

export const HEAD_BYTES = 1024 * 1024;
export const SERIAL_BYTES = 4 * 1024 * 1024;

/** The most episodes of one feed kept: those a listener comes to first. */
const MOST_EPISODES = 60;

export interface AudioEpisode {
  /** What the feed knows it by; its audio's address when it gives no guid. */
  guid: string;
  title: string;
  description: string | null;
  /** Milliseconds since the epoch. */
  publishedAt: number | null;
  /** Seconds, as the feed says; null when it does not. */
  duration: number | null;
  audioUrl: string;
  /** The type the feed says its audio is. */
  mime: string | null;
}

export interface EpisodesFeed {
  order: EpisodeOrder;
  /** The show's own picture. */
  art: string | null;
  /** In the order to be heard: a serial show's from the first on, any other's from the newest back. */
  episodes: AudioEpisode[];
}

const attribute = z.string().optional().catch(undefined);
const hrefOf = z
  .preprocess(firstOf, z.object({ '@_href': z.string() }).optional())
  .catch(undefined);

const itemSchema = z
  .object({
    title: textOf,
    guid: textOf,
    description: textOf,
    pubDate: textOf,
    'content:encoded': textOf,
    'itunes:summary': textOf,
    'itunes:duration': textOf,
    'itunes:episodeType': textOf,
    enclosure: z
      .preprocess(firstOf, z.object({ '@_url': z.string(), '@_type': attribute }).optional())
      .catch(undefined),
  })
  .transform((item): AudioEpisode | null => {
    const audioUrl = present(item.enclosure?.['@_url'].trim());
    const title = present(item.title);
    const kind = item['itunes:episodeType']?.toLowerCase();
    if (audioUrl === null || title === null || kind === 'trailer' || kind === 'bonus') return null;
    const at = Date.parse(item.pubDate ?? '');
    return {
      guid: present(item.guid) ?? audioUrl,
      title,
      description:
        present(item.description) ??
        present(item['content:encoded']) ??
        present(item['itunes:summary']),
      publishedAt: Number.isNaN(at) ? null : at,
      duration: durationSeconds(item['itunes:duration']) || null,
      audioUrl,
      mime: present(item.enclosure?.['@_type']?.trim()),
    };
  });

const feedSchema = z.object({
  rss: z.object({
    channel: z.object({
      'itunes:type': textOf,
      'itunes:image': hrefOf,
      item: z.array(itemSchema.nullable().catch(null)).default([]),
    }),
  }),
});

/** Reads a feed's text; `isWhole` is false of one cut short. */
export function parseEpisodes(xml: string, isWhole = true): EpisodesFeed {
  const { channel } = feedSchema.parse(feedParser.parse(xml, isWhole)).rss;
  const order: EpisodeOrder =
    channel['itunes:type']?.toLowerCase() === 'serial' ? 'serial' : 'episodic';
  const listed = channel.item.filter((e): e is AudioEpisode => e !== null);
  // An undated one stays where the feed has it, among the newest first.
  const newest = listed.every(({ publishedAt }) => publishedAt !== null)
    ? [...listed].sort((a, b) => b.publishedAt! - a.publishedAt!)
    : listed;
  const heard = order === 'serial' ? (isWhole ? newest.reverse() : []) : newest;
  return {
    order,
    art: present(channel['itunes:image']?.['@_href'].trim()),
    episodes: heard.slice(0, MOST_EPISODES),
  };
}

const END = '</item>';
const SERIAL = /<itunes:type>\s*(?:<!\[CDATA\[)?\s*serial/i;

const textIn = (chunks: readonly Uint8Array[]) => new TextDecoder().decode(Buffer.concat(chunks));

/** Reads the feed at `url` through the guard, within `timeoutMs`. */
export async function readEpisodes(
  fetch: FeedFetch,
  url: string,
  timeoutMs: number,
): Promise<EpisodesFeed> {
  const { response } = await fetch(url, {
    headers: { accept: 'application/rss+xml, application/xml' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok || response.body === null) {
    await response.body?.cancel();
    throw new AdapterError('status', 'GET feed', `answered ${response.status}`, response.status);
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let read = 0;
  let isWhole = false;
  let most = HEAD_BYTES;
  while (read < most) {
    const { done, value } = await reader.read();
    isWhole = done;
    if (done) break;
    chunks.push(value);
    read += value.byteLength;
    if (read >= HEAD_BYTES && most === HEAD_BYTES && SERIAL.test(textIn(chunks))) {
      most = SERIAL_BYTES;
    }
  }
  if (!isWhole) await reader.cancel().catch(() => undefined);
  const text = textIn(chunks);
  if (isWhole) return parseEpisodes(text);
  const end = text.lastIndexOf(END);
  if (end === -1) throw new AdapterError('parse', 'GET feed', 'no episode within the byte cap');
  return parseEpisodes(`${text.slice(0, end + END.length)}</channel></rss>`, false);
}
