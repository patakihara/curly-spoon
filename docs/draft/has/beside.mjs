// node beside.mjs [state,…]: today's Library beside the one drawn from app.json, and how many pixels differ → shots/
import { createRequire } from 'node:module'; import { mkdirSync, writeFileSync } from 'node:fs'; import http from 'node:http'; import { readFile } from 'node:fs/promises'; import path from 'node:path';
import { differ } from '../tree/redraw/compare.mjs';
const pw = createRequire(import.meta.url)('playwright'), here = path.dirname(new URL(import.meta.url).pathname), repo = path.resolve(here, '../../..');
const type = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.woff2': 'font/woff2', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml' };
const serve = () => new Promise(done => { const s = http.createServer(async (q, r) => { const p = decodeURIComponent(new URL(q.url, 'http://x').pathname); const f = p === '/Bench.html' ? path.join(here, '../tree/redraw/Bench.html') : p === '/_lib/redraw.js' ? here + '/draw.js' : p.startsWith('/_lib/') ? here + p.slice(5) : repo + p; try { const b = await readFile(f); r.writeHead(200, { 'content-type': type[path.extname(f)] || 'application/octet-stream' }); r.end(b); } catch { r.writeHead(404); r.end(); } }).listen(0, () => done(s)); });
// what is done in each state: to today's app as its own actions, to the new one through its contracts
const P = values => ({ nav: { type: 'setParams', values } });
const STATES = {
  grid: [[], []], list: [[P({ view: 'list' })], ['view=list']], open: [[{ nav: { type: 'toggleExpanded' } }], ['open']], artists: [[P({ kind: 'people' })], ['filters.kind=people']],
  songs: [[P({ kind: 'tracks' })], ['filters.kind=tracks']], books: [[P({ tab: 'audiobooks' })], ['tab=audiobooks']], podcasts: [[P({ tab: 'podcasts' })], ['tab=podcasts']],
  year: [[P({ sort: 'year' })], ['filters.sort=year']], rock: [[{ nav: { type: 'toggleParam', name: 'genre', option: 'Rock' } }], ['filters.genre=Rock']], none: [[{ nav: { type: 'toggleParam', name: 'genre', option: 'Rock' } }, P({ downloaded: true })], ['filters.genre=Rock', 'filters.downloaded=true']],
  requests: [[P({ tab: 'requests' })], ['tab=requests', 'view=list']],
};
const s = await serve(), b = await pw.chromium.launch(), p = await b.newPage({ viewport: { width: 800, height: 720 }, colorScheme: 'dark', reducedMotion: 'reduce' });
p.on('pageerror', e => console.log('ERR', e.stack.slice(0, 600))); p.on('console', m => m.type() !== 'warning' && !/404/.test(m.text()) && console.log('CON', m.text().slice(0, 600)));
await p.goto(`http://localhost:${s.address().port}/Bench.html`); await p.waitForFunction(() => window.ready, null, { timeout: 30000 }); mkdirSync(here + '/shots', { recursive: true });
for (const name of (process.argv[2] || Object.keys(STATES).join()).split(',')) {
  await p.evaluate(async ([old, mine]) => {
    await bench.show('library', []); window.has.start(bench.scene().host);
    for (const m of mine) window.has.act(app => {
      if (m === 'open') return app.page.toggleOpen.do(); const [where, v] = m.split('='), [n, f] = where.split('.'), c = app.page.back.shows.find(x => x.name === n), x = f ? c.filters.find(y => y.name === f) : c;
      const o = (x.options || []).find(y => y.value === v); o ? o.pick() : x.pick(v === 'true' ? true : v);
    });
    bench.scene(); for (const a of old) bench.scene().act(a); await bench.act([]); await bench.act([]);
  }, STATES[name]);
  await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(500);
  const shot = x => p.screenshot({ clip: { x, y: 0, width: 360, height: 720 } }), t = await shot(0), m = await shot(400), r = await differ(p, t, m);
  writeFileSync(`${here}/shots/${name}-today.png`, t); writeFileSync(`${here}/shots/${name}-new.png`, m);
  const L = await p.evaluate(() => bench.last()); console.log(name, (100 * r.far / r.all).toFixed(2) + '%', JSON.stringify(r.rows), '| not drawn:', L.left.join('; ') || '-', '| no tree:', L.noTree.join() || '-');
}
await b.close(); s.close();
