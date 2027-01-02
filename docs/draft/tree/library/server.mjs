// the repo, with this folder laid over it at /_lib and today's bench page at /Bench.html (nothing is written to the repo)
import http from 'node:http'; import {readFile} from 'node:fs/promises'; import {fileURLToPath} from 'node:url'; import path from 'node:path';
const here=path.dirname(fileURLToPath(import.meta.url)), repo='/home/user/curly-spoon';
const type={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.json':'application/json','.css':'text/css','.woff2':'font/woff2','.ttf':'font/ttf','.jpg':'image/jpeg','.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml'};
export const serve=()=>new Promise(done=>{ const s=http.createServer(async(q,r)=>{ const p=decodeURIComponent(new URL(q.url,'http://x').pathname); const f=p==='/Bench.html'?here+'/Bench.html':p.startsWith('/_lib/')?here+p.slice(5):repo+p;
  try{ const b=await readFile(f); r.writeHead(200,{'content-type':type[path.extname(f)]||'application/octet-stream','cache-control':'no-store'}); r.end(b);}catch{ r.writeHead(404); r.end(); } }).listen(0,()=>done({port:s.address().port,close:()=>s.close()})); });
