#!/bin/sh
# once per cloud machine, in place of setup.sh: the same, with the Playwright and Chromium that are already there
# setup-cloud.sh [<another checkout>…]: links what this one has into those (worktrees)
set -e; T="$(cd "$(dirname "$0")" && pwd)"; cd "$T"
if [ ! -d .react ]; then
  D="$(mktemp -d)"; (cd "$D" && npm init -y >/dev/null && npm install --no-audit --no-fund esbuild typescript@6.0.3 react@18.3.1 react-dom@18.3.1 >/dev/null)
  rm -rf node_modules; mv "$D/node_modules" node_modules
  P="$(dirname "$(node -e "console.log(require.resolve('playwright'))")")"
  ln -sfn "$P" node_modules/playwright; ln -sfn "$(dirname "$P")/playwright-core" node_modules/playwright-core
  python3 -m venv .venv && .venv/bin/pip install -q -r requirements.txt
  mkdir -p .react && cp node_modules/react/umd/react.production.min.js node_modules/react-dom/umd/react-dom.production.min.js .react/
fi
for o in "$@"; do for x in node_modules .venv .react; do ln -sfn "$T/$x" "$o/tools/$x"; done; done
