/**
 * One pass of the stubs, as its own process (passProcess.ts): `runPass.ts [item id]`, started by the
 * sidecar. Run by hand it does the same, save returning files to stubs, which only the sidecar can.
 */
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { AbsProvisioner } from '../adapters/audiobookshelf/provision.js';
import { feedReader } from '../adapters/feed/client.js';
import { enclosureFetch, feedFetch } from '../adapters/http/publicFetch.js';
import { readSecretFile } from '../secretFile.js';
import { describe } from './logs.js';
import { runPass } from './pass.js';
import { takeTurn } from './oneAtATime.js';
import { askSidecar } from './passProcess.js';
import { rangeGet } from './rangeGet.js';
import { stubsSettings } from './settings.js';

const FEED_TIMEOUT_MS = 60_000;

const { abs, ownOrigin, lock, ...settings } = stubsSettings(process.env);
if (abs === null) throw new Error('a pass needs ABS_URL and ABS_PROVISION_KEY_FILE');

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
    readFeed: feedReader(feedFetch({ ownOrigin }), { timeoutMs: FEED_TIMEOUT_MS }),
    rangeGet: rangeGet(enclosureFetch({ ownOrigin })),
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
