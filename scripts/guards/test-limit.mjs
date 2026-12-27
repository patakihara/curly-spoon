/**
 * A vitest reporter that holds the repo to its test limit: at most 150 tests in all, every one a
 * unit test vitest runs. A run fails above the limit, and on any test file vitest does not run
 * (browser, Android or node tests), which would escape the count. To add a test, remove one.
 */
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const TEST_LIMIT = 150;

const TEST_FILE = /\.(test|spec)\.[a-z]+$|\/src\/(test|androidTest)[A-Za-z]*\//;
const COUNTED = /^(schema|server|web|design-codegen)\/.*\.test\.tsx?$/;
/** The session hooks' own check: a shell script, not a test of Auralis. */
const NOT_AURALIS = 'scripts/hooks/worktree-gc.test.sh';

/** Test files, committed or not, that the count would miss. */
function uncounted() {
  const root = fileURLToPath(new URL('../..', import.meta.url));
  const args = ['ls-files', '--cached', '--others', '--exclude-standard', '--deduplicate'];
  const deleted = new Set(git(root, ['ls-files', '--deleted']));
  return git(root, args).filter(
    (f) => TEST_FILE.test(f) && !COUNTED.test(f) && f !== NOT_AURALIS && !deleted.has(f),
  );
}

const git = (cwd, args) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    .split('\n')
    .filter(Boolean);

const countTests = (tasks) =>
  tasks.reduce((n, task) => n + (task.type === 'suite' ? countTests(task.tasks) : 1), 0);

export default {
  onFinished(files = []) {
    const total = countTests(files);
    const problems = [];
    if (total > TEST_LIMIT)
      problems.push(
        `${total} tests, over the limit of ${TEST_LIMIT}: remove ${total - TEST_LIMIT}.`,
      );
    const strays = uncounted();
    if (strays.length)
      problems.push(`Only unit tests run by vitest are allowed. Delete:\n  ${strays.join('\n  ')}`);
    for (const problem of problems) console.error(`\ntest limit: ${problem}`);
    if (problems.length) process.exitCode = 1;
  },
};
