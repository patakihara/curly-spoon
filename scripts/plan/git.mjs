/** Git calls for the plan tools, through an injectable `exec(cmd, args, opts) → stdout`. */
import { execFileSync } from 'node:child_process';

export function defaultExec(cmd, args, opts = {}) {
  return execFileSync(cmd, args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 120_000,
    maxBuffer: 64 * 1024 * 1024,
    ...opts,
  });
}

export const git = (exec, root, ...args) => String(exec('git', args, { cwd: root })).trim();
