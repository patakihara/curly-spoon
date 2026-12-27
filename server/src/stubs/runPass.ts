/**
 * One pass of the stubs, as its own process (passProcess.ts): `runPass.ts [item id]`, started by the
 * sidecar. Run by hand it does the same, save returning files to stubs, which only the sidecar can.
 */
import { lookup } from 'node:dns/promises';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { AbsProvisioner } from '../adapters/audiobookshelf/provision.js';
import { readNamedFeed } from '../adapters/feed/client.js';
import { enclosureFetch, feedFetch } from '../adapters/http/publicFetch.js';
import { readSecretFile } from '../secretFile.js';
import { describe } from './logs.js';
import { runPass } from './pass.js';
import { takeTurn } from './oneAtATime.js';
import { askSidecar } from './passProcess.js';
import { rangeGet } from './rangeGet.js';
import { stubsSettings } from './settings.js';

/** Two of the household's shows list every episode in 9 and 11 MB, past what the server reads. */
const FEED_MAX_BYTES = 64 * 1024 * 1024;
const FEED_TIMEOUT_MS = 60_000;

const { abs, ownOrigin, lock, ...settings } = stubsSettings(process.env);
if (abs === null) throw new Error('a pass needs ABS_URL and ABS_PROVISION_KEY_FILE');

const guard = {
  lookup: async (host: string) => (await lookup(host, { all: true })).map(({ address }) => address),
  ownOrigin,
};
const readFeed = feedFetch(guard);
const log = (line: string) => void process.stdout.write(`${line}\n`);
let failed = false;
mkdirSync(dirname(lock), { recursive: true });
const giveUpTurn = await takeTurn(lock, { sleep, log });
await runPass(
  {
    ...settings,
    abs: new AbsProvisioner({
      baseUrl: abs.url,
      provisionKey: readSecretFile(abs.keyFile, 'ABS_PROVISION_KEY'),
      fetch,
    }),
    readFeed: async (url) =>
      (await readNamedFeed(readFeed, url, { timeoutMs: FEED_TIMEOUT_MS, maxBytes: FEED_MAX_BYTES }))
        .feed,
    rangeGet: rangeGet(enclosureFetch(guard)),
    dehydrate: askSidecar(),
    log,
  },
  { onlyItem: process.argv[2] },
).catch((error: unknown) => {
  failed = true;
  log(`stubs job: the pass failed: ${describe(error)}`);
});
// The channel to the sidecar would keep this process waiting for messages.
giveUpTurn();
process.exit(failed ? 1 : 0);
