// Runs every scene twice: from today's app-config and from app.json (through run-form.mjs and ../like/today.mjs). Compared: every object core hands to what draws,
// and what each button does, with every menu opened. node run.mjs · ALL=1 lists each place
import { pathToFileURL, fileURLToPath } from 'node:url'; import { readFile } from 'node:fs/promises';
import { config, differ, TODAY } from '../like/today.mjs'; import { files, form } from './run-form.mjs'; import { MADE } from './texts.mjs';
const R = fileURLToPath(new URL('../../../', import.meta.url)), imp = p => import(pathToFileURL(R + p).href), C = await imp('platforms/web/context.js'), E = await imp('platforms/web/examples.js'), K = await imp('core/contracts.js');
const plain = x => JSON.parse(JSON.stringify(x, (k, v) => typeof v === 'function' || k === 'slots' || k === 'statePolicy' || k === 'sentBy' ? undefined : v) ?? 'null'), J = JSON.stringify;
const F = files(), BAD = [a => { a.places.library.statePolicy.tab.default = 'podcasts'; }, a => { a.types.playable.actions.playNext.does.do = 'addLast'; }, a => { delete a.types.song.links.album; }, a => { a.types.spoken.playing.pop(); a.types.spoken.playing.push('repeat'); }, a => { a.places.search.statePolicy.backOpen.reactions.pop(); }, a => { a.types.playable.actions.request.does.with.id = '$id'; }];
if (process.env.BAD) BAD[process.env.BAD - 1](F[0]);
const now = form(...F), mine = config(now.A, now.WH, now.BE);
// a list whose rows show nothing beside their menu has all of it in the menu
const more = mine.buttons.more.action.nav.overlay.items, E2 = (await import('../like/words.mjs')).actionsWas(Object.fromEntries(F[1].menu.besides.map(k => [k, now.A.entry.actions[k]])), { app: now.A, page: 'entry', data: 'none', state: { tab: 1, section: 1 }, D: {} });
(function walk(v) { if (v && typeof v === 'object') { if (v.dataSource && v.presentations && !v.rowActions) v.more = { ...mine.buttons.more, action: { nav: { type: 'openOverlay', overlay: { ...mine.buttons.more.action.nav.overlay, items: [...more, ...E2] } } } }; else Object.values(v).forEach(walk); } })(mine);
// a podcast's row offers to subscribe where it isn't in the library (looks.json: by $reason)
for (const x of mine.decks.find(d => d.id === 'search').page.front.content.rowActions) if (x.name === 'subscribe') x.when = { all: [x.when, { path: '$item.followable', equals: true }] };
async function run(cfg, words) {
  const read = async p => { if (p === 'app/app-config.json') return J(cfg); const t = await readFile(R + p, 'utf8'), m = words && /^app\/texts\/(\w+)\.json$/.exec(p); return m ? J({ ...JSON.parse(t), ...MADE[m[1]] }) : t; };
  const mods = await C.loadModules(imp, read), out = {};
  for (const s of E.scenes) {
    const r = E.runScene(s.id, { mods, design: mods.design, dark: { matches: false, addEventListener() {} }, comp: mods.comp, own: () => null }), h = r.host, ns = [], seen = new Map(); K.walk(h.tree(), n => ns.push(n));
    const button = (b, a) => b ? { name: b.entity.config.name, label: b.given.props.label, checked: b.given.props.checked, does: does(b, 1) } : null;
    const words2 = v => !v || typeof v !== 'object' ? v : Array.isArray(v) ? v.map(words2) : v.text && typeof v.text === 'string' ? h.model.query.text(h.model.getState(), h.model.config, v) : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'label' || k === 'text' || k === 'title' || k === 'body' ? said(x) : words2(x)]));
    const said = v => v && typeof v === 'object' ? String(h.model.query.value(h.model.getState(), h.model.config, v, h.model.query.currentPage(h.model.getState())) ?? '') : v;
    // what a press does; a menu: what is in it once open
    function does(n, deep) {
      const f = n.events && Object.values(n.events)[0]; if (!f) return null; let a; try { a = f(); } catch (e) { return 'fails: ' + e.message; } if (!a) return null; const act = a.action ?? a, ov = act.nav?.overlay || act.overlay;
      if (ov?.kind === 'menu' && !deep) { const k = J(plain(act)); if (!seen.has(k)) { const t0 = h.model.getState().overlays.length; r.act(act); const o = h.tree().overlays.at(-1); seen.set(k, { menu: o && h.model.getState().overlays.length > t0 ? (o.given.slots.items || []).filter(b => b.shown !== false).map(b => button(b)) : null }); h.model.dispatch({ type: 'closeOverlay', id: ov.id }); } return seen.get(k); }
      return words2(plain(act));
    }
    out[s.id] = ns.map(n => ({ key: n.key, contract: n.contract, hire: n.hire, shown: n.shown, props: plain(n.given.props), does: n.contract === 'button' ? does(n) : null, at: plain(n.at) }));
  }
  return out;
}
const [a, b] = [await run(TODAY), await run(mine, true)];
// what is different on purpose, each kind by what it is
const NEW = new Set(['playNow', 'queuePlay', 'playLast', 'link', 'cancelRequest', 'retryRequest', 'removeRequest', 'request', 'keep', 'subscribe']);
const wanted = {
  'a menu holds all that can be done': (x, y0) => { const y = y0 && { ...y0 }; delete y?.scene; const A = x.does?.menu, B = y?.does?.menu; if (!A || !B) return false; const begun = B.find(m => m.name === 'playNow' && /start/.test(JSON.stringify(m.does))), was = A.find(m => m.name === 'playNow'); if (begun && was) begun.label = was.label; const rest = B.filter(m => !A.some(z => z.name === m.name && z.label === m.label) && NEW.has(m.name)), kept = B.filter(m => !rest.includes(m)); return differ({ ...x, does: kept.map(m => ({ ...m, does: 0 })) }, { ...y, does: A.map(m => ({ ...m, does: 0 })) }).length === 0 && kept.every((m, i) => !differ(m.does, A[i].does).filter(d => !/\/(start|positionMs)/.test(d)).length); },
  "Play takes up a begun one everywhere": (x, y) => /playNow$/.test(x.key) && !!y && differ(x, { ...y, scene: undefined }).every(d => d.startsWith('/scene') || /does(\/0)?\/player\/(start|positionMs)/.test(d)),
  "a page's tabs are known before its data is there": (x, y) => y?.scene === 'loadingPage' && ['paramControl', 'find', 'button'].includes(x.contract) };
