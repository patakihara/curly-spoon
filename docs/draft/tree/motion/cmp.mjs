// the same two changes in today's app and in the tree-drawn one: every animation paused at the same share of its time, then the boxes compared
import { open, close, D, b } from './probe.mjs';
const AT = [0, 200, 400, 800, 1200, 1600, 2000, 2399];
const seek = async (p, base, want) => { const out = []; for (const e of AT) out.push(await p.evaluate(([e, base, want]) => { const B = document.querySelector(base), R = B.getBoundingClientRect(), k = B.offsetWidth / R.width;
  const all = window.__an || (window.__an = document.getAnimations().filter(a => a.effect && B.contains(a.effect.target))); const end = window.__end || (window.__end = Math.max(...all.map(a => a.effect.getComputedTiming().endTime).filter(isFinite)));
  all.forEach(a => { a.pause(); a.currentTime = Math.min(e, a.effect.getComputedTiming().endTime); });
  const r = el => { if (!el) return null; const q = el.getBoundingClientRect(); return [(q.left - R.left) * k, (q.top - R.top) * k, q.width * k, q.height * k].map(x => Math.round(x * 10) / 10); };
  const vis = s => [...B.querySelectorAll(s)].filter(x => !x.closest('[data-still]') && x.getBoundingClientRect().height)[0];
  const o = {}; for (const [n, s] of Object.entries(want)) { const el = s === 'copy' ? [...B.querySelectorAll('div')].find(x => x.style.zIndex > 2e9)?.firstElementChild : vis(s); o[n] = r(el); if (el && n.endsWith('*')) o[n].push('op ' + (+getComputedStyle(el).opacity).toFixed(2), getComputedStyle(el).clipPath.slice(0, 40)); } return { end, n: all.length, ...o }; }, [e, base, want])); return out; };
const F = '[data-harness="frame"] > [data-harness="frame"]', SW = { front: '[data-piece=frontLayer]', 'body*': '[data-piece=frontLayer] [data-piece=body]' }, OP = { copy: 'copy', sheet: '[data-piece=appBarPage] [data-piece=sheet]', 'fill*': '[data-piece=appBarPage] [data-piece=fill]', front: '[data-piece=frontLayer]' };
const real = async () => { const p = await b.newPage({ viewport: { width: 1440, height: 1500 } }); await p.addInitScript(() => localStorage.setItem('backdrop-nav-slow-motion', '3')); await p.goto('file://' + D + '/repo/.out/site/index.html'); await p.waitForTimeout(6000); await p.locator(`${F} [aria-label^="Library"]`).first().click(); await p.waitForTimeout(6000); await p.evaluate(F => { for (let e = document.querySelector(F); e; e = e.parentElement) e.scrollTop = 0; }, F); return p; };
const tree = async () => { const p = await open(); await p.evaluate(() => H.send({ type: 'switchDeck', deck: 'library' })); await p.waitForTimeout(6000); await p.evaluate(F => { for (let e = document.querySelector(F); e; e = e.parentElement) e.scrollTop = 0; }, F); return p; };
const show = (t, a, c) => { console.log('\n== ' + t); a.forEach((x, i) => { console.log(AT[i], 'today', JSON.stringify(x)); console.log(AT[i], 'trees', JSON.stringify(c[i])); }); };
const R = await real(), Tr = await tree(); const T2 = async (p, f) => { await p.evaluate(() => { window.__an = window.__end = null; }); await f(); await p.waitForTimeout(200); };
const pick = base => async () => {};
// 1. the front layer goes down
await T2(R, () => R.locator(`${F} [aria-label="Filters"], ${F} [aria-label^="Show filters"], ${F} [aria-label^="Filter"]`).first().click()); await T2(Tr, () => Tr.evaluate(() => H.send({ type: 'toggleExpanded' })));
show('front layer collapses', await seek(R, F, SW), await seek(Tr, '#phone', SW)); await R.screenshot({ path: D + '/r1.png' }); await Tr.screenshot({ path: D + '/t1.png' });
await R.close(); await Tr.close();
// 2. an album opens: its cover flies; then it closes, its bar half collapsed by the wheel
const R2 = await real(), Tr2 = await tree(), title = process.argv[2] || 'Coastlines', pair = [[R2, F], [Tr2, '#phone']];
const at = ([base, t]) => { const B = document.querySelector(base), e = [...B.querySelectorAll('[data-piece=frontLayer] [data-item-id]')].filter(x => x.textContent.includes(t))[0], i = e.querySelector('[data-piece=image]').getBoundingClientRect(); return [i.x + i.width / 2, i.y + i.height / 2]; };
for (const [p, base] of pair) { const [x, y] = await p.evaluate(at, [base, title]); await T2(p, () => p.mouse.click(x, y)); await p.waitForTimeout(600); }
OP['target*'] = '[data-piece=appBarPage] [data-piece=detailHeader] [data-piece=image]';
show('album opens', await seek(R2, F, OP), await seek(Tr2, '#phone', OP)); await R2.screenshot({ path: D + '/r2.png' }); await Tr2.screenshot({ path: D + '/t2.png' });
for (const [p] of pair) { await p.evaluate(() => window.__an.forEach(a => a.finish())); await p.waitForTimeout(1500); }
const SC = { sheet: OP.sheet, 'info*': '[data-piece=appBarPage] [data-piece=info]', fill: '[data-piece=appBarPage] [data-piece=fill]' };
const rest = async (p, base) => p.evaluate(([base, SC]) => { const B = document.querySelector(base), R = B.getBoundingClientRect(), k = B.offsetWidth / R.width, o = {}; for (const [n, s] of Object.entries(SC)) { const e = B.querySelector(s), q = e.getBoundingClientRect(); o[n] = [q.top - R.top, q.height].map(x => +(x * k).toFixed(1)); if (n.endsWith('*')) o[n].push('op ' + (+getComputedStyle(e).opacity).toFixed(2), 'scale ' + (+(getComputedStyle(e).transform.split(/[(,]/)[1] || 1)).toFixed(3)); } return o; }, [base, SC]);
console.log('\n== the wheel collapses the bar');
for (const dy of [0, 100, 100, 200, -150]) for (const [p, base] of pair) { const B = await p.locator(base).first().boundingBox(); await p.mouse.move(B.x + B.width / 2, B.y + B.height * .75); if (dy) await p.mouse.wheel(0, dy); await p.waitForTimeout(1200); console.log(dy, p === R2 ? 'today' : 'trees', JSON.stringify(await rest(p, base))); }
for (const [p, base] of pair) { await T2(p, () => p === R2 ? p.evaluate(F => [...document.querySelectorAll(F + ' [data-piece=appBarPage] button')].find(e => /close|back/i.test(e.getAttribute('aria-label') || '')).click(), F) : p.evaluate(() => H.send({ type: 'back' }))); await p.waitForTimeout(600); }
show('album closes', await seek(R2, F, OP), await seek(Tr2, '#phone', OP)); await close();
