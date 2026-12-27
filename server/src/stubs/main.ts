/**
 * The stubs sidecar's entry: the image's second command, run as root with CAP_SYS_ADMIN and no
 * port (`node --import tsx src/stubs/main.ts`). The image sets `UV_THREADPOOL_SIZE=8`: the reader
 * holds one libuv thread while it waits for events, and the file work needs the rest. It arms
 * fanotify on the media root, logging `armed` once it holds the mark (`FAN_ACCESS_PERM`, as the old
 * daemon ran), and hands every read to the hydrator (hydrator.ts): a stub's read waits until its
 * enclosure fills it, every other read is allowed at once; an open that never reads raises nothing.
 *
 * With Audiobookshelf's address and key it also runs a pass (pass.ts) every hour at half past and
 * when the server asks (schedule.ts), each in a process of its own (passProcess.ts), and returns to
 * stubs the files a pass finds due. Settings: settings.ts.
 *
 * The reader waits for events off the main thread (`pollReadable`), so the main thread is always
 * free to answer, including this process's own opens. Event descriptors are read-write: hydration
 * writes through them. SIGTERM ends a running pass, closes the group, which allows anything still
 * waiting, and exits 0.
 */
import { closeSync, existsSync, rmSync, statSync } from 'node:fs';
import { lookup } from 'node:dns/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { enclosureFetch } from '../adapters/http/publicFetch.js';
import { dehydrateIfDue } from './format.js';
import { Hydrator, inodeKey } from './hydrator.js';
import { PROBES_SETTLE_MS } from './job.js';
import {
  FAN_CLASS_CONTENT,
  FAN_CLOEXEC,
  FAN_MARK_ADD,
  FAN_MARK_FILESYSTEM,
  FAN_NONBLOCK,
  FAN_ACCESS_PERM,
  FAN_UNLIMITED_MARKS,
  FAN_UNLIMITED_QUEUE,
  fanotifyInit,
  fanotifyMark,
  fanotifyRespond,
  O_CLOEXEC,
  O_LARGEFILE,
  O_RDWR,
  pollReadable,
  readFanotifyEvents,
} from './libc.js';
import { isPass, processIn } from './oneAtATime.js';
import { type PassProcess, startPass } from './passProcess.js';
import { takeRequests } from './requests.js';
import { schedulePasses } from './schedule.js';
import { stubsSettings } from './settings.js';
import type { DueFile } from './sweep.js';

const { mediaRoot, pauseMarker, requests, mode, abs, ownOrigin } = stubsSettings(process.env);
const log = (line: string) => void process.stdout.write(`${line}\n`);
/** How long one wait for events lasts before the reader looks at `stopped` again. */
const WAIT_MS = 1000;

/**
 * Clears the marker a killed pass left, or a sidecar that stopped with a pass running, which ends
 * with it. Audiobookshelf may still be probing what that pass wrote, so it stands a minute longer. The
 * marker of a pass still running, one started by hand too, is that pass's to clear.
 */
async function clearLeftMarker(): Promise<void> {
  const isLeft = () => {
    const pid = processIn(pauseMarker);
    return existsSync(pauseMarker) && (pid === null || !isPass(pid));
  };
  if (!isLeft()) return;
  await sleep(PROBES_SETTLE_MS);
  if (!isLeft()) return;
  rmSync(pauseMarker, { force: true });
  log('stubs: cleared the pause marker a killed pass left');
}

const group = fanotifyInit(
  FAN_CLOEXEC | FAN_NONBLOCK | FAN_CLASS_CONTENT | FAN_UNLIMITED_QUEUE | FAN_UNLIMITED_MARKS,
  O_RDWR | O_LARGEFILE | O_CLOEXEC,
);
fanotifyMark(group, FAN_MARK_ADD | FAN_MARK_FILESYSTEM, FAN_ACCESS_PERM, mediaRoot);
log(`stubs: armed on ${mediaRoot}`);

let stopped = false;
let answered = 0;
const hydrator = new Hydrator({
  ownPid: process.pid,
  respond: (fd, answer) => {
    fanotifyRespond(group, fd, answer);
    answered += 1;
  },
  fetchEnclosure: enclosureFetch({
    lookup: async (host) => (await lookup(host, { all: true })).map(({ address }) => address),
    ownOrigin,
  }),
  mode,
  pauseMarker,
  log,
});

async function read(): Promise<void> {
  const buffer = Buffer.alloc(64 * 1024);
  while (!stopped) {
    try {
      if (!(await pollReadable(group, WAIT_MS)) || stopped) continue;
      for (const event of readFanotifyEvents(group, buffer)) hydrator.handle(event);
    } catch (error) {
      if (stopped) return;
      log(`stubs: reading events failed: ${String(error)}`);
      await new Promise((done) => setTimeout(done, 100));
    }
  }
}
void read();

// Async, so that a file gone since the pass listed it fails its own asking and nothing else.
const dehydrate = async ({ path, progress }: DueFile) =>
  hydrator.locks.run(inodeKey(statSync(path)), () =>
    dehydrateIfDue(path, { now: Date.now(), progress }),
  );

let pass: PassProcess | null = null;
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    stopped = true;
    pass?.stop();
    closeSync(group);
    log(`stubs: stopped after ${answered} opens`);
    process.exit(0);
  });
}

// Before any pass can set its own.
await clearLeftMarker();
if (abs === null) log('stubs: no ABS_URL and ABS_PROVISION_KEY_FILE, so no pass runs');
else {
  schedulePasses({
    take: () => takeRequests(requests, log),
    run: async (onlyItem) => {
      const started = startPass(new URL('./runPass.ts', import.meta.url), dehydrate, onlyItem);
      pass = started;
      try {
        await started.ended;
      } finally {
        pass = null;
        await clearLeftMarker();
      }
    },
    log,
  });
}
