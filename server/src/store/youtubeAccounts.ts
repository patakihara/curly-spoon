/**
 * Each person's YouTube account (migration 72): its cookies, encrypted with the person's id bound in, so
 * a ciphertext moved to another row fails to decrypt; whether YouTube still takes them; and when it last
 * synced. With it goes the place last seen of each video on YouTube and here, which tells the side that
 * changed since. Disconnecting deletes all of it. Which account it is is kept only as a keyed hash, to tell
 * another account from the same one connected again.
 *
 * Whoever works on an account names the connection it read (`connectedAt`), so nothing is written for
 * one disconnected or connected again meanwhile.
 */
import { createHmac } from 'node:crypto';
import { z } from 'zod';
import { type Cookies, cookiesSchema } from '../adapters/youtube/cookies.js';
import type { YtPlace } from '../adapters/youtube/schemas.js';
import { decryptSecret, encryptSecret } from '../crypto/secretBox.js';
import type { Db } from './connection.js';

export interface StoredYoutubeAccount {
  userId: string;
  state: 'connected' | 'expired';
  /** When this sign-in was stored (ms), which tells one connection from the next. */
  connectedAt: number;
  lastSyncedAt: number | null;
}

const AccountRow = z
  .object({
    user_id: z.string(),
    state: z.enum(['connected', 'expired']),
    connected_at: z.number(),
    last_synced_at: z.number().nullable(),
  })
  .transform((row): StoredYoutubeAccount => ({
    userId: row.user_id,
    state: row.state,
    connectedAt: row.connected_at,
    lastSyncedAt: row.last_synced_at,
  }));

const COLUMNS = 'user_id, state, connected_at, last_synced_at';

/** `|youtube` keeps it from decrypting as one of the person's upstream tokens. */
const aad = (userId: string) => `${userId}|youtube`;

export function youtubeAccount(db: Db, userId: string): StoredYoutubeAccount | null {
  const row = db.prepare(`SELECT ${COLUMNS} FROM youtube_accounts WHERE user_id = ?`).get(userId);
  return row === undefined ? null : AccountRow.parse(row);
}

export function connectedAccounts(db: Db): StoredYoutubeAccount[] {
  return z
    .array(AccountRow)
    .parse(
      db
        .prepare(
          `SELECT ${COLUMNS} FROM youtube_accounts WHERE state = 'connected' ORDER BY user_id`,
        )
        .all(),
    );
}

/**
 * Connects a person's account, `accountId` being YouTube's id of it, or null when it is not known. What was
 * last seen and synced stays when it is connected again, and goes when it is known to be another account.
 */
export function connectAccount(
  db: Db,
  key: Buffer,
  userId: string,
  { cookies, accountId }: { cookies: Cookies; accountId: string | null },
  now: number,
): void {
  const hash =
    accountId === null
      ? null
      : createHmac('sha256', key)
          .update(`${aad(userId)}|${accountId}`)
          .digest('base64');
  db.transaction(() => {
    db.prepare('DELETE FROM youtube_accounts WHERE user_id = ? AND account_hash <> ?').run(
      userId,
      hash,
    );
    db.prepare(
      `INSERT INTO youtube_accounts (user_id, cookies_ciphertext, account_hash, state, connected_at)
       VALUES (?, ?, ?, 'connected', ?)
       ON CONFLICT DO UPDATE SET cookies_ciphertext = excluded.cookies_ciphertext,
         account_hash = COALESCE(excluded.account_hash, account_hash), state = 'connected',
         connected_at = max(excluded.connected_at, connected_at + 1)`,
    ).run(userId, encryptSecret(JSON.stringify(cookies), key, aad(userId)), hash, now);
  })();
}

export function disconnectAccount(db: Db, userId: string): void {
  db.prepare('DELETE FROM youtube_accounts WHERE user_id = ?').run(userId);
}

export function cookiesOf(db: Db, key: Buffer, userId: string): Cookies | null {
  const blob = db
    .prepare('SELECT cookies_ciphertext FROM youtube_accounts WHERE user_id = ?')
    .pluck()
    .get(userId) as string | undefined;
  return blob === undefined
    ? null
    : cookiesSchema.parse(JSON.parse(decryptSecret(blob, key, aad(userId))));
}

type Connection = Pick<StoredYoutubeAccount, 'userId' | 'connectedAt'>;

/** Keeps the cookies as YouTube changed them. */
export function keepCookies(
  db: Db,
  key: Buffer,
  { userId, connectedAt }: Connection,
  cookies: Cookies,
): void {
  db.prepare(
    `UPDATE youtube_accounts SET cookies_ciphertext = ? WHERE user_id = ? AND connected_at = ?`,
  ).run(encryptSecret(JSON.stringify(cookies), key, aad(userId)), userId, connectedAt);
}

export function accountExpired(db: Db, { userId, connectedAt }: Connection): void {
  db.prepare(
    `UPDATE youtube_accounts SET state = 'expired' WHERE user_id = ? AND connected_at = ?`,
  ).run(userId, connectedAt);
}

export function accountSynced(db: Db, { userId, connectedAt }: Connection, now: number): void {
  db.prepare(
    `UPDATE youtube_accounts SET last_synced_at = ? WHERE user_id = ? AND connected_at = ?`,
  ).run(now, userId, connectedAt);
}

/** Where a person was in a video when last looked at, on each side; null for nowhere. */
export interface SeenPlaces {
  youtube: YtPlace | null;
  own: YtPlace | null;
}

const place = (position: number | null, finished: number | null): YtPlace | null =>
  position === null ? null : { position, finished: finished === 1 };

const SeenRow = z
  .object({
    video_id: z.string(),
    youtube_position: z.number().nullable(),
    youtube_finished: z.number().nullable(),
    own_position: z.number().nullable(),
    own_finished: z.number().nullable(),
  })
  .transform((row): [string, SeenPlaces] => [
    row.video_id,
    {
      youtube: place(row.youtube_position, row.youtube_finished),
      own: place(row.own_position, row.own_finished),
    },
  ]);

/** What was last seen of each video, by its id. */
export function seenPlaces(db: Db, userId: string): Map<string, SeenPlaces> {
  const rows = db.prepare('SELECT * FROM youtube_places WHERE user_id = ?').all(userId);
  return new Map(z.array(SeenRow).parse(rows));
}

export function keepSeen(
  db: Db,
  { userId, connectedAt }: Connection,
  videoId: string,
  { youtube, own }: SeenPlaces,
): void {
  const columns = (p: YtPlace | null) => (p === null ? [null, null] : [p.position, +p.finished]);
  db.prepare(
    `INSERT INTO youtube_places (user_id, video_id, youtube_position, youtube_finished,
       own_position, own_finished)
     SELECT ?, ?, ?, ?, ?, ?
     WHERE EXISTS (SELECT 1 FROM youtube_accounts WHERE user_id = ? AND connected_at = ?)
     ON CONFLICT DO UPDATE SET youtube_position = excluded.youtube_position,
       youtube_finished = excluded.youtube_finished, own_position = excluded.own_position,
       own_finished = excluded.own_finished`,
  ).run(userId, videoId, ...columns(youtube), ...columns(own), userId, connectedAt);
}
