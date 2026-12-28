// the search bar as the deck changes, slowed 8 times, read from the pixels: its left and right end, and the colour inside it. A blink is a colour that leaves and comes back. node bars.mjs <index.html>
import pw from 'playwright'; import { execFileSync } from 'child_process'; import { fileURLToPath } from 'url'; import { mkdtempSync } from 'fs'; import { tmpdir } from 'os';
const F = '[data-harness="frame"] > [data-harness="frame"]', b = await pw.chromium.launch(); try {
  const p = await b.newPage({ viewport: { width: 1440, height: 900 } }); p.on('pageerror', e => console.log('ERR', e.message)); await p.goto('file://' + process.argv[2]); await p.waitForTimeout(2500);
  await p.evaluate(() => { const i = document.querySelector('[data-harness="panel"] input[type=range]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, 3); i.dispatchEvent(new Event('input', { bubbles: true })); }); await p.waitForTimeout(300);
  const f = await p.locator(F).boundingBox(), nav = { Browse: 60, Library: 180, Search: 300 };
  const run = async (name, x, y) => { const out = mkdtempSync(tmpdir() + '/bars-'), t0 = Date.now(); await p.mouse.click(f.x + x, f.y + y); let k = 0; while (Date.now() - t0 < 3300) { await p.screenshot({ path: `${out}/${String(Date.now() - t0).padStart(5, '0')}.png`, clip: { x: f.x, y: f.y + 12, width: f.width, height: 40 } }); await p.waitForTimeout(40); k++; }
    console.log(name + '\n' + execFileSync(fileURLToPath(new URL('../.venv/bin/python', import.meta.url)), ['-c', `
import glob,os,sys
from PIL import Image
was=None
for q in sorted(glob.glob(sys.argv[1]+'/*.png')):
    im=Image.open(q).convert('L');w,h=im.size;row=[im.getpixel((x,5)) for x in range(w)];mid=row[w//2+20]
    a=w//2;c=w//2
    while a>0 and row[a-1]>18: a-=1
    while c<w-1 and row[c+1]>18: c+=1
    now=(a,c,mid)
    if now!=was: print('%4d ms  %3d to %3d  shade %d'%(int(os.path.basename(q)[:-4])//8,a,c,mid))
    was=now
`, out]).toString()); };
  await run('Browse to Search', nav.Search, 690); await run('Search to Library', nav.Library, 690); await run('Library to Search, by the bar', 200, 32); await run('Search to Browse', nav.Browse, 690);
} finally { await b.close(); }
