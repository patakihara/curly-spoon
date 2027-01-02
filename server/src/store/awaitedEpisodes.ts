/**
 * The episodes of the household's podcasts that Audiobookshelf has no file of yet, as their show's feed gives them
 * (`libraryIndex/awaited.ts`). Each has an id of Auralis's own, `awaited-` and a hash, and plays straight from
 * the address its feed names. Once Audiobookshelf has the episode, the row says which it is, as an app may still name
 * the old id.
 */
import { createHash } from 'node:crypto';
import type { MediaRef } from '@auralis/schema';
import type { Db } from './connection.js';
import { statement } from './statements.js';

export interface AwaitedEpisode {
  id: string;
  /** Audiobookshelf's id of its show. */
  showId: string;
  title: string;
  /** Its notes, as HTML or text. */
  description: string | null;
  /** Milliseconds since the epoch. */
  publishedAt: number | null;
  /** Seconds, as its audio measured, else as the feed says; null where it says nothing. */
  duration: number | null;
  audioUrl: string;
  mime: string;
  /** What the feed knows it by. */
  guid: string;
  /** When its feed first had it. */
  seenAt: number;
  /** The Audiobookshelf episode it is now; null while it is none. */
  arrivedAs: string | null;
}

const ID = /^awaited-[0-9a-f]{32}$/;

export const awaitedEpisodeId = (showId: string, guid: string): string =>
  `awaited-${createHash('sha256').update(`${showId}\n${guid}`).digest('hex').slice(0, 32)}`;

/** Whether `ref` names an episode by the id it has, or had, before Audiobookshelf had it. */
export const isAwaitedEpisode = ({ source, id }: MediaRef): boolean =>
  source === 'abs' && ID.test(id);

const COLUMNS = `id, show_id AS showId, title, description, published_at AS publishedAt, duration,
  audio_url AS audioUrl, mime, guid, seen_at AS seenAt, arrived_as AS arrivedAs`;

export function awaitedEpisode(db: Db, ref: MediaRef): AwaitedEpisode | undefined {
  if (!isAwaitedEpisode(ref)) return undefined;
  return statement(db, `SELECT ${COLUMNS} FROM awaited_episodes WHERE id = ?`).get(ref.id) as
    AwaitedEpisode | undefined;
}

/** Every one a show has had, arrived or not. */
export const awaitedEpisodesOf = (db: Db, showId: string): AwaitedEpisode[] =>
  statement(db, `SELECT ${COLUMNS} FROM awaited_episodes WHERE show_id = ?`).all(
    showId,
  ) as AwaitedEpisode[];

/** Keeps an episode as its feed has it now. What its audio measured outlasts what the feed says. */
export function keepAwaitedEpisode(db: Db, episode: Omit<AwaitedEpisode, 'arrivedAs'>): void {
  statement(
    db,
    `INSERT INTO awaited_episodes (id, show_id, title, description, published_at, duration, audio_url,
       mime, guid, seen_at)
     VALUES (@id, @showId, @title, @description, @publishedAt, @duration, @audioUrl, @mime, @guid, @seenAt)
     ON CONFLICT (id) DO UPDATE SET title = excluded.title, description = excluded.description,
       published_at = excluded.published_at, duration = COALESCE(duration, excluded.duration),
       audio_url = excluded.audio_url`,
  ).run(episode);
}

export function awaitedEpisodeMeasured(
  db: Db,
  id: string,
  { mime, duration }: { mime: string; duration: number },
): void {
  statement(db, 'UPDATE awaited_episodes SET mime = ?, duration = ? WHERE id = ?').run(
    mime,
    duration,
    id,
  );
}

/** Notes which Audiobookshelf episode one is now, or that it is none. */
export function awaitedEpisodeArrived(db: Db, id: string, episodeId: string | null): void {
  statement(db, 'UPDATE awaited_episodes SET arrived_as = ? WHERE id = ?').run(episodeId, id);
}

/** Forgets those of shows the index no longer has. */
export function forgetAwaitedEpisodes(db: Db): void {
  statement(
    db,
    `DELETE FROM awaited_episodes WHERE NOT EXISTS (
       SELECT 1 FROM index_items WHERE source = 'abs' AND upstream_id = show_id)`,
  ).run();
}
