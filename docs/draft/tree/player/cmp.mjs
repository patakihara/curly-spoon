// the same changes in today's app and in the tree-drawn one: every animation paused at the same moments, then the pieces' boxes, strength and colours compared
import { opened, today, close, F, D } from './probe.mjs'; import fs from 'fs';
const size = process.argv[2] || 'phone', only = process.argv[3], A = await today(size), B = await opened(size), pair = [[A, F, 'today'], [B, '#phone', 'trees']];
const AT = [0, .1, .2, .3, .4, .5, .6, .7, .8, .9, .999], wait = ms => A.waitForTimeout(ms), out = [];
const S = { bottomSheet: '[data-piece=bottomSheet]', sideSheet: '[data-piece=sideSheet]', peek: '[data-piece=peek]', page: '[data-piece=sheetLayer] [data-piece=page]', peekCard: '[data-piece=peekCard]', scrim: '[data-piece=sheetLayer] > [data-piece=scrim]',
  bigArt: '[data-piece=playerPage] [data-piece=detailHeader] [data-piece=image]', rowArt: '[data-piece=playerPage] [data-piece=row] [data-piece=art]', sheet: '[data-piece=playerPage] [data-piece=sheet]',
  np: 'NP', art: 'NP [data-piece=art]', title: 'NP [data-piece=title]', subtitle: 'NP [data-piece=subtitle]', cover: 'NP [data-piece=cover]', button1: 'NP [data-piece=controls] > *:nth-child(1)', button2: 'NP [data-piece=controls] > *:nth-child(2)',
  navBar: '[data-piece=navBar]', backdrop: '[data-piece=backdropPage]', front: '[data-piece=frontLayer]', frame: '[data-piece=appBarPage] [data-piece=frame]', copy: 'COPY', copyIn: 'COPYIN' };
const at = (p, base, e) => p.evaluate(([e, base, S]) => { const B = document.querySelector(base), R = B.getBoundingClientRect(), k = B.offsetWidth / R.width;
  const all = window.__an || (window.__an = document.getAnimations().filter(a => a.effect && a.effect.target && B.contains(a.effect.target) && isFinite(a.effect.getComputedTiming().endTime))), end = window.__end || (window.__end = Math.max(0, ...all.map(a => a.effect.getComputedTiming().endTime)));
  all.forEach(a => { a.pause(); a.currentTime = Math.min(e * end, a.effect.getComputedTiming().endTime - .01); });
  const NP = '[data-piece=nowPlaying]', root = [...B.querySelectorAll('[data-piece=peekCard] ' + NP + ', [data-piece=peek] ' + NP)].filter(x => !x.closest('[data-still]'))[0], copy = [...B.querySelectorAll('div')].filter(x => +x.style.zIndex > 2e9).pop();
  const o = { }; for (const [n, s] of Object.entries(S)) { let el = s === 'COPY' ? copy : s === 'COPYIN' ? copy && copy.firstElementChild : s === 'NP' ? root : s.startsWith('NP ') ? root && root.querySelector(s.slice(3)) : [...B.querySelectorAll(s)].filter(x => !x.closest('[data-still]'))[0];
    if (!el) { o[n] = null; continue; } const c = getComputedStyle(el), q = el.getBoundingClientRect(); let op = 1; for (let x = el; x && x !== B; x = x.parentElement) op *= +getComputedStyle(x).opacity;
    o[n] = { x: [(q.left - R.left) * k, (q.top - R.top) * k, q.width * k, q.height * k].map(v => +v.toFixed(1)), op: +op.toFixed(2), r: parseFloat(c.borderTopLeftRadius) || 0, bg: /gradient|url/.test(c.backgroundImage) ? 'picture' : c.backgroundColor, sh: c.boxShadow, v: c.visibility, clip: c.clipPath === 'none' || c.clipPath === 'inset(0px)' ? '' : c.clipPath }; }
  return { end: Math.round(end), n: all.length, o }; }, [e, base, S]);
