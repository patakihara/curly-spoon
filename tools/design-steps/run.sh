# run.sh <html> <dir>: all shots, one chrome at a time
S=$(dirname $0)/..; cd $(dirname $0); mkdir -p $2
for size in phone desk; do
 node shoot.mjs $1 $2 $size dark browse,lib,libOpen,album,artist,episode
 node shoot.mjs $1 $2 $size dark search,menu,more,player,upnext,lyrics
 node shoot.mjs $1 $2 $size dark related,mini,drawer,settings,playback,look
 node shoot.mjs $1 $2 $size dark dialog,snack,signin,account
done
node shoot.mjs $1 $2 phone light browse,libOpen,album,artist,player,upnext
node shoot.mjs $1 $2 phone light settings,menu,snack,dialog,search,mini
node shoot.mjs $1 $2 desk light browse,libOpen,album,player,settings,menu
