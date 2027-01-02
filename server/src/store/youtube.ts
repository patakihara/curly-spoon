/**
 * YouTube channels followed as shows, and their videos: what each channel's feed is written from,
 * and what is still to be looked up. Every write is one statement or one transaction.
 */
import { z } from 'zod';
import type { YtChannel, YtUpload, YtVideo } from '../adapters/youtube/schemas.js';
import type { Db } from './connection.js';

/** How many of a channel's newest videos become episodes when it is first followed. */
export const BACKLOG = 100;

const ChannelRow = z
  .object({
    channel_id: z.string(),
    title: z.string(),
    handle: z.string().nullable(),
    description: z.string().nullable(),
    art: z.string().nullable(),
  })
  .transform(({ channel_id: id, ...row }): YtChannel => ({ id, ...row }));

/** The id of a video's episode while Audiobookshelf has none of it. */
export const awaitedId = (videoId: string) => `youtube-${videoId}`;

/** A video ready to be an episode: listed in its channel's feed, its bytes there to be asked for. */
export interface ReadyVideo {
  id: string;
  title: string;
  description: string;
  /** Seconds. */
  duration: number;
  /** Milliseconds since the epoch. */
  publishedAt: number;
  art: string | null;
  mime: string;
  /** Bytes. */
  size: number;
}

const ReadyRow = z
  .object({
    video_id: z.string(),
    title: z.string(),
    description: z.string(),
    duration: z.number(),
    published_at: z.number(),
    art: z.string().nullable(),
    mime: z.string(),
    size: z.number(),
  })
  .transform(({ video_id: id, published_at: publishedAt, ...row }): ReadyVideo => ({
    id,
    publishedAt,
    ...row,
  }));

/** Keeps a channel as YouTube names it now; one already kept is read again when it was due to be. */
export function keepChannel(db: Db, channel: YtChannel): void {
  db.prepare(
    `INSERT INTO youtube_channels (channel_id, title, handle, description, art, next_read_at)
     VALUES (@id, @title, @handle, @description, @art, 0)
     ON CONFLICT DO UPDATE SET title = excluded.title, handle = excluded.handle,
       description = excluded.description, art = excluded.art`,
  ).run(channel);
}

export function channelOf(db: Db, id: string): YtChannel | null {
  const row = db.prepare('SELECT * FROM youtube_channels WHERE channel_id = ?').get(id);
  return row === undefined ? null : ChannelRow.parse(row);
}

/** The kept channel whose reading is most overdue, among `ids`; null when none is due. */
export function channelDue(db: Db, ids: readonly string[], now: number): string | null {
  const row = db
    .prepare(
      `SELECT channel_id FROM youtube_channels
       WHERE next_read_at <= ? AND channel_id IN (SELECT value FROM json_each(?))
       ORDER BY next_read_at LIMIT 1`,
    )
    .get(now, JSON.stringify(ids)) as { channel_id: string } | undefined;
  return row?.channel_id ?? null;
}

export function readAgainAt(db: Db, id: string, at: number): void {
  db.prepare('UPDATE youtube_channels SET next_read_at = ? WHERE channel_id = ?').run(at, id);
}

/**
 * What a reading of a channel's uploads found, newest first. The first reading keeps the newest
 * `BACKLOG`; a later one keeps the unknown ones listed above the oldest video known, so the back catalogue
 * never creeps in as videos are deleted. New ones are readied before any left from before.
 */
export function keepUploads(db: Db, channelId: string, uploads: readonly YtUpload[]): number {
  return db.transaction(() => {
    const known = new Set(
      db
        .prepare('SELECT video_id FROM youtube_videos WHERE channel_id = ?')
        .pluck()
        .all(channelId) as string[],
    );
    const upTo = uploads.findLastIndex(({ id }) => known.has(id));
    const fresh = (
      known.size === 0 || upTo === -1 ? uploads.slice(0, BACKLOG) : uploads.slice(0, upTo)
    ).filter(({ id }) => !known.has(id));
    const { first } = db
      .prepare('SELECT COALESCE(MIN(place), 0) AS first FROM youtube_videos WHERE channel_id = ?')
      .get(channelId) as { first: number };
    const add = db.prepare(
      `INSERT INTO youtube_videos (video_id, channel_id, title, duration, place, state)
       VALUES (?, ?, ?, ?, ?, 'found') ON CONFLICT DO NOTHING`,
    );
    fresh.forEach((video, n) =>
      add.run(video.id, channelId, video.title, video.duration, first - fresh.length + n),
    );
    return fresh.length;
  })();
}

/** The next video to ready among these channels: the newest of each, turn by turn; null when none waits. */
export function videoToReady(
  db: Db,
  channelIds: readonly string[],
  now: number,
): { id: string; channelId: string; tries: number } | null {
  const row = db
    .prepare(
      `SELECT video_id AS id, channel_id AS channelId, tries,
         (SELECT COUNT(*) FROM youtube_videos done
          WHERE done.channel_id = v.channel_id AND done.state = 'ready') AS readied
       FROM youtube_videos v
       WHERE state = 'found' AND try_at <= ? AND channel_id IN (SELECT value FROM json_each(?))
       ORDER BY readied, place LIMIT 1`,
    )
    .get(now, JSON.stringify(channelIds)) as
    { id: string; channelId: string; tries: number } | undefined;
  return row === undefined ? null : { id: row.id, channelId: row.channelId, tries: row.tries };
}

