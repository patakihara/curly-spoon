#!/bin/sh
# build.sh <src> <out>
ESBUILD=tools/node_modules/.bin/esbuild PYTHON=tools/.venv/bin/python REACT_UMD=tools/.react node $1/platforms/web/build-artifact.mjs $1 $2
