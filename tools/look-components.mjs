// node look-components.mjs <html> <out prefix> [component to open]: how long the Components page takes, its errors, and a picture of it
import pw from 'playwright';
const [html, out, id] = process.argv.slice(2);
const b = await pw.chromium.launch(); try {
  const p = await b.newPage({ viewport: { width: 1300, height: 1000 } }), errors = [];
  p.on('pageerror', e => errors.push(e.message)); p.on('console', m => m.type() === 'error' && errors.push(m.text().slice(0, 300)));
  await p.goto('file://' + html + '#components'); await p.reload(); const t = Date.now();
  const time = async (what, f) => { try { await p.waitForFunction(f, null, { timeout: 60000 }); console.log(what, Date.now() - t, 'ms'); } catch (e) { console.log(what, 'never'); } };
  await time('first pictures', () => document.querySelectorAll('.cp-ex').length > 0);
  await time('all scenes', () => document.querySelectorAll('.cp-card').length && window.__bnDrawn);
  await p.waitForTimeout(800);
  if (id) { await p.locator('#' + id).click(); await p.waitForTimeout(1500); await p.screenshot({ path: out + '-' + id + '.png' }); }
  else { const H = await p.evaluate(async () => { const b = document.querySelector('.bn-main') || document.scrollingElement; for (let y = 0; y < b.scrollHeight; y += 700) { b.scrollTop = y; await new Promise(r => setTimeout(r, 250)); } return b.scrollHeight; });
    for (let y = 0, k = 0; y < H; y += 960, k++) { await p.evaluate(y => { (document.querySelector('.bn-main') || document.scrollingElement).scrollTop = y; }, y); await p.waitForTimeout(150); await p.screenshot({ path: out + '-' + k + '.png' }); }
    console.log(await p.evaluate(() => [...document.querySelectorAll('.cp-card')].filter(c => /Not used in the app|Drawing/.test(c.innerText)).map(c => c.id).join(' '))); }
  console.log('errors', [...new Set(errors)].slice(0, 6));
} finally { await b.close(); }