export function videoReady(db: Db, video: YtVideo, file: { mime: string; size: number }): void {
  db.prepare(
    `UPDATE youtube_videos SET state = 'ready', title = ?, description = ?, published_at = ?,
       art = ?, mime = ?, size = ? WHERE video_id = ?`,
  ).run(
    video.title,
    video.description,
    video.publishedAt,
    video.art,
    file.mime,
    file.size,
    video.id,
  );
}

export function videoLeftOut(db: Db, id: string): void {
  db.prepare("UPDATE youtube_videos SET state = 'leftOut' WHERE video_id = ?").run(id);
}

/** Tries a video again from `tryAt`, for a failure that says nothing of it. */
export function videoWaits(db: Db, id: string, tryAt: number): void {
  db.prepare('UPDATE youtube_videos SET try_at = ? WHERE video_id = ?').run(tryAt, id);
}

export function videoFailed(db: Db, id: string, tryAt: number): void {
  db.prepare('UPDATE youtube_videos SET tries = tries + 1, try_at = ? WHERE video_id = ?').run(
    tryAt,
    id,
  );
}

/** A channel's episodes, newest first. */
export function readyVideos(db: Db, channelId: string): ReadyVideo[] {
  return z.array(ReadyRow).parse(
    db
      .prepare(
        `SELECT * FROM youtube_videos WHERE channel_id = ? AND state = 'ready'
           ORDER BY published_at DESC, place`,
      )
      .all(channelId),
  );
}

/** A channel's video as its episode is listed, ready or still to be. */
export interface ListedVideo {
  id: string;
  title: string;
  /** Seconds. */
  duration: number;
  /** YouTube's own order: a higher one is older. */
  place: number;
  /** Milliseconds since the epoch; null until it is ready. */
  publishedAt: number | null;
  mime: string | null;
  /** Audiobookshelf's episode of it, once the index has read one. */
  arrivedAs: string | null;
}

const ListedRow = z
  .object({
    video_id: z.string(),
    title: z.string(),
    duration: z.number(),
    place: z.number(),
    published_at: z.number().nullable(),
    mime: z.string().nullable(),
    episode_id: z.string().nullable(),
  })
  .transform((row): ListedVideo => ({
    id: row.video_id,
    title: row.title,
    duration: row.duration,
    place: row.place,
    publishedAt: row.published_at,
    mime: row.mime,
    arrivedAs: row.episode_id,
  }));

/** A channel's videos that are or may become episodes, as YouTube orders them. */
export function listedVideos(db: Db, channelId: string): ListedVideo[] {
  return z.array(ListedRow).parse(
    db
      .prepare(
        `SELECT * FROM youtube_videos WHERE channel_id = ? AND state != 'leftOut'
           ORDER BY place`,
      )
      .all(channelId),
  );
}

/** Every video of these channels that is or may become an episode, with its length in seconds. */
export function videosOf(
  db: Db,
  channelIds: readonly string[],
): { id: string; duration: number }[] {
  return db
    .prepare(
      `SELECT video_id AS id, duration FROM youtube_videos
       WHERE state != 'leftOut' AND channel_id IN (SELECT value FROM json_each(?))`,
    )
    .all(JSON.stringify(channelIds)) as { id: string; duration: number }[];
}

/** Notes which Audiobookshelf episode a video is now, or that it is none. */
export function videoArrived(db: Db, id: string, episodeId: string | null): void {
  db.prepare('UPDATE youtube_videos SET episode_id = ? WHERE video_id = ?').run(episodeId, id);
}

/** The Audiobookshelf episode a video is; null while it is none. */
export function arrivedAs(db: Db, id: string): string | null {
  const row = db.prepare('SELECT episode_id FROM youtube_videos WHERE video_id = ?').get(id) as
    { episode_id: string | null } | undefined;
  return row?.episode_id ?? null;
}

/** The video an Audiobookshelf episode is; null for an episode of anything else. */
export function videoArrivedAs(db: Db, episodeId: string): string | null {
  const row = db
    .prepare('SELECT video_id FROM youtube_videos WHERE episode_id = ?')
    .get(episodeId) as { video_id: string } | undefined;
  return row?.video_id ?? null;
}

/**
 * What each episode is known by for good, by its id now: one that was awaited has another id once
 * Audiobookshelf has it, and is known by the one it had before.
 */
export function keptIds(db: Db): (episodeId: string) => string {
  const rows = db
    .prepare('SELECT video_id, episode_id FROM youtube_videos WHERE episode_id IS NOT NULL')
    .all() as { video_id: string; episode_id: string }[];
  const kept = new Map(rows.map((row) => [row.episode_id, awaitedId(row.video_id)]));
  const fromFeeds = db
    .prepare('SELECT id, arrived_as FROM awaited_episodes WHERE arrived_as IS NOT NULL')
    .all() as { id: string; arrived_as: string }[];
  for (const { id, arrived_as: episode } of fromFeeds) kept.set(episode, id);
  return (id) => kept.get(id) ?? id;
}

/** What a video says of itself; empty until it is ready. */
export function descriptionOf(db: Db, id: string): string {
  const row = db.prepare('SELECT description FROM youtube_videos WHERE video_id = ?').get(id) as
    { description: string } | undefined;
  return row?.description ?? '';
}

/** Whether a video is an episode of a channel kept here, ready or still to be. */
export function isEpisode(db: Db, videoId: string): boolean {
  return db.prepare('SELECT 1 FROM youtube_videos WHERE video_id = ?').get(videoId) !== undefined;
}
