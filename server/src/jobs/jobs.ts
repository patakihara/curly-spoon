/**
 * The server's jobs, each added once and all stopped together. Stopping starts no new run, tells those
 * going to end (`signal`), and waits a moment for them, so the database is not closed under one that is
 * nearly done. One that waits on a slow service past that is left, and logged by its own name when it fails.
 */
import { type JobLog, scheduleJob, type ServerJob } from './schedule.js';

/** How long a stop waits for the runs going. */
const GRACE_MS = 3_000;

export class Jobs {
  private readonly stopping = new AbortController();
  private readonly timers: (() => void)[] = [];
  private readonly going = new Set<Promise<void>>();

  constructor(private readonly log: JobLog) {}

  /** Runs `job` soon, then once per interval; null is a job the configuration leaves out. */
  add(job: ServerJob | null): void {
    if (job === null) return;
    const run = (): Promise<void> => {
      const going = job.run(this.stopping.signal).finally(() => this.going.delete(going));
      this.going.add(going);
      return going;
    };
    this.timers.push(scheduleJob({ ...job, run }, this.log));
  }

  async stop(): Promise<void> {
    for (const stop of this.timers) stop();
    this.stopping.abort();
    let timer: NodeJS.Timeout | undefined;
    const waited = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, GRACE_MS);
    });
    await Promise.race([Promise.allSettled(this.going), waited]);
    clearTimeout(timer);
  }
}
