// how item's contracts could follow from a rule: what each item hire drops of what was there. node item.mjs
import { data } from './repo/docs/draft/ideas/contracts/count.mjs'; import { SCHEMAS } from './repo/api/contracts.js';
const found = Object.keys(SCHEMAS.item.needs), own = { shelf: 0 }; let fail = [0, 0, 0], parts = [0, 0, 0];
for (const [h, x] of Object.entries(data.item.hires)) { const lost = Object.entries(x.lost).filter(([k]) => k !== 'placeholder'), strip = k => k.replace(/\[\]|\(\)/, ''), o = lost.filter(([k]) => !found.includes(strip(k)));
  const p = o.filter(([k]) => !['layout', 'opens', 'featured'].includes(strip(k))); [lost, o, p].forEach((l, i) => { if (l.length) fail[i]++; parts[i] += l.length; });
  console.log(h.padEnd(15), x.seen, '| found around:', lost.filter(z => !o.includes(z)).map(z => z.join(' ')).join(', ') || '-', '| its own:', o.map(z => z.join(' ')).join(', ') || '-'); }
console.log('hires that drop something: all', fail[0], parts[0], '· its own only', fail[1], parts[1], '· its own, less what composition and core read (layout, opens, featured)', fail[2], parts[2]);
