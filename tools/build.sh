#!/bin/sh
# build.sh [<repo> [<out>]]: the whole site as one <out>/index.html (default: this repo, .out/site)
T="$(cd "$(dirname "$0")" && pwd)"; SRC="${1:-$T/..}"; OUT="${2:-$T/../.out/site}"; mkdir -p "$OUT"
ESBUILD="$T/node_modules/.bin/esbuild" PYTHON="$T/.venv/bin/python" REACT_UMD="$T/.react" node "$SRC/platforms/web/build-artifact.mjs" "$SRC" "$OUT"
