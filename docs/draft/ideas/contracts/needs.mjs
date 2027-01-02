// needs: who uses each one itself, who only passes it on; and can core find each from the nearest thing around that offers it?
import { run } from '/home/user/curly-spoon/docs/draft/scenes.mjs';
import { SCHEMAS, resolvedSchemas, contractIs } from '/home/user/curly-spoon/api/contracts.js';
const S = resolvedSchemas(), q = k => k.replace('?', '');
// used while core works out something of the thing itself (read by hand in core/contracts.js)
const INSIDE = { 'item.itemAction': 'the tap', 'item.itemMore': 'its menu button', 'switch.params': 'value, next, options', 'find.params': 'value', 'paramControl.param': 'value, options', 'paramControlRow.params': 'label, pending, which controls', 'paramControlMore.params': 'title, rows', 'paramControlMore.openMore': 'which one', 'frontLayer.expanded': 'position', 'content.params': 'which presentation', 'pageSheet.params': 'which presentation', 'destination.activeDeck': 'selected' };
let only = 0, both = 0, self = 0; const rows = [];
for (const [c, s] of Object.entries(SCHEMAS)) for (const n of Object.keys(s.needs || {}).map(q)) { const has = p => [].concat(p).some(x => x === 'needs.' + n || x.startsWith('needs.' + n + '.'));
  const C = s.contract, own = [...Object.entries(C.props || {}).filter(([, p]) => has(p)).map(([k]) => k), ...Object.entries(C.slots || {}).filter(([, x]) => has(x.from) || has(x.while || '')).map(([k]) => k + '[]')], on = Object.entries(C.slots || {}).filter(([, x]) => Object.values(x.gives).some(has)).map(([k]) => k);
  if (INSIDE[c + '.' + n]) own.push('(' + INSIDE[c + '.' + n] + ')'); own.length && on.length ? both++ : own.length ? self++ : only++; rows.push([c + '.' + n, own.join(', ') || '—', on.join(', ') || '—']); }
for (const r of rows) console.log(r[0].padEnd(28), r[1].padEnd(36), 'passes to', r[2]); console.log({ needs: rows.length, usesItself: self, usesAndPasses: both, onlyPasses: only });
console.log('gives lines', Object.values(SCHEMAS).flatMap(s => Object.values(s.contract.slots || {})).reduce((a, x) => a + Object.keys(x.gives).length, 0));
// (c): what each thing offers to whatever is in it, by name; core takes the nearest
const OFFERS = { app: { activeDeck: 'state.activeDeck', decks: 'config.decks' }, page: { params: 'computed.params', title: 'config.title' }, backdropPage: { expanded: 'state.back.expanded' }, appBarPage: { progress: 'computed.headerProgress', findOpen: 'computed.findOpen' },
  sheetLayer: { params: 'computed.params' }, backLayer: { progress: 'computed.headerProgress', openMore: 'state.openMore' }, frontLayer: { findOpen: 'computed.findOpen' }, content: { itemAction: 'computed.itemAction', itemMore: 'config.more', itemActions: 'config.rowActions', itemMove: 'computed.itemMove' } };
const at = (n, p) => p.split('.').reduce((o, k) => o == null ? o : o[k], n.entity);
import { readFileSync } from 'node:fs'; const EN = JSON.parse(readFileSync('/home/user/curly-spoon/app/texts/en.json', 'utf8')), word = (v, k) => v == null && k === 'progress' ? 0 : v && v.text && !v.args ? EN[v.text] : v;
const near = (up, k) => { for (let i = up.length - 1; i >= 0; i--) for (const [t, o] of Object.entries(OFFERS)) if (k in o && contractIs(up[i].contract, t)) return { v: at(up[i], o[k]), by: up[i].contract }; return null; };
const { out } = await run(); let ok = 0, tot = 0; const bad = {}, by = {}, J = x => { try { return JSON.stringify(x) ?? 'null'; } catch { return String(x); } };
for (const ns of Object.values(out)) { const kids = (n, up, seen) => { if (!n || seen.has(n)) return; seen.add(n);
    for (const k of Object.keys((SCHEMAS[n.contract].needs) || {}).map(q)) { if (n.contract === 'paramControl' || n.contract === 'contentState') continue; tot++; const r = near(up, k), want = n.needs[k]; if (r) (by[n.contract + '.' + k] ||= new Set()).add(r.by);
      if (J(word(r ? r.v : null, k) ?? null) === J(want ?? null)) ok++; else { const w = n.contract + '.' + k + ' in ' + up.slice(-2).map(x => x.contract).reverse().join('<'); (bad[w] ||= [0, r && J(r.v).slice(0, 60), (J(want ?? null)).slice(0, 60)])[0]++; } }
    const S2 = n.given.slots; Object.values(S2).flat().forEach(m => m && m.contract && kids(m, [...up, n], seen)); };
  kids(ns[0], [], new Set()); }
console.log('found from the nearest around:', ok, 'of', tot, '(paramControl.param aside, looked up by its own bind; contentState aside, its four are the notice itself)'); console.log(bad); console.log(Object.fromEntries(Object.entries(by).map(([k, v]) => [k, [...v].join(' | ')])));
