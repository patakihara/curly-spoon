import { open, close, D } from './probe.mjs'; const p = await open();
await p.evaluate(() => H.send({ type: 'switchDeck', deck: 'library' })); await p.waitForTimeout(3500); await p.screenshot({ path: D + '/a.png', clip: { x: 0, y: 0, width: 360, height: 720 } });
console.log(await p.evaluate(() => [...document.querySelectorAll('[data-none]')].map(e => e.dataset.none).join())); await close();
