/**
 * One pass at a time, whoever starts it: the sidecar's hourly one, or one run by hand in the same
 * container. Two at once would each let hydration go on while the other still needs it held back.
 */
import { readFileSync, rmSync, writeFileSync } from 'node:fs';

const LOOK_EVERY_MS = 5_000;

/** The process a file names, in its first word; null when it names none. */
export function processIn(file: string): number | null {
  try {
    const pid = parseInt(readFileSync(file, 'utf8'), 10);
    return Number.isInteger(pid) && pid > 0 ? pid : null;
  } catch {
    return null;
  }
}

/** Whether that process is a pass, still running: after a restart its number may be another's. */
export function isPass(pid: number): boolean {
  try {
    return /\brunPass\b/.test(readFileSync(`/proc/${pid}/cmdline`, 'utf8'));
  } catch {
    return false;
  }
}

/** Waits until no other pass runs, then holds the place; answers what gives it up. */
export async function takeTurn(
  lock: string,
  {
    sleep,
    log,
    isRunning = isPass,
  }: {
    sleep: (ms: number) => Promise<void>;
    log: (line: string) => void;
    isRunning?: (pid: number) => boolean;
  },
): Promise<() => void> {
  for (let told = false; ; told = true) {
    try {
      writeFileSync(lock, `${process.pid}\n`, { flag: 'wx' });
      return () => {
        if (processIn(lock) === process.pid) rmSync(lock, { force: true });
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
    const holder = processIn(lock);
    if (holder === null || holder === process.pid || !isRunning(holder)) {
      rmSync(lock, { force: true });
      continue;
    }
    if (!told) log('stubs job: another pass is running, waiting for its end');
    await sleep(LOOK_EVERY_MS);
  }
}