const wantedNew = { 'a menu where there was nothing to do': k => /\.more:more$/.test(k), 'an empty list always offers Search': k => /state\.action:goSearch$/.test(k), 'a menu in the queue offers Play': k => /items:queuePlay$/.test(k) };
let n = 0, same = 0; const on = {}, kinds = new Map(), note = (k, s) => kinds.set(k, [...(kinds.get(k) || []), s]);
for (const s in a) { const B = new Map(b[s].map(x => [x.key, x]));
  for (const x of a[s]) { n++; const y = B.get(x.key); B.delete(x.key); const d = y ? differ(x, y) : ['gone']; if (!d.length) { same++; continue; } const w = y && Object.keys(wanted).find(k => wanted[k](x, y && { ...y, scene: s })); if (w) { on[w] = (on[w] || 0) + 1; continue; } for (const z of d.slice(0, 6)) note(`${x.contract} ${x.key.split('.').slice(-2).join('.').slice(0, 60)} ${z.slice(0, 260)}`, s); }
  for (const k of B.keys()) { const w = Object.keys(wantedNew).find(w => wantedNew[w](k)); if (w) on[w] = (on[w] || 0) + 1; else note('new ' + k, s); } }
console.log(`${Object.keys(a).length} scenes, ${n} objects: ${same} the same`, on, kinds.size, 'other kinds of difference'); for (const [k, s] of [...kinds].slice(0, process.env.ALL ? 1e4 : 40)) console.log(s.length + '×', [...new Set(s)].slice(0, 3).join(','), '|', k);
