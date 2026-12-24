/**
 * Imports a person's listening history, lists what was imported, or takes an import out again. It runs
 * beside the server, on its database, and reads the export from its input, so no copy is made:
 *
 *   docker exec -i auralis node --import tsx src/history/main.ts import <username> spotify <label> < file
 *   docker exec auralis node --import tsx src/history/main.ts list
 *   docker exec auralis node --import tsx src/history/main.ts remove <id>
 *
 * An export read again gives the plays held without an album theirs. It prints counts only.
 */
import { join } from 'node:path';
import { text } from 'node:stream/consumers';
import Database from 'better-sqlite3';
import { loadConfig } from '../config.js';
import {
  fillAlbums,
  importedYears,
  importPlays,
  listPlayImports,
  removePlayImport,
} from '../store/importedPlays.js';
import { listUsers } from '../store/users.js';
import { readSpotify, readYoutube } from './exports.js';

const say = (line: string) => process.stdout.write(`${line}\n`);
const [command, ...args] = process.argv.slice(2);
const db = new Database(join(loadConfig().dataDir, 'auralis.sqlite'), { fileMustExist: true });
db.pragma('foreign_keys = ON');
try {
  const users = listUsers(db);
  if (command === 'import') {
    const [username, source, label = ''] = args;
    const user = users.find((one) => one.username === username);
    if (user === undefined) throw new Error('no such person');
    if (source !== 'spotify' && source !== 'youtube') throw new Error('spotify or youtube?');
    const { plays, left } = (source === 'spotify' ? readSpotify : readYoutube)(
      await text(process.stdin),
    );
    const from = { userId: user.id, source, label, at: Date.now() } as const;
    const added = importPlays(db, from, plays);
    say(`${plays.length} plays of songs, ${added?.plays ?? 0} new, as import ${added?.id ?? '-'}`);
    say(`given their album: ${fillAlbums(db, user.id, source, plays)}`);
    for (const [why, count] of Object.entries(left)) say(`left out, ${why}: ${count}`);
  } else if (command === 'list') {
    for (const { id, source, label, plays } of listPlayImports(db))
      say(`${id}  ${source}  ${label}: ${plays} plays`);
    for (const user of users)
      for (const { source, year, plays } of importedYears(db, user.id))
        say(`${source} ${year}: ${plays}`);
  } else if (command === 'remove') {
    if (!removePlayImport(db, Number(args[0]))) throw new Error('no such import');
    say('removed');
  } else throw new Error('import, list or remove?');
} catch (err) {
  process.stderr.write(`${err instanceof Error ? err.message : 'failed'}\n`);
  process.exitCode = 1;
} finally {
  db.close();
}
