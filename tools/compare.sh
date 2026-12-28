#!/bin/sh
# compare.sh <before.html> <after.html>: the same screens of two builds, into .out/a and .out/b, and which of them differ
cd "$(dirname "$0")/.."; mkdir -p .out/a .out/b; rm -f .out/a/*.png .out/b/*.png
for v in "a $1" "b $2"; do set -- $v
  for n in browse,lib,libOpen,album,artist,episode,search menu,more,player,upnext,lyrics,related,mini drawer,settings,playback,look,dialog,snack,signin,account; do echo "$2 .out/$1 phone dark $n"; done
  for n in browse,libOpen,album,artist player,menu,settings; do echo "$2 .out/$1 desk dark $n"; done
done | xargs -P4 -L1 node tools/shoot.mjs | grep -v "^[a-zA-Z]* [0-9]*$"
tools/.venv/bin/python tools/differ.py
