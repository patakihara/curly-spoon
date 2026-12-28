// films a cover thrown into the mini player: node throw.mjs <index.html> <picture prefix> <next|last|now> [slow step 0-4, 3] [phone|desk] [the row's text] [the page's labels, a|b]
import pw from 'playwright';
const [html, out, pos, slow = '3', size = 'phone', row = '', path = 'Library|Golden Scars'] = process.argv.slice(2);
const LABEL = { next: 'Play next', last: 'Add to queue' }, F = '[data-harness="frame"] > [data-harness="frame"]';
const b = await pw.chromium.launch(); try {
  const p = await b.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 }); p.on('pageerror', e => console.log('ERR', e.message)); p.on('console', m => m.type() === 'error' && console.log('E', m.text().slice(0, 200)));
  await p.goto('file://' + html); await p.waitForTimeout(3500);
  const panel = t => p.evaluate(t => [...document.querySelectorAll('[data-harness="panel"] button')].find(b => b.innerText.trim().startsWith(t)).click(), t);
  await panel(size === 'phone' ? 'Phone 360' : 'Desktop 1100'); await p.waitForTimeout(700);
  const spot = (n, nth = 0) => p.evaluate(([F, n, nth]) => { const hit = []; for (const e of document.querySelector(F).querySelectorAll('[aria-label],button,[role=button],[role^=menuitem]')) { const r = e.getBoundingClientRect(), x = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2), l = e.getAttribute('aria-label') || e.innerText.trim(); if (l.startsWith(n) && x && e.contains(x)) hit.push([r.x + r.width / 2, r.y + r.height / 2]); } return hit[nth]; }, [F, n, nth]);
  const tap = async (n, nth) => { let r; for (let k = 0; k < 6 && !(r = await spot(n, nth)); k++) await p.waitForTimeout(500); if (!r) return console.log('MISS', n); await p.mouse.click(...r); };
  for (const n of [...path.split('|'), ...(pos === 'now' ? [] : ['Play'])]) { await tap(n); await p.waitForTimeout(1100); }
  if (pos !== 'now') { await tap('More', row ? 0 : 3); await p.waitForTimeout(700); }
  await p.evaluate(s => { const i = document.querySelector('[data-harness="panel"] input[type=range]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, s); i.dispatchEvent(new Event('input', { bubbles: true })); }, slow);
  await p.waitForTimeout(300);
  if (process.env.LONG) await p.addStyleTag({ content: '[data-piece=nowPlaying] [data-piece=title]{letter-spacing:14px}' });   // LONG=1: a title that reaches the controls
  await p.screenshot({ path: out + '-before.png', clip: await p.locator(F).boundingBox() });
  await (pos === 'now' ? tap(row) : tap(LABEL[pos])); const t0 = Date.now(), clip = await p.locator(F).boundingBox();
  for (let i = 0; i < 60 && Date.now() - t0 < 2200 * 2 ** +slow; i++) {
    const t = Date.now() - t0; await p.screenshot({ path: `${out}-${String(i).padStart(2, '0')}.png`, clip }); console.log(i, Math.round(t / 2 ** +slow));
    await p.waitForTimeout(Math.max(0, 2200 * 2 ** +slow / 40 - (Date.now() - t0 - t)));
  }
} finally { await b.close(); }
