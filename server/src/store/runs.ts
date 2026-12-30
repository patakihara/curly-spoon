/**
 * A person's runs of podcasts and books (migration 57): where they are in each listen of one, on
 * whichever device. The API calls a run a listen, the word a person sees. A podcast's names the episode it is on and which way it goes; a book's, its chapter. Which run
 * a play starts, goes on with or moves is `runs/follow.ts`'s to say.
 *
 * Audiobookshelf keeps one position for a title, which is the latest run's: a run before it keeps its
 * own here. The latest is the one heard last. One that ended stays, and never plays by itself again.
 * Each device is on one run of a title (`device_runs`, migration 73): the one it last started or went on
 * with there, which need not be the latest once another device has played.
 *
 * A digest's own run (`list_id`), at most one of a podcast, is no listen of the person's: what finds their
 * runs here passes it over, so it is never a podcast's latest. It says only where the digest is in the podcast;
 * how it moves is `lists/digests.ts`'s to say.
 */
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Db } from './connection.js';
import { statement } from './statements.js';

const Row = z
  .object({
    id: z.string(),
    kind: z.enum(['podcast', 'book']),
    title_id: z.string(),
    episode_id: z.string().nullable(),
    published_at: z.number().nullable(),
    began_on: z.string().nullable(),
    chapter: z.number().nullable(),
    chapter_start: z.number().nullable(),
    chapter_end: z.number().nullable(),
    position_ms: z.number(),
    direction: z.enum(['newer', 'older']).nullable(),
    seed: z.number().nullable(),
    unplayed_only: z.number(),
    listened: z.number(),
    listed: z.number(),
    started_at: z.number(),
    heard_at: z.number(),
    ended_at: z.number().nullable(),
    seen_at: z.number().nullable(),
    aside_from: z.string().nullable(),
    aside_published: z.number().nullable(),
    aside_since: z.number().nullable(),
  })
  .transform((row) => ({
    id: row.id,
    kind: row.kind,
    /** The podcast or the book. */
    title: row.title_id,
    /** The episode a podcast's is on; null in a book. */
    episode: row.episode_id,
    /** When that came out, its place in the podcast should its server no longer have it; null if unknown. */
    published: row.published_at,
    /** The episode a podcast's began on; null in a book. */
    began: row.began_on,
    /** The chapter a book's is in; null in a podcast, and in a book of no chapters. */
    chapter: row.chapter,
    /** Where that lies in the book, in seconds; null where it was not known as the run came to it. */
    span:
      row.chapter_start === null || row.chapter_end === null
        ? null
        : { start: row.chapter_start, end: row.chapter_end },
    /** Where in the episode, or from the start of the book; 0 in one that is only on its chapter so far. */
    ms: row.position_ms,
    /** Which way a podcast's goes; null in a book. */
    direction: row.direction,
    /** What the random order a podcast's goes in is made of; null for one that goes by date, and a book's. */
    seed: row.seed,
    /** It passes over every episode ever played. */
    unplayedOnly: row.unplayed_only === 1,
    /** Seconds listened to in it. */
    listened: row.listened,
    /** A book's has joined the listening list, or was taken off it by hand, and joins it no more. */
    listed: row.listed === 1,
    startedAt: row.started_at,
    heardAt: row.heard_at,
    endedAt: row.ended_at,
    /** What of a podcast reached the index up to then is no news to it; null in a book. */
    seen: row.seen_at,
    /** While a podcast's plays what came out since: where it goes on from, when that came out, and after when it was news. */
    aside:
      row.aside_from === null
        ? null
        : { from: row.aside_from, published: row.aside_published, since: row.aside_since ?? 0 },
  }));
export type StoredRun = z.infer<typeof Row>;

const read = (rows: unknown[]) => z.array(Row).parse(rows);

/** The person's runs of a podcast or a book that have not ended, the latest first. */
export function openRuns(db: Db, userId: string, title: string): StoredRun[] {
  return read(
    statement(
      db,
      `SELECT * FROM runs
       WHERE user_id = ? AND title_id = ? AND ended_at IS NULL AND list_id IS NULL
       ORDER BY heard_at DESC, rowid DESC`,
    ).all(userId, title),
  );
}

/** The person's run heard last of those on `episode` that have not ended; null for none. */
export function openRunOn(db: Db, userId: string, episode: string): StoredRun | null {
  const rows = db
    .prepare(
      `SELECT * FROM runs
       WHERE user_id = ? AND episode_id = ? AND ended_at IS NULL AND list_id IS NULL
       ORDER BY heard_at DESC, rowid DESC LIMIT 1`,
    )
    .all(userId, episode);
  return read(rows)[0] ?? null;
}

/** The person's run that ended last on `episode`, no earlier than `since`; null for none. */
export function endedOn(db: Db, userId: string, episode: string, since: number): StoredRun | null {
  const rows = db
    .prepare(
      `SELECT * FROM runs
       WHERE user_id = ? AND episode_id = ? AND ended_at >= ? AND list_id IS NULL
       ORDER BY ended_at DESC, rowid DESC LIMIT 1`,
    )
    .all(userId, episode, since);
  return read(rows)[0] ?? null;
}

/** The person's run `id`, ended or not; null for none of theirs, or a digest's. */
export function runById(db: Db, userId: string, id: string): StoredRun | null {
  const rows = db
    .prepare('SELECT * FROM runs WHERE id = ? AND user_id = ? AND list_id IS NULL')
    .all(id, userId);
  return read(rows)[0] ?? null;
}

