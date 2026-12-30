/**
 * The process a pass runs in, and what the two say to each other. A pass reads feeds of 10 MB and
 * more, which takes seconds during which its process does nothing else; in the sidecar's own, every
 * read on the media disk would wait for that. A pass's reads wait for the sidecar's answer like
 * anybody's, so reading a stub here fills it. Its memory goes back when it ends.
 *
 * The pass asks the sidecar to return a file to a stub, since the locks hydration holds are there.
 */
import { type ChildProcess, fork } from 'node:child_process';
import type { DehydrateOutcome } from './format.js';
import type { DueFile } from './sweep.js';

interface Ask {
  n: number;
  file: DueFile;
}
interface Answer {
  n: number;
  outcome?: DehydrateOutcome;
  error?: string;
}

export interface PassProcess {
  /** Resolves when the pass has ended well; rejects when it has not. */
  readonly ended: Promise<void>;
  stop(): void;
}

/**
 * A pass's heap, in MB: the feeds it reads leave much behind, and uncapped it grew past 330 MB in all.
 * With 96 it still got through every podcast of the household; this leaves room for longer feeds.
 */
const HEAP_MB = 160;

/** Starts `script` as a pass, over every podcast or the one named, answering what it asks. */
export function startPass(
  script: string | URL,
  dehydrate: (file: DueFile) => Promise<DehydrateOutcome>,
  onlyItem?: string,
): PassProcess {
  const child: ChildProcess = fork(script, onlyItem === undefined ? [] : [onlyItem], {
    execArgv: [...process.execArgv, `--max-old-space-size=${HEAP_MB}`],
  });
  child.on('message', (message) => {
    const { n, file } = message as Ask;
    const answer = (what: Omit<Answer, 'n'>) => {
      if (child.connected) child.send({ n, ...what } satisfies Answer, () => undefined);
    };
    // Whatever goes wrong with one file is that file's answer, never the end of this process.
    const freed = Promise.resolve().then(() => dehydrate(file));
    freed.then(
      (outcome) => answer({ outcome }),
      (error: unknown) => answer({ error: String(error) }),
    );
  });
  const ended = new Promise<void>((resolve, reject) => {
    child.on('error', reject);
    child.on('exit', (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`the pass ended with ${signal ?? code}`));
    });
  });
  return { ended, stop: () => void child.kill() };
}

/** In a pass's process: how it asks for a file to return to a stub; null when nobody started it. */
export function askSidecar(): ((file: DueFile) => Promise<DehydrateOutcome>) | null {
  if (process.send === undefined) return null;
  const waiting = new Map<number, (answer: Answer) => void>();
  let last = 0;
  process.on('message', (message) => {
    const answer = message as Answer;
    waiting.get(answer.n)?.(answer);
    waiting.delete(answer.n);
  });
  // The sidecar is gone, and with it whoever answers.
  process.on('disconnect', () => process.exit(1));
  return (file) =>
    new Promise((resolve, reject) => {
      const n = ++last;
      waiting.set(n, ({ outcome, error }) => {
        if (outcome === undefined) reject(new Error(error ?? 'no outcome'));
        else resolve(outcome);
      });
      process.send!({ n, file } satisfies Ask);
    });
}