const finish = async () => { for (const [p] of pair) await p.evaluate(() => { (window.__an || []).forEach(a => { try { a.finish(); } catch (e) {} }); window.__an = window.__end = null; }); await wait(1800); };
const rgb = s => (s.match(/[\d.]+/g) || []).map(Number), pics = [];
async function compare(name, acts) {
  if (only && !name.includes(only)) { await Promise.all(pair.map(([p], i) => acts[i](p))); await wait(13000); return; }
  for (const [p] of pair) await p.evaluate(() => { window.__an = window.__end = null; });
  for (let i = 0; i < 2; i++) { await acts[i](pair[i][0]); await wait(260); await at(...pair[i].slice(0, 2), 0); }
  const worst = {}; let end, n;
  for (const e of AT) { const [t, r] = [await at(A, F, e), await at(B, '#phone', e)]; end = [t.end, r.end]; n = [t.n, r.n];
    for (const k of Object.keys(S)) { const a = t.o[k], b = r.o[k], w = worst[k] || (worst[k] = { px: 0, op: 0, other: new Set() }); if (!a !== !b) { w.other.add(a ? 'missing' : 'extra'); continue; } if (!a) continue; w.seen = true; if (a.op < .02 && b.op < .02) continue;
      const d = Math.max(...a.x.map((v, i) => Math.abs(v - b.x[i]))); if (d > w.px) { w.px = +d.toFixed(1); w.at = e; w.a = a.x; w.b = b.x; } w.op = Math.max(w.op, +Math.abs(a.op - b.op).toFixed(2));
      if (!/^button/.test(k) && Math.abs(a.r - b.r) > .6) w.other.add(`radius ${a.r}/${b.r}@${e}`); if (a.bg !== b.bg && (a.bg === 'picture' || b.bg === 'picture' || rgb(a.bg).some((v, i) => Math.abs(v - (rgb(b.bg)[i] ?? 1)) > 2))) w.other.add(`fill ${a.bg}/${b.bg}@${e}`); if (k !== 'front' && a.sh !== b.sh) w.other.add(`shadow@${e}`); if (a.v !== b.v) w.other.add(`seen ${a.v}/${b.v}@${e}`); if (a.clip !== b.clip) w.other.add(`clip ${a.clip}/${b.clip}@${e}`); }
    if ([.2, .5, .8].includes(e) && process.env.PICS) for (const [p, base, w] of pair) await p.screenshot({ path: `${D}/shots/${size}-${name.replace(/\W+/g, '_')}-${e * 10}-${w}.png`, clip: await p.locator(base).boundingBox() }); }
  const bad = Object.entries(worst).filter(([, w]) => w.px > .5 || w.op > .02 || w.other.size);
  out.push(`\n== ${size} · ${name}: ${AT.length} moments of ${end.join(' / ')} ms, ${n.join(' / ')} moving parts; ${Object.values(worst).filter(w => w.seen).length} pieces compared, ${bad.length} differ`);
  bad.forEach(([k, w]) => out.push(`   ${k}: ${w.px ? `${w.px}px at ${w.at} today ${w.a} trees ${w.b}` : ''}${w.op ? ` opacity ${w.op}` : ''} ${[...w.other].slice(0, 3).join(' · ')}`));
  console.log(out.slice(-1 - bad.length).join('\n'));
  await finish();
}
const tap = (p, base, l, nth = 0) => p.evaluate(([base, l, nth]) => { const B = document.querySelector(base), R = B.getBoundingClientRect(); const hit = [...B.querySelectorAll('[aria-label],button,[role=button]')].filter(e => { const r = e.getBoundingClientRect(), x = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return (e.getAttribute('aria-label') || e.innerText.trim()) === l && x && (e.contains(x) || x.contains(e)); }); if (!hit[nth]) throw new Error('no ' + l); hit[nth].click(); }, [base, l, nth]);
const H = (p, f) => p.evaluate(f);
const both = l => [p => tap(p, F, l), p => tap(p, '#phone', l)];
// an album, and its buttons
await tap(A, F, 'Library'); await H(B, () => H.send({ type: 'switchDeck', deck: 'library' })); await wait(5500);
const album = async t => { for (const [p, base] of pair) await p.evaluate(([base, t]) => { const e = [...document.querySelector(base).querySelectorAll('[data-piece=frontLayer] [data-item-id]')].filter(x => x.textContent.includes(t))[0]; e.scrollIntoView({ block: 'center' }); for (let x = e; x; x = x.parentElement) if (!/auto|scroll/.test(getComputedStyle(x).overflowY) || x === document.documentElement || x.dataset.harness) x.scrollTop = 0; (e.matches('button,[role=button]') ? e : e.querySelector('button,[role=button],[tabindex]') || e).click(); }, [base, t]); await wait(6500); };
await album('Coastlines');
await compare('play now: the cover falls', both('Play'));
// another album, to be put in the queue after it
for (const [p, base] of pair) { await (p === A ? tap(p, F, 'Close') : p.evaluate(() => H.send({ type: 'back' }))); } await wait(6500);
await album('Tears of Ice');
await compare('play next', both('Next'));
await compare('add to queue', both('Last'));
const open = [p => tap(p, F, 'Open Now playing'), p => H(p, () => { const e = document.querySelector('[data-piece=peekCard] [data-piece=nowPlaying], [data-piece=peek] [data-piece=nowPlaying]'); e.click(); })];
const shut = size === 'desktop' ? [p => tap(p, F, 'Close player'), p => H(p, () => H.send({ type: 'closeLayer', layer: 'nowPlaying' }))] : [p => tap(p, F, 'Close player'), p => H(p, () => H.send({ type: 'closeLayer', layer: 'nowPlaying' }))];
await compare('player opens', open); await compare('player closes', shut);
await compare('player opens again', open);
await compare('its sheet goes up', [p => tap(p, F, 'Up next'), p => H(p, () => H.send({ type: 'setExpanded', expanded: true }))]);
await compare('closes with its sheet up', shut);
fs.writeFileSync(`${D}/cmp-${size}${(process.env.BENCH || '').replace(/\W/g, '-')}.txt`, out.join('\n')); await close();