/** Notes which run of `title` a device is on; null for none it names. */
export function putOnRun(db: Db, deviceId: string, title: string, run: string | null): void {
  if (run === null) {
    db.prepare('DELETE FROM device_runs WHERE device_id = ? AND title_id = ?').run(deviceId, title);
    return;
  }
  db.prepare(
    `INSERT INTO device_runs (device_id, title_id, run_id) VALUES (?, ?, ?)
     ON CONFLICT (device_id, title_id) DO UPDATE SET run_id = excluded.run_id`,
  ).run(deviceId, title, run);
}

/** Of `runs` of `title`, the one a device is on; undefined when it is on none of them. */
export function runHere(
  db: Db,
  deviceId: string | null,
  title: string,
  runs: readonly StoredRun[],
): StoredRun | undefined {
  if (deviceId === null) return undefined;
  const row = db
    .prepare<[string, string], { id: string }>(
      'SELECT run_id AS id FROM device_runs WHERE device_id = ? AND title_id = ?',
    )
    .get(deviceId, title);
  return row && runs.find(({ id }) => id === row.id);
}

/** The run of `podcast` that the digest `list` has of its own; null for none. */
export function digestRun(db: Db, list: string, podcast: string): StoredRun | null {
  const rows = db
    .prepare('SELECT * FROM runs WHERE list_id = ? AND title_id = ?')
    .all(list, podcast);
  return read(rows)[0] ?? null;
}

/** Takes the digest `list`'s runs of all podcasts but `kept` away. */
export function dropDigestRuns(db: Db, list: string, kept: readonly string[] = []): void {
  db.prepare(
    `DELETE FROM runs WHERE list_id = ? AND title_id NOT IN (SELECT value FROM json_each(?))`,
  ).run(list, JSON.stringify(kept));
}

/**
 * The digest `list` is played anew, from `episode`: what it was in the middle of is where each podcast begins, and
 * a podcast whose run ended goes from its first again. That of `episode` begins there, wherever it was.
 */
export function restartDigestRuns(db: Db, list: string, episode: string): void {
  db.prepare(
    `DELETE FROM runs WHERE list_id = @list AND (ended_at IS NOT NULL OR (episode_id <> @episode AND
       title_id = (SELECT parent_id FROM index_items WHERE source = 'abs' AND upstream_id = @episode)))`,
  ).run({ list, episode });
  db.prepare('UPDATE runs SET began_on = episode_id WHERE list_id = ?').run(list);
}

/** Takes one run away. */
export function dropRun(db: Db, id: string): void {
  db.prepare('DELETE FROM runs WHERE id = ?').run(id);
}

/** What a run may be kept without: null then. */
type Optional = 'span' | 'seen' | 'aside';

/** Keeps a run as it is now; one with no id is new, the digest `list`'s own where that is given. Answers its id. */
export function keepRun(
  db: Db,
  userId: string,
  run: Omit<StoredRun, 'id' | Optional> &
    Partial<Pick<StoredRun, Optional>> & { id: string | null },
  list: string | null = null,
): string {
  const id = run.id ?? randomUUID();
  const { span, aside, seen = null, ...rest } = run;
  db.prepare(
    `INSERT INTO runs (id, user_id, kind, title_id, episode_id, published_at, began_on, chapter, chapter_start, chapter_end, position_ms, direction, seed,
       unplayed_only, listened, listed, started_at, heard_at, ended_at, seen_at, aside_from,
       aside_published, aside_since, list_id)
     VALUES (@id, @userId, @kind, @title, @episode, @published, @began, @chapter, @chapterStart, @chapterEnd, @ms, @direction, @seed, @unplayedOnly, @listened,
       @listed, @startedAt, @heardAt, @endedAt, @seen, @asideFrom, @asidePublished, @asideSince, @list)
     ON CONFLICT (id) DO UPDATE SET episode_id = excluded.episode_id,
       published_at = excluded.published_at, began_on = excluded.began_on,
       direction = excluded.direction, seed = excluded.seed, chapter = excluded.chapter,
       chapter_start = excluded.chapter_start, chapter_end = excluded.chapter_end,
       position_ms = excluded.position_ms, listened = excluded.listened, listed = excluded.listed,
       started_at = excluded.started_at, heard_at = excluded.heard_at, ended_at = excluded.ended_at,
       seen_at = excluded.seen_at, aside_from = excluded.aside_from,
       aside_published = excluded.aside_published, aside_since = excluded.aside_since`,
  ).run({
    ...rest,
    seen,
    asideFrom: aside?.from ?? null,
    asidePublished: aside?.published ?? null,
    asideSince: aside?.since ?? null,
    chapterStart: span?.start ?? null,
    chapterEnd: span?.end ?? null,
    id,
    userId,
    list,
    unplayedOnly: run.unplayedOnly ? 1 : 0,
    listed: run.listed ? 1 : 0,
  });
  return id;
}

/** Ends the person's runs `ids`, at `at`. */
export function endRuns(db: Db, userId: string, ids: readonly string[], at: number): void {
  const end = db.prepare('UPDATE runs SET ended_at = ? WHERE id = ? AND user_id = ?');
  for (const id of ids) end.run(at, id, userId);
}

/** Keeps the books `ids`, taken off the person's listening list by hand, off it for the runs they are in. */
export function keepOffList(db: Db, userId: string, ids: readonly string[]): void {
  const off = db.prepare(
    `UPDATE runs SET listed = 1
     WHERE user_id = ? AND kind = 'book' AND title_id = ? AND ended_at IS NULL`,
  );
  for (const id of ids) off.run(userId, id);
}

/** Puts the person's runs that are on `episode`, and their digests', back at its start, as it is marked unplayed. */
export function restartOn(db: Db, userId: string, episode: string): void {
  db.prepare(
    'UPDATE runs SET position_ms = 0 WHERE user_id = ? AND episode_id = ? AND ended_at IS NULL',
  ).run(userId, episode);
}
