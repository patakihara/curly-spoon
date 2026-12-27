/**
 * Stop hook: asks the session to publish before it ends when a published source (plan, and the
 * others in published-sources.json) differs from design/published.json, committed or not. It
 * looks at most once an hour across all sessions, so most replies wait for nothing. It
 * blocks at most once per stop attempt (stop_hook_active lets the second stop through), never a
 * subagent, and never while the usage gate is denying tools: it reads the gate's cached verdict
 * read-only, and never calls ssh or budget.py. Fails open on any error.
 *
 * CLI: node scripts/guards/stop-publish.mjs < payload.json
 */
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { repoRoot, runHook } from './hook.mjs';
import { describeDrift, publishedDrift } from './published.mjs';

const FRESH_MS = 15 * 60 * 1000;
const EVERY_MS = 60 * 60 * 1000;

const cacheFile = (name) =>
  join(process.env.XDG_CACHE_HOME || join(process.env.HOME || homedir(), '.cache'), name);

/** Whether an hour has passed since the last look; if so, this one counts as the look. */
function due() {
  const stamp = cacheFile('auralis-stop-publish');
  try {
    if (Date.now() - statSync(stamp).mtimeMs < EVERY_MS) return false;
  } catch {
    // never looked
  }
  mkdirSync(dirname(stamp), { recursive: true });
  writeFileSync(stamp, '');
  return true;
}

function gateBlocking() {
  const cache = cacheFile('auralis-budget.json');
  try {
    const fresh = Date.now() - statSync(cache).mtimeMs < FRESH_MS;
    return fresh && JSON.parse(readFileSync(cache, 'utf8')).verdict === 'over';
  } catch {
    return false;
  }
}

runHook('stop-publish', (payload) => {
  if (payload.stop_hook_active === true) return null;
  if (payload.hook_event_name === 'SubagentStop') return null;
  if (typeof payload.agent_id === 'string' && payload.agent_id) return null;
  if (gateBlocking() || !due()) return null;
  const drift = publishedDrift({ root: repoRoot(payload), worktree: true });
  if (!drift.length) return null;
  return {
    decision: 'block',
    reason: `Unpublished changes:\n${describeDrift(drift).join('\n')}\nCommit them, render and publish (docs/plan/README.md, Commands and the publishing steps), run record-publish.mjs and commit design/published.json. If publishing cannot happen now, say why in one line and stop again.`,
  };
});
