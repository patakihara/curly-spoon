#!/bin/sh
# once per machine: what build.sh and try/ need, all inside tools/ (Node 22, Python 3)
set -e; cd "$(dirname "$0")"
npm install --no-audit --no-fund
npx playwright install chromium
python3 -m venv .venv && .venv/bin/pip install -q -r requirements.txt
mkdir -p .react && cp node_modules/react/umd/react.production.min.js node_modules/react-dom/umd/react-dom.production.min.js .react/
