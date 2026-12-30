/**
 * A podcast's public feed as a page to look at before following it: what it says of itself and its
 * episodes' titles, dates and lengths. The description is given as plain text.
 */
import { z } from 'zod';
import { decodeEntities } from '../http/entities.js';
import type { FeedFetch } from '../http/publicFetch.js';
import { feedParser, present, type ReadLimits, readNamedAs, textOf } from './client.js';

/** How many of a feed's episodes its page lists. */
export const PAGE_EPISODES = 100;

export interface FeedPageEpisode {
  title: string;
  /** Milliseconds since the epoch. */
  publishedAt: number | null;
  /** Seconds. */
  duration: number | null;
}

export interface FeedPage {
  title: string | null;
  author: string | null;
  description: string | null;
  /** How many the feed holds, those not listed among them. */
  count: number;
  /** The newest `PAGE_EPISODES`, newest first. */
  episodes: FeedPageEpisode[];
}

/** `itunes:duration`: seconds, or `1:02:03`. */
export function seconds(text: string | undefined): number | null {
  if (text === undefined || !/^\d+(?::\d{1,2}){0,2}$/.test(text)) return null;
  return text.split(':').reduce((sum, part) => sum * 60 + Number(part), 0) || null;
}

/** A description's words, without the HTML most feeds put in it; a paragraph or a break is a new line. */
const plain = (html: string | undefined): string | undefined =>
  html === undefined
    ? undefined
    : decodeEntities(
        html.replace(/<(?:br|\/p|\/li|\/div)\b[^<>]*>/gi, '\n').replace(/<\/?[a-z][^<>]*>/gi, ''),
      )
        .replace(/[^\S\n]+/g, ' ')
        .replace(/ ?\n ?/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();

const itemSchema = z
  .object({ title: textOf, pubDate: textOf, 'itunes:duration': textOf })
  .transform((item): FeedPageEpisode | null => {
    const at = Date.parse(item.pubDate ?? '');
    const title = present(item.title);
    return title === null
      ? null
      : {
          title,
          publishedAt: Number.isNaN(at) ? null : at,
          duration: seconds(item['itunes:duration']),
        };
  });

const pageSchema = z
  .object({
    rss: z.object({
      channel: z.object({
        title: textOf,
        description: textOf,
        'itunes:summary': textOf,
        'itunes:author': textOf,
        item: z.array(itemSchema.nullable().catch(null)).default([]),
      }),
    }),
  })
  .transform(({ rss: { channel } }): FeedPage => {
    const episodes = channel.item.filter((e): e is FeedPageEpisode => e !== null);
    const newest = [...episodes].sort((a, b) => (b.publishedAt ?? 0) - (a.publishedAt ?? 0));
    return {
      title: present(channel.title),
      author: present(channel['itunes:author']),
      description: present(plain(channel.description)) ?? present(plain(channel['itunes:summary'])),
      count: episodes.length,
      episodes: newest.slice(0, PAGE_EPISODES),
    };
  });

export const parseFeedPage = (xml: string): FeedPage =>
  pageSchema.parse(feedParser.parse(xml, true));

/** Reads the page of a feed address a client named, within the limits `readNamedFeed` keeps. */
export const readNamedPage = (fetch: FeedFetch, url: string, limits?: ReadLimits) =>
  readNamedAs(parseFeedPage, fetch, url, limits);
