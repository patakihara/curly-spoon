// what would be mandatory: everything there, but for what a thing only finds around it. node must.mjs
import { data } from './repo/docs/draft/ideas/contracts/count.mjs'; import { SCHEMAS } from './repo/api/contracts.js';
const core = { item: ['layout', 'opens', 'featured'] }; const w = {}; let n = 0, h = 0, N = 0;
for (const [c, D] of Object.entries(data)) for (const [id, x] of Object.entries(D.hires)) { N++; const l = Object.keys(x.lost).filter(k => { const b = k.replace('[]', ''); return !(b in SCHEMAS[c].needs) && !(core[c] || []).includes(b) && !(c === 'item' && b === 'shape' && /carousel$|tileGrid|rowShelf|featureList/.test(id)); }); if (l.length) { h++; n += l.length; w[c + '.' + id] = l.join(' '); } }
console.log('of', N, 'hires', h, 'leave out', n, 'parts'); console.log(w);
