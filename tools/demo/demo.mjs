// The mockup's own address (tools/demo/server.py), from Claude's side. Each request is signed with the private key: env DEMO_KEY, a file
// kept outside this repo. The address: env DEMO_URL, else the one below.
//   node tools/demo/demo.mjs send                       build the web app (tools/build.sh first) and make it the version everyone gets
//   node tools/demo/demo.mjs comments [all]             the open comments (or all), each with where it was made
//   node tools/demo/demo.mjs done <id> [reply]          a comment is dealt with, with words for the one who made it
//   node tools/demo/demo.mjs reply <id> <reply>         answer it and leave it open
//   node tools/demo/demo.mjs pack <folder>              only write the web app's files there
import { createHash, createPrivateKey, randomBytes, sign } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { webApp } from './app.mjs';
const ROOT = fileURLToPath(new URL('../..', import.meta.url)), URL_ = process.env.DEMO_URL || 'https://demo.listen.delivarr.net';
const [what, id, ...words] = process.argv.slice(2);
async function ask(method, path, body = '') {
  if (typeof body === 'object' && !Buffer.isBuffer(body)) body = JSON.stringify(body);
  const at = String(Math.floor(Date.now() / 1000)), nonce = randomBytes(16).toString('hex'), hash = createHash('sha256').update(body).digest('hex');
  const signature = sign(null, Buffer.from([method, path, at, nonce, hash].join('\n')), createPrivateKey(readFileSync(process.env.DEMO_KEY))).toString('base64');
  const r = await fetch(URL_ + path, { method, body: body.length ? body : undefined, redirect: 'manual', headers: { 'X-Time': at, 'X-Nonce': nonce, 'X-Hash': hash, 'X-Signature': signature } });
  if (r.status !== 200) throw new Error(method + ' ' + path + ': ' + r.status + ' ' + (await r.text()).slice(0, 300));
  return r.json();
}
const build = () => { const commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim(), html = readFileSync(ROOT + '.out/site/index.html', 'utf8');
  const version = commit + '-' + createHash('sha256').update(html + ['app.mjs', 'client.js'].map(f => readFileSync(ROOT + 'tools/demo/' + f)).join('')).digest('hex').slice(0, 8); return { version, files: webApp(html, version, ROOT) }; };
if (what === 'send') {
  const { version, files } = build();
  if ((await ask('GET', '/_claude/comments')).version === version) console.log('already there:', version);
  else { for (const [name, data] of Object.entries(files)) await ask('POST', '/_claude/site/' + version + '/' + name, Buffer.from(data)); console.log('sent', (await ask('POST', '/_claude/show/' + version)).version); }
}
else if (what === 'pack') { mkdirSync(id, { recursive: true }); const { version, files } = build(); Object.entries(files).forEach(([k, v]) => writeFileSync(id + '/' + k, v)); console.log('packed', version); }
else if (what === 'comments') { const { comments } = await ask('GET', '/_claude/comments'); console.log(JSON.stringify(id === 'all' ? comments : comments.filter(c => c.state === 'open'), null, 1)); }
else if (what === 'done' || what === 'reply') console.log(JSON.stringify(await ask('POST', '/_claude/comments/' + id, { ...(what === 'done' ? { state: 'done' } : {}), ...(words.length ? { reply: words.join(' ') } : {}) })));
else console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\nimport')[0]);
