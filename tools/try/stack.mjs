// which cover is in front in the mini player around a landing, and where its edges are: the kept old one is painted red, the new one blue, the flying one green, and pixels are read. node stack.mjs <index.html> [phone|desk] [device scale]
import pw from 'playwright'; import { execFileSync } from 'child_process'; import { fileURLToPath } from 'url'; import { mkdtempSync } from 'fs'; import { tmpdir } from 'os';
const F = '[data-harness="frame"] > [data-harness="frame"]', [html, size = 'phone', dpr = '1'] = process.argv.slice(2), out = mkdtempSync(tmpdir() + '/stack-'), b = await pw.chromium.launch(); try {
  const p = await b.newPage({ viewport: { width: size === 'phone' ? 1440 : 1700, height: 900 }, deviceScaleFactor: +dpr }); p.on('pageerror', e => console.log('ERR', e.message));
  await p.goto('file://' + html); await p.waitForTimeout(2500);
  const click = t => p.evaluate(t => [...document.querySelectorAll('[data-harness="panel"] button')].find(b => b.innerText.trim().startsWith(t)).click(), t); await click(size === 'phone' ? 'Phone 360' : 'Desktop 1100'); await p.waitForTimeout(600);
  const at = n => p.evaluate(([F, n]) => { for (const e of document.querySelector(F).querySelectorAll('[aria-label],button,[role=button]')) { const r = e.getBoundingClientRect(), x = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); if ((e.getAttribute('aria-label') || e.innerText).trim().startsWith(n) && x && e.contains(x)) return [r.x + r.width / 2, r.y + r.height / 2]; } }, [F, n]);
  const tap = async n => { const r = await at(n); r ? await p.mouse.click(...r) : console.log('MISS', n); await p.waitForTimeout(1300); };
  for (const n of ['Library', 'Blue Hours', 'Play']) await tap(n);
  await p.waitForTimeout(600);
  await p.addStyleTag({ content: '[data-still] [data-piece=art],[data-still][data-piece=nowPlaying]>[data-piece=art]{background:#f00!important}[data-piece=nowPlaying]:not([data-still])>[data-piece=art]{background:#00f!important}[style*="z-index: 2147483000"]{background:#0f0!important}' });
  await p.evaluate(() => { const i = document.querySelector('[data-harness="panel"] input[type=range]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, 4); i.dispatchEvent(new Event('input', { bubbles: true })); }); await p.waitForTimeout(300);
  const c = await p.evaluate(F => [...document.querySelector(F).querySelectorAll('[data-piece=nowPlaying]>[data-piece=art]')].map(e => e.getBoundingClientRect()).filter(r => r.width).map(r => ({ x: r.x - 6, y: r.y - 10, width: 40, height: 48 }))[0], F);
  await p.mouse.click(...(await at('Rain on Brass') || await at('Play'))); const t0 = Date.now(); let k = 0, st = '';
  while (Date.now() - t0 < 22000) { st = await p.evaluate(() => { const c = [...document.querySelectorAll('div')].find(e => e.style.zIndex > 2e9); return c ? (c.closest('[data-piece=nowPlaying]') ? 'row' : 'base') + c.getBoundingClientRect().y.toFixed(1) : 'none'; }); if (st.startsWith('base') && +st.slice(4) < c.y - 25) { await p.waitForTimeout(60); continue; } await p.screenshot({ path: `${out}/${String(k++).padStart(3, '0')} ${st}.png`, clip: c }); if (k > 14) break; }
  console.log(size, dpr, 'art at', c.y + 10); console.log(execFileSync(fileURLToPath(new URL('../.venv/bin/python', import.meta.url)), ['-c', `
import glob,os,sys
from PIL import Image
for f in sorted(glob.glob(sys.argv[1]+'/*.png')):
    im=Image.open(f).convert('RGB');w,h=im.size;n=lambda p:'R' if p[0]>200 and p[1]<60 else 'B' if p[2]>200 and p[1]<60 else 'G' if p[1]>200 and p[0]<60 else 'm' if max(p)-min(p)>120 else '.'
    print(os.path.basename(f)[:-4].ljust(14),'down',''.join(n(im.getpixel((w//2,y))) for y in range(h)),'across',''.join(n(im.getpixel((x,h//2))) for x in range(w)))
`, out]).toString());
} finally { await b.close(); }
