// where the pieces of the mini player are, each frame at real speed, after Add to queue: node throwtrack.mjs <index.html> [next|last]
import pw from 'playwright';
const [html, pos = 'last'] = process.argv.slice(2), F = '[data-harness="frame"] > [data-harness="frame"]';
const b = await pw.chromium.launch(); try {
  const p = await b.newPage({ viewport: { width: 1440, height: 900 } }); await p.goto('file://' + html); await p.waitForTimeout(3000);
  const tap = async (n, k = 0) => { await p.locator(`${F} [aria-label^="${n}"]`).nth(k).click(); await p.waitForTimeout(1100); };
  await tap('Library'); await p.evaluate(() => [...document.querySelectorAll('[aria-label^="Blue Hours"]')].find(e => e.getBoundingClientRect().height).click()); await p.waitForTimeout(1300);
  await p.evaluate(F => [...document.querySelector(F).querySelectorAll('button')].find(e => e.innerText.trim().endsWith('Play') && e.getBoundingClientRect().width).click(), F); await p.waitForTimeout(1500);
  const more = await p.evaluate(F => { const e = [...document.querySelector(F).querySelectorAll('[aria-label^="More"]')].map(e => e.getBoundingClientRect()).filter(r => r.width && r.y > 500)[0]; return e && [e.x + e.width / 2, e.y + e.height / 2]; }, F);
  await p.mouse.click(...more); await p.waitForTimeout(800);
  const at = await p.evaluate(([F, l]) => { const r = [...document.querySelector(F).querySelectorAll('[role^=menuitem],button')].find(e => (e.getAttribute('aria-label') || e.innerText).trim().startsWith(l)).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, [F, pos === 'last' ? 'Add to queue' : 'Play next']);
  await p.evaluate(() => { const L = window.__log = []; const q = s => document.querySelector('[data-piece=nowPlaying] ' + s), x = e => e ? +e.getBoundingClientRect().x.toFixed(1) : null; let t0;
    const tick = t => { t0 ??= t; const c = q('[data-piece=controls]'), np = q('') || document.querySelector('[data-piece=nowPlaying]'), win = [...np.children].find(e => e.style.overflow === 'hidden' && e.style.willChange === 'transform' && !e.dataset.piece); const kids = [...c.querySelectorAll('button')].map(x);
      L.push([Math.round(t - t0), ...kids, x(q('[data-piece=cover]')), win ? x(win) : null, win ? x(win.firstElementChild) : null]); if (t - t0 < 2300) requestAnimationFrame(tick); }; addEventListener('click', () => requestAnimationFrame(tick), { once: true, capture: true }); });
  await p.mouse.click(...at); await p.waitForTimeout(2800);
  const L = await p.evaluate(() => window.__log), gaps = L.slice(1).map((r, i) => r[0] - L[i][0]); console.log(L.length + ' frames, longest gaps', gaps.sort((a, b) => b - a).slice(0, 6).join(' ')); let was = ''; for (const r of L) { const s = r.slice(1).join(' '); if (s !== was) console.log(r.join(' ')); was = s; }
} finally { await b.close(); }
