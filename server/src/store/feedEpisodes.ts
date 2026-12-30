/**
 * Episodes of podcasts the household need not have, which play straight from their podcast's public feed: those a
 * radio has named (`recommend/podcastRadio/`). A client can name nothing else, so no ref can reach an arbitrary
 * address. Each has an id of Auralis's own, `feed-` and a hash, with source `abs`, and is in no index: no
 * library, search, shelf or list has it. A row is what a queue, a label, a page and a plan show of it.
 */
import { createHash } from 'node:crypto';
import type { MediaRef } from '@auralis/schema';
import { z } from 'zod';
import type { Db } from './connection.js';
import { isInUse } from './inUse.js';
import { statement } from './statements.js';

export interface FeedEpisode {
  id: string;
  /** What everything kept for its podcast goes by, such as a speed; no item of its own. */
  podcastId: string;
  podcastTitle: string;
  /** Where its podcast's feed is. */
  feedUrl: string;
  /** The podcast's id in iTunes, where it is known by one. */
  itunesId: string | null;
  guid: string;
  title: string;
  /** Its notes, as HTML or text. */
  description: string | null;
  /** Milliseconds since the epoch. */
  publishedAt: number | null;
  /** Seconds, as its audio last measured. */
  duration: number;
  audioUrl: string;
  /** The type its audio says it is; the feed's word where that says nothing. */
  mime: string;
  /** Its podcast's picture. */
  artUrl: string | null;
}

const ID = /^feed-[0-9a-f]{32}$/;

const hashed = (...parts: string[]) =>
  createHash('sha256').update(parts.join('\n')).digest('hex').slice(0, 32);

/** The id of the episode `guid` of the feed known by `feed` (`feedKey`). */
export const feedEpisodeId = (feed: string, guid: string) => `feed-${hashed(feed, guid)}`;
export const feedPodcastId = (feed: string) => `feedshow-${hashed(feed)}`;

/** Whether `ref` names an episode that plays from its feed, known still or not: no upstream has it. */
export const isFeedEpisode = ({ source, id }: MediaRef): boolean => source === 'abs' && ID.test(id);

const Row = z
  .object({
    id: z.string(),
    podcast_id: z.string(),
    podcast_title: z.string(),
    feed_url: z.string(),
    itunes_id: z.string().nullable(),
    guid: z.string(),
    title: z.string(),
    description: z.string().nullable(),
    published_at: z.number().nullable(),
    duration: z.number(),
    audio_url: z.string(),
    mime: z.string(),
    art_url: z.string().nullable(),
  })
  .transform((row): FeedEpisode => ({
    id: row.id,
    podcastId: row.podcast_id,
    podcastTitle: row.podcast_title,
    feedUrl: row.feed_url,
    itunesId: row.itunes_id,
    guid: row.guid,
    title: row.title,
    description: row.description,
    publishedAt: row.published_at,
    duration: row.duration,
    audioUrl: row.audio_url,
    mime: row.mime,
    artUrl: row.art_url,
  }));

export function feedEpisode(db: Db, ref: MediaRef): FeedEpisode | undefined {
  if (!isFeedEpisode(ref)) return undefined;
  const row = statement(db, 'SELECT * FROM feed_episodes WHERE id = ?').get(ref.id);
  return row === undefined ? undefined : Row.parse(row);
}

/** Whether any episode is known of the podcast that `id` is what is kept for. */
export const isFeedPodcast = (db: Db, id: string): boolean =>
  statement(db, 'SELECT 1 FROM feed_episodes WHERE podcast_id = ? LIMIT 1').get(id) !== undefined;

export function rememberFeedEpisode(db: Db, episode: FeedEpisode, now: number): void {
  statement(
    db,
    `INSERT INTO feed_episodes (id, podcast_id, podcast_title, feed_url, itunes_id, guid, title, description,
       published_at, duration, audio_url, mime, art_url, seen_at)
     VALUES (@id, @podcastId, @podcastTitle, @feedUrl, @itunesId, @guid, @title, @description,
       @publishedAt, @duration, @audioUrl, @mime, @artUrl, @now)
     ON CONFLICT (id) DO UPDATE SET podcast_title = excluded.podcast_title, feed_url = excluded.feed_url,
       itunes_id = excluded.itunes_id, title = excluded.title, description = excluded.description,
       published_at = excluded.published_at, duration = excluded.duration,
       audio_url = excluded.audio_url, mime = excluded.mime, art_url = excluded.art_url,
       seen_at = excluded.seen_at`,
  ).run({ ...episode, now });
}

/** Notes that an episode was asked for, which keeps it from being forgotten. */
export function seeFeedEpisode(db: Db, id: string, now: number): void {
  statement(db, 'UPDATE feed_episodes SET seen_at = ? WHERE id = ?').run(now, id);
}

/** How long an episode is kept once nobody has it queued, or has been in it. */
export const FORGOTTEN_AFTER_MS = 90 * 24 * 60 * 60_000;

/**
 * Forgets the episodes not named, played, downloaded or listened to since `before`, but for any a queue holds,
 * a radio is to play, or somebody is in the middle of. Answers how many.
 */
export function forgetFeedEpisodes(db: Db, before: number): number {
  const unseen = db
    .prepare<[{ before: number }], string>(
      `SELECT id FROM feed_episodes AS f WHERE seen_at < @before
         AND NOT EXISTS (SELECT 1 FROM play_history
           WHERE source = 'abs' AND upstream_id = f.id AND played_at >= @before)
         AND NOT EXISTS (SELECT 1 FROM held_progress
           WHERE source = 'abs' AND item_id = f.id AND (finished = 0 OR updated_at >= @before))`,
    )
    .pluck()
    .all({ before });
  const forget = db.prepare('DELETE FROM feed_episodes WHERE id = ?');
  const unused = unseen.filter(
    (id) => !isInUse(db, [id], ['queued', 'going', 'picked', 'onRadio']),
  );
  for (const id of unused) forget.run(id);
  return unused.length;
}
