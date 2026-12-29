/**
 * Connects a person's YouTube account, says how it stands, or disconnects it, for whoever runs the
 * server. It runs beside the server, on its database, and reads the sign-in from its input, so no copy
 * is made; the server's sync takes it up within five minutes:
 *
 *   docker exec -i auralis node --import tsx src/youtube/main.ts connect <username> < cookies.txt
 *   docker exec auralis node --import tsx src/youtube/main.ts state <username>
 *   docker exec auralis node --import tsx src/youtube/main.ts disconnect <username>
 *
 * It prints the state only, never anything of the sign-in.
 */
import { join } from 'node:path';
import { text } from 'node:stream/consumers';
import Database from 'better-sqlite3';
import { loadConfig } from '../config.js';
import { loadSecretKey } from '../crypto/secretBox.js';
import { getUserByUsername } from '../store/users.js';
import { disconnectAccount, youtubeAccount } from '../store/youtubeAccounts.js';
import { connectYoutube } from '../listening/youtubeSync.js';

const config = loadConfig();
const [command, username = ''] = process.argv.slice(2);
const db = new Database(join(config.dataDir, 'auralis.sqlite'), { fileMustExist: true });
db.pragma('foreign_keys = ON');
try {
  const user = getUserByUsername(db, username);
  if (user === null) throw new Error('no such person');
  if (command === 'connect') {
    const key = loadSecretKey({ file: config.secretKeyFile, env: config.secretKey });
    await connectYoutube({ db, key, fetch, now: Date.now }, user.id, await text(process.stdin));
  } else if (command === 'disconnect') disconnectAccount(db, user.id);
  else if (command !== 'state') throw new Error('connect, state or disconnect?');
  const account = youtubeAccount(db, user.id);
  const synced = account?.lastSyncedAt ?? null;
  process.stdout.write(
    `${account?.state ?? 'off'}, last synced: ${synced === null ? 'never' : new Date(synced).toISOString()}\n`,
  );
} catch (err) {
  process.stderr.write(`${err instanceof Error ? err.message : 'failed'}\n`);
  process.exitCode = 1;
} finally {
  db.close();
}
