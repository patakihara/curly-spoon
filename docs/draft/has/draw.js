// Library drawn from app.json: core.js fills the contracts, app-components.json says what draws each, and the trees and pieces of ../tree/redraw put it on the page.
// This file is only the join: where things lie (core's layout, later), and a contract in the form the composer reads.
import { createCore } from './core.js'; import { backendOf } from './backend.js';
import { composer } from '../docs/draft/tree/redraw/compose.js'; import { setTrees, setting, component, show, listen, missing } from '../docs/draft/tree/redraw/pieces.js';
if (typeof window !== 'undefined') setTimeout(() => { window.has = { start, act }; });
const json = f => fetch(f).then(r => r.json());
let F = null, heard = null, core = null, host = null, panel = 0; export const last = {};
export async function load() {
  const R = './docs/draft/tree/redraw/', [A, C, own, trees, changes, en, design] = await Promise.all(['./_lib/app.json', './_lib/app-components.json', './_lib/texts.json', R + 'component-trees.json', R + 'design-changes.json', './app/texts/en.json', './design/texts/en.json'].map(json));
  F = { A, C, trees, changes, texts: { ...design, ...en, ...own } }; changes.filterRows = { props: {}, slots: ['rows'] }; setTrees(trees);
}
const FEW = l => l.length <= 15 ? l : [...l.slice(0, 9), ...Array.from({ length: 6 }, (_, k) => l[9 + Math.floor(k * (l.length - 9) / 6)])];   // as the bench's scenes cut today's
export function start(h) {
  host = h; const say = (id, args) => { if (!(id in F.texts)) throw Error('no text ' + id); return h.M.formatMessage(F.texts[id], Object.fromEntries(Object.entries(args).map(([k, v]) => [k, v === '' || v == null ? 'none' : v])), 'en'); };
  core = createCore(F.A, backendOf(h.dataSrc, say, FEW), say, { 'app/place.value': 'library' }); panel = 0;
}
export const act = f => f(core.app());
const nowPlaying = () => ({ is: 'player', name: 'player', title: F.texts['layer.nowPlaying'], subtitle: F.texts['player.nothing'], image: null, open() {},
  actions: ['play', 'next'].map(n => ({ is: 'action', name: n, label: F.texts[F.A.player.actions[n].label] })) });

// a contract as the composer reads it: its plain values are props, the contracts in it are children
const isC = x => x && typeof x === 'object' && x.is;
function thing(c, key, more = {}) {
  const props = {}, children = {}, asks = {}, all = { ...c, ...more }; key += '/' + (c.name || c.is);
  for (const [k, v] of Object.entries(all)) {
    if (typeof v === 'function') asks[k] = v; else if (isC(v)) children[k] = [thing(v, key + '.' + k)]; else if (Array.isArray(v) && v.length && v.every(isC)) children[k] = v.map((x, i) => thing(x, key + '.' + k + i)); else props[k] = v;
  }
  return { kind: c.is, key, node: { page: { back: { expanded: !!all.open } } }, shown: true, names: [c.name].filter(Boolean), props, children,
    send: (ask, v) => asks[ask] ? () => asks[ask](v) : all[ask] && all[ask].do ? () => all[ask].do() : null };
}
export function draw(stage, tree, h, dir, scheme) {
  if (host !== h) start(h);
  const A = core.app(), P = A.page, look = c => h.P.resolveVisuals(h.specs, c, 'enabled', {}), g = h.P.geometry(h.model.getState(), h.model.config, h.model.query, h.look());
  // where the layers lie: the tabs under the header, the panel under that, the front layer over what isn't revealed
  const H = look('backHeader').height, tabs = look('backLayer').basicHeight, bar = look('frontLayer').headerHeight, room = g.contentHeight - bar, top = P.open ? room : H + tabs;
  const region = (t, height, on) => ({ top: t, height, opacity: on ? 1 : 0 });
  const regions = { header: region(0, H, 1), controls: region(H, tabs, !P.open), panel: region(H, Math.min(panel, room - H) || room - H, P.open) };
  // what an app component may also name: the objects around the one it is for
  const places = A.choices.place.options, over = A.over, with2 = { open: P.open, toggleOpen: P.toggleOpen };
  const back = { ...P.back, ...with2, regions, places, over, tabName: { is: 'words', name: 'tabName', text: P.back.shows.find(x => x.name === 'tab').options.find(x => x.selected).label } };
  const filters = P.back.shows.find(x => x.is === 'filters'), list = P.front.shows[0];
  list.items.forEach(x => { x.openMenu = () => {}; }); let at = 0; const groups = (list.groups || (list.items.length ? [{ title: '', count: list.items.length }] : [])).map(x => ({ is: 'group', name: x.title, title: x.title, items: list.items.slice(at, at += x.count) }));
  const front = { ...P.front, ...with2, position: P.open ? 'full' : 'expanded', top, filtersOn: !P.open && filters.narrowing ? h.M.formatMessage(F.texts['filters.summary'], { count: filters.narrowing }, 'en') : '', view: P.back.shows.find(x => x.name === 'view').value, shows: [{ ...list, items: null, groups, letters: groups.map(x => x.title).filter(x => x.length === 1) }] };
  filters.filters.forEach(x => { x.form = x.options ? (x.several ? 'several' : 'one') : x.range ? 'range' : 'yes'; x.picked = x.options && !x.several ? x.options.find(y => y.selected).label : undefined; x.open = () => {}; if (x.form === 'yes') x.flip = () => x.pick(!x.value); });
  const app = thing({ ...A, page: { ...P, back, front }, player: nowPlaying(), peekPlace: h.P.peekPlacement(h.model.getState(), h.model.config, g, top, null, h.look()), shows: A.shows.slice(0, 1) }, 'app');
  const IX = { resolveInteraction: (action, input = {}, _, facts) => ({ state: !action ? 'disabled' : input.pressed ? 'pressed' : input.focusVisible ? 'keyboardFocus' : input.hovered ? 'hover' : 'enabled', enabled: !!action, activatable: !!action, status: facts.checked === true ? ['checked'] : [], flags: {} }) };
  const fake = { ...h, P: h.P, CP: h.CP, IX, specs: h.specs, lenv: () => h.lenv(), player: null, model: { getState: () => ({ prefs: { locale: 'en' } }) }, S: { config: { texts: { en: F.texts }, locales: { default: 'en' } } } };
  F.trees.filterRows = { column: [{ slot: 'rows' }], gap: look('backLayer').panelGap };   // the one bare component it needs that isn't there yet
  setting({ mirrored: [], image: h.S.imageCss });
  const C = composer(fake, F.C, F.changes, F.trees), v = component(C.of(app), { nth: 0, last: true, parent: 'stack' }); v.s.position = 'absolute'; v.s.inset = '0'; v.s['color-scheme'] = scheme; v.attrs.dir = dir;
  show(stage, v); void stage.offsetHeight; if (heard !== stage) { heard = stage; listen(stage, f => { f(); draw(stage, null, h, dir, scheme); }); }
  const left = [], look2 = (t, s) => { if (s === 'places' || s === 'over' || s === 'tabName' || t.kind === 'filters' && !P.open) return; if (!C.found.has(t.key)) left.push(s + ' ' + t.kind + ' ' + t.names.join()); Object.entries(t.children).forEach(([k, l]) => l.forEach(x => look2(x, k))); }; look2(app, '');
  Object.assign(last, { left: [...new Set(left)], noTree: [...missing] });
  const el = stage.querySelector('[data-reports=panel]'), tall = el ? el.firstElementChild.offsetHeight : 0; if (el && tall !== panel) { panel = tall; return true; }
  return false;
}
