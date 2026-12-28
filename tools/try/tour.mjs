// node tour.mjs <label> <index.html> [only config] : runs the tour in every config, saves shots and a JSON record
import pw from 'playwright';
import fs from 'node:fs';
const [label, html, only] = process.argv.slice(2);
const S = new URL('.', import.meta.url).pathname, OUT = S + '../../.out/runs/' + label; fs.mkdirSync(OUT, { recursive: true });
const texts = l => JSON.parse(fs.readFileSync(new URL('../../app/texts/', import.meta.url).pathname + l + '.json', 'utf8'));
const EN = texts('en'), HE = texts('he');
const CONFIGS = { 'phone-en': { vp: [412, 915], device: 'Phone 360', locale: 'en' }, 'phone-he': { vp: [412, 915], device: 'Phone 360', locale: 'he' }, 'wide-en': { vp: [1440, 900], device: 'Desktop 1100', locale: 'en' }, 'wide-he': { vp: [1440, 900], device: 'Desktop 1100', locale: 'he' } };

const INIT = () => {
  const path = el => { const out = []; for (let e = el; e && e.parentElement; e = e.parentElement) out.unshift(e.tagName.toLowerCase() + ':' + [...e.parentElement.children].indexOf(e)); return out.slice(-9).join('>'); };
  window.__path = path; window.__anims = [];
  const real = Element.prototype.animate;
  Element.prototype.animate = function (kf, o) { window.__anims.push({ t: path(this), kf: JSON.stringify(kf), o: JSON.stringify(o) }); return real.call(this, kf, o); };
  // a fixed random seed
  let s = 1; Math.random = () => (s = (s * 48271) % 2147483647) / 2147483647;
};

