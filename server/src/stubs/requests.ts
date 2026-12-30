/**
 * How the server asks the stubs sidecar for a pass before the hour is up: an empty file in a folder
 * both see, `stubs-requests` in the data folder. The sidecar has no port, and it only lists this
 * folder and removes from it, never reading or writing a file there: it is root, and the server is not.
 */
import { readdirSync, rmSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export const REQUESTS_FOLDER = 'stubs-requests';
const ALL = 'run-all';
const ITEM = /^run-item-([\w-]{1,64})$/;

/** Asks for a pass over every podcast, or the one named. */
export async function askForPass(dataDir: string, itemId?: string): Promise<void> {
  const folder = join(dataDir, REQUESTS_FOLDER);
  const name = itemId === undefined ? ALL : `run-item-${itemId}`;
  if (itemId !== undefined && !ITEM.test(name)) throw new Error('not an item id');
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, name), '');
}

export interface Asked {
  all: boolean;
  items: string[];
}

/**
 * What is asked for, each request removed as it is taken, before the pass looks at any feed: one
 * made during the pass is a new one. One that cannot be removed is not taken, or it would run for ever.
 */
export function takeRequests(folder: string, log: (line: string) => void): Asked {
  const asked: Asked = { all: false, items: [] };
  let names: string[];
  try {
    names = readdirSync(folder);
  } catch {
    return asked;
  }
  for (const name of names) {
    const item = ITEM.exec(name)?.[1];
    if (name !== ALL && item === undefined) continue;
    try {
      rmSync(join(folder, name));
    } catch {
      log(`stubs: the request ${name} could not be removed, so it is not taken`);
      continue;
    }
    if (item === undefined) asked.all = true;
    else asked.items.push(item);
  }
  return asked;
}
