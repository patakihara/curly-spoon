/**
 * When a pass runs: every hour at half past, after Audiobookshelf's own check of the feeds on the
 * hour, and within seconds of being asked for (requests.ts). One at a time; what is asked for during
 * a pass waits for its end.
 */
import type { Asked } from './requests.js';

export const LOOK_EVERY_MS = 10_000;
const HOUR_MS = 3600 * 1000;

/** The next half past the hour after `now`. */
export const nextHalfPast = (now: number): number =>
  Math.floor((now - HOUR_MS / 2) / HOUR_MS) * HOUR_MS + HOUR_MS * 1.5;

export interface ScheduleOptions {
  readonly take: () => Asked;
  /** Runs one pass to its end, over every podcast or the one named. */
  readonly run: (onlyItem: string | undefined) => Promise<void>;
  readonly now?: () => number;
  readonly log: (line: string) => void;
}

/** Looks every 10 seconds whether a pass is due; answers what stops it. */
export function schedulePasses({ take, run, now = Date.now, log }: ScheduleOptions): () => void {
  let due = nextHalfPast(now());
  let running = false;
  const look = async () => {
    const isDue = now() >= due;
    const { all, items } = take();
    if (isDue) due = nextHalfPast(now());
    // A pass over every podcast covers the ones asked for by name.
    for (const item of isDue || all ? [undefined] : items) {
      // One podcast's failure keeps none of the others asked for from its turn.
      await run(item).catch((error: unknown) => log(`stubs: a pass failed: ${String(error)}`));
    }
  };
  const timer = setInterval(() => {
    if (running) return;
    running = true;
    look()
      .catch((error: unknown) => log(`stubs: looking for a pass to run failed: ${String(error)}`))
      .finally(() => (running = false));
  }, LOOK_EVERY_MS);
  return () => clearInterval(timer);
}