const browser = await pw.chromium.launch();
for (const [name, C] of Object.entries(CONFIGS)) {
  if (only && !name.startsWith(only)) continue;
  const page = await browser.newPage({ viewport: { width: C.vp[0], height: C.vp[1] }, colorScheme: 'light' });
  const errors = []; page.on('pageerror', e => errors.push(e.message.split('\n')[0])); page.on('console', m => m.type() === 'error' && errors.push(m.text().split('\n')[0]));
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.addInitScript(INIT);
  await page.clock.install({ time: new Date('2026-01-01T12:00:00') });
  await page.clock.pauseAt(new Date('2026-01-01T12:00:01'));
  const record = { steps: [], errors, missing: [] };
  const pump = async (ms, n = 6) => { for (let i = 0; i < n; i++) { await page.clock.runFor(ms); await page.waitForTimeout(15); } };
  const panel = async text => { await page.evaluate(t => [...document.querySelectorAll('[data-harness="panel"] button')].find(b => (t === 'Back' ? /Browser back|Back ·/.test(b.innerText) : b.innerText.trim().startsWith(t))).click(), text); await pump(200); };
  const boot = async () => {
    await page.goto('file://' + html);
    await pump(300, 12);
    await panel(C.device); if (C.locale !== 'en') await panel(C.locale);
    await pump(300);
  };
  await boot();
  const tr = s => { if (C.locale === 'en') return [s]; const ids = Object.keys(EN).filter(k => EN[k] === s); return [...ids.map(k => HE[k]).filter(Boolean), s]; };
  // the element labelled (or reading) so inside the mockup: one that is hit at its own centre
  const find = async (want, nth) => page.evaluateHandle(({ names, nth }) => {
    const root = document.querySelector('[data-harness="frame"] > [data-harness="frame"]');
    const all = [...root.querySelectorAll('[aria-label], button, [role="button"], input, [data-item-id]')];
    const is = e => names.some(n => n.startsWith('item:') ? e.getAttribute('data-item-id') === n.slice(5) && e.getAttribute('role') === 'button' : n.startsWith('css:') ? e.matches(n.slice(4)) : (e.getAttribute('aria-label') || e.innerText.trim()) === n);
    const hit = e => { const r = e.getBoundingClientRect(); if (!r.width || !r.height) return false; const x = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !!x && (e === x || e.contains(x)); };
    let m = all.filter(is); if (!m.length) return null;
    const on = m.filter(hit); if (on.length) return on[Math.min(nth, on.length - 1)];
    for (const e of m) {   // bring it into view in its own scrolling ancestors only (never an overflow: hidden box)
      for (let p = e.parentElement; p && p !== root; p = p.parentElement) {
        const cs = getComputedStyle(p), y = /auto|scroll/.test(cs.overflowY) && p.scrollHeight > p.clientHeight, x = /auto|scroll/.test(cs.overflowX) && p.scrollWidth > p.clientWidth;
        const r = e.getBoundingClientRect(), b = p.getBoundingClientRect();
        if (y) p.scrollTop += r.y + r.height / 2 - (b.y + b.height / 2);
        if (x) p.scrollLeft += r.x + r.width / 2 - (b.x + b.width / 2);
      }
      if (hit(e)) return e;
    }
    return null;
  }, { names: want, nth });
  const shot = async () => {
    await pump(400, 8);
    await page.evaluate(() => document.getAnimations().forEach(a => { if (a.effect.getComputedTiming().endTime === Infinity) { a.pause(); a.currentTime = 0; } else a.finish(); }));
    await pump(50, 4);
    await page.evaluate(() => document.getAnimations().forEach(a => { if (a.effect.getComputedTiming().endTime === Infinity) { a.pause(); a.currentTime = 0; } else a.finish(); }));
    return page.locator('[data-harness="frame"] > [data-harness="frame"]').screenshot({ animations: 'allow' });
  };
  let n = 0;
  const step = async (title, act) => {
    await page.evaluate(() => { window.__anims = []; });
    if (await act() === false) { record.missing.push(n + ' ' + title); return; }
    await pump(16, 3);
    const anims = await page.evaluate(() => [...window.__anims.map(a => 'js ' + a.t + ' ' + a.kf + ' ' + a.o),
      ...document.getAnimations().filter(a => a.constructor.name !== 'Animation').map(a => a.constructor.name + ' ' + (a.transitionProperty || a.animationName) + ' ' + window.__path(a.effect.target) + ' ' + JSON.stringify(a.effect.getKeyframes()) + ' ' + a.effect.getTiming().duration + ' ' + a.effect.getTiming().delay + ' ' + a.effect.getTiming().easing)].sort());
    const png = await shot(); const file = String(n).padStart(3, '0') + '-' + name + '.png'; fs.writeFileSync(OUT + '/' + file, png);
    const side = await page.evaluate(() => document.querySelector('[data-harness="panel"]').innerText);
    record.steps.push({ n, title, anims, file, side }); n++;
  };
  const at = (x, y) => step('at ' + x + ',' + y, async () => { const r = await page.locator('[data-harness="frame"] > [data-harness="frame"]').boundingBox(); await page.mouse.click(r.x + r.width * x, r.y + r.height * y); });
  const click = (s, nth = 0) => step('click ' + s, async () => {
    const want = s.startsWith('css:[aria-label="') ? tr(s.split('"')[1]).map(x => s.replace(s.split('"')[1], x)) : s.startsWith('item:') || s.startsWith('css:') ? [s] : tr(s);
    const h = (await find(want, nth)).asElement(); if (!h) return false;
    await pump(50, 3);   // let a scroll made to reach it be heard before the press
    const r = await h.boundingBox(); await page.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
  });
  const back = () => step('back', () => panel('Back'));
  const type = text => step('type ' + text, async () => { await page.keyboard.type(text); });
  const scroll = (dy) => step('scroll ' + dy, async () => { const r = await page.locator('[data-harness="frame"] > [data-harness="frame"]').boundingBox(); await page.mouse.move(r.x + r.width / 2, r.y + r.height * .6); await page.mouse.wheel(0, dy); await page.waitForTimeout(200); });
  const sim = t => step('sim ' + t, () => panel(t));
  const reset = () => step('reset', async () => { await page.evaluate(() => [...document.querySelectorAll('[data-harness="panel"] > button')].pop().click()); await pump(300, 20); if (C.locale !== 'en') { await panel(C.locale); await pump(300); } });
  const fresh = () => step('fresh load', boot);
  const T = await import(S + 'steps.mjs');
  const dump = async tag => { if (!process.env.DUMP) return; console.log('--', tag, await page.evaluate(() => [...document.querySelectorAll('[data-harness="frame"] > [data-harness="frame"] :is([aria-label], button, [role="button"], input)')].filter(e => { const r = e.getBoundingClientRect(); if (!r.width) return false; const x = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !!x && e.contains(x); }).map(e => (e.getAttribute('aria-label') || e.innerText.trim().replace(/\n/g, ' ')) + (e.dataset.itemId ? ' #' + e.dataset.itemId : '')).join(' | '))); };
  await T.default({ wide: name.startsWith('wide'), reset, at, click, back, type, scroll, sim, step, page, dump, fresh });
  record.visible = await page.evaluate(() => [...document.querySelectorAll('[data-harness="frame"] > [data-harness="frame"] :is([aria-label], button, [role="button"], input)')].filter(e => { const r = e.getBoundingClientRect(); if (!r.width) return false; const x = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !!x && e.contains(x); }).map(e => (e.getAttribute('aria-label') || e.innerText.trim()) + (e.dataset.itemId ? ' #' + e.dataset.itemId : '')));
  fs.writeFileSync(OUT + '/' + name + '.json', JSON.stringify(record));
  console.log(label, name, 'steps', record.steps.length, 'missing', JSON.stringify(record.missing), 'errors', errors.length, errors.slice(0, 3));
  await page.close();
}
await browser.close();
