// Does the whole app do the same from app.json? Every scene is run from today's config and from app.json (through today.mjs), and everything core hands to what draws is compared.
import { pathToFileURL, fileURLToPath } from 'node:url'; import { readFile } from 'node:fs/promises'; import { mine, differ, TODAY } from './today.mjs';
const R = fileURLToPath(new URL('../../../', import.meta.url)), imp = p => import(pathToFileURL(R + p).href), C = await imp('platforms/web/context.js'), E = await imp('platforms/web/examples.js'), K = await imp('core/contracts.js');
const plain = x => JSON.parse(JSON.stringify(x, (k, v) => typeof v === 'function' || k === 'slots' || k === 'statePolicy' ? undefined : v) ?? 'null');
async function run(config) {
  const read = async p => p === 'app/app-config.json' ? JSON.stringify(config) : readFile(R + p, 'utf8'), mods = await C.loadModules(imp, read), out = {};
  for (const s of E.scenes) { const r = E.runScene(s.id, { mods, design: mods.design, dark: { matches: false, addEventListener() {} }, comp: mods.comp, own: () => null }), ns = []; K.walk(r.host.tree(), n => ns.push(n)); out[s.id] = ns.map(n => ({ key: n.key, contract: n.contract, hire: n.hire, shown: n.shown, props: plain(n.given.props), act: plain(n.entity?.config?.action), at: plain(n.at) })); }
  return out;
}
const [a, b] = [await run(TODAY), await run(mine())]; let n = 0, same = 0, play = 0; const PLAY = /overlay\/items\/0\/(label|action\/player)\//;   // one wanted change: Play in a menu goes on where a book was left, as Play on its page does
 const kinds = new Map();
for (const s in a) { const B = new Map(b[s].map(x => [x.key, x])); for (const x of a[s]) { n++; const all = B.has(x.key) ? differ(x, B.get(x.key)) : ['gone'], d = x.key.endsWith('more:more') ? all.filter(y => !PLAY.test(y)) : all; if (all.length && !d.length) play++; B.delete(x.key); if (!d.length) same++; else for (const y of d) { const k = x.contract + ' ' + x.key.split('.').slice(-2).join('.').slice(0, 60) + ' ' + y.slice(0, 230); kinds.set(k, [...(kinds.get(k) || []), s]); } } for (const k of B.keys()) kinds.set('new ' + k, [s]); }
console.log(Object.keys(a).length, 'scenes,', n, 'objects,', same, 'the same,', play, 'of them but for Play in a menu'); for (const [k, s] of kinds) console.log(s.length + '×', s[0], '|', k);
