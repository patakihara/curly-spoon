// Backdrop Nav — web: examples of the components, made by the app itself, for the Components page.
// The app is run as the shell runs it (context.js), with the pretend server and player, and taken through a list of scenes by
// intents. The page mounts each scene's App out of sight; harvest() then takes every component drawn in it, with the very
// props it was drawn with, the box it has there, what it inherits and the surface under it. Nothing here has values of its own.

import { drawingOn, DEVICES, PHONE_H } from './context.js';
import { walk } from '../../core/contracts.js';
import { dcOf, extendsOf } from './draw.js';
export { STATUS_STATES as STATUSES } from '../../core/interaction.js';

const nothing = () => {};

// ── the scenes: [id, where it is, what takes the app there]; a desktop one's id starts with 'd:'. What lies over a page is
// shown over Search, the page with the least to draw ──
const items = (h, want) => h.nodes().filter(n => n.contract === 'item' && n.entity.data.opens && want(n.entity.data));
const openFirst = (h, template) => { const n = items(h, d => d.opens.template === template)[0]; if (n) press(h, m => m.key === n.key); };
const open = (h, id) => h.send({ type: 'open', item: h.dataSrc.item(id), origin: { deck: h.ms.activeDeck } });
const deck = (h, d) => h.send({ type: 'switchDeck', deck: d });
const layer = (h, l) => h.send({ type: 'openLayer', layer: l });
const set = (h, values) => h.send({ type: 'setParams', values });
const library = (h, values) => { deck(h, 'library'); h.send({ type: 'toggleExpanded' }); if (values) set(h, values); };
const search = (h, q) => { deck(h, 'search'); h.send({ type: 'focus', target: 'search' }); set(h, { q }); };
const results = (h, q) => { search(h, q); h.send({ type: 'applyParams', names: ['q'] }); };
const press = (h, want, ev, payload) => { const n = h.nodes().find(want); if (n) h.run(h.actOf(n, ev || 'press', payload)); };
const named = name => n => n.at && n.at.kind === 'button' && n.at.name === name;
const play = (h, id) => { open(h, id); press(h, named('playNow')); };
const playing = h => { play(h, 'Tears of Ice'); h.send({ type: 'back' }); };
const player = (h, then) => { playing(h); layer(h, 'nowPlaying'); if (then) { h.send({ type: 'setExpanded', expanded: true }); press(h, n => n.contract === 'paramControl' && n.component === 'tabBar' && n.at.within[0] === 'pageSheet', 'change', then); } };
const settings = (h, sub) => { layer(h, 'Dedede'); if (sub) press(h, n => n.contract === 'item' && n.entity.data.id === sub); };
const overlay = (h, name) => h.send({ type: 'openOverlay', overlay: h.S.fixtures[name] });

const SCENES = [
  ['browse', 'Browse', () => {}],
  ['library', 'Library', h => deck(h, 'library')],
  ['libraryOpen', 'Library, back layer open', h => library(h)],
  ['libraryBooks', 'Library, audiobooks', h => library(h, { tab: 'audiobooks' })],
  ['libraryFiltered', 'Library, filtered', h => { deck(h, 'library'); set(h, { genre: ['rock'] }); }],
  ['libraryYears', 'Library, a range of years', h => library(h, { year: 'range' })],
  ['libraryDates', 'Library, podcasts between dates', h => library(h, { tab: 'podcasts', year: 'range' })],
  ['libraryRequests', 'Library, requests', h => { deck(h, 'library'); set(h, { tab: 'requests' }); }],
  ['libraryGrid', 'Library as a grid', h => { h.send({ type: 'setPrefs', prefs: { libraryView: 'grid' } }); deck(h, 'library'); }],
  ['libraryFind', 'Library, searching in it', h => { deck(h, 'library'); press(h, named('openFind')); }],
  ['more', 'Library, a More open', h => { library(h); press(h, named('openMore')); }],
  ['artist', 'Artist page', h => open(h, 'Deep Inertia')],
  ['album', 'Album page', h => open(h, 'Tears of Ice')],
  ['book', 'Book page', h => open(h, 'The Quiet Lodger')],
  ['show', 'Show page', h => open(h, 'The Long Read')],
  ['episode', 'Episode page', h => { open(h, 'The Long Read'); openFirst(h, 'episode'); }],
  ['shelf', 'A shelf, all of it', h => press(h, n => n.contract === 'item' && n.given.slots.entries, 'press')],
  ['missing', 'Page of something not here', h => open(h, 'Early Light')],
  ['search', 'Search', h => deck(h, 'search')],
  ['searchTyped', 'Search, typing', h => search(h, 'sa')],
  ['searchResults', 'Search results', h => results(h, 'salt')],
  ['searchGrid', 'Search results as a grid', h => { results(h, 'salt'); set(h, { view: 'grid' }); }],
  ['searchNothing', 'Search with no results', h => results(h, 'zzzz')],
  ['playing', 'Something playing', h => { deck(h, 'search'); playing(h); }],
  ['player', 'Now playing', h => player(h)],
  ['upNext', 'Now playing, up next', h => player(h, 'upNext')],
  ['lyrics', 'Now playing, lyrics', h => player(h, 'lyrics')],
  ['related', 'Now playing, related', h => player(h, 'related')],
  ['spoken', 'Now playing, a book', h => { play(h, 'The Quiet Lodger'); layer(h, 'nowPlaying'); }],
  ['drawer', 'Menu drawer', h => { deck(h, 'search'); layer(h, 'menu'); }],
  ['settings', 'Settings', h => settings(h)],
  ['playback', 'Settings, playback', h => settings(h, 'Playback')],
  ['dropdown', 'Library, sorting', h => { library(h); press(h, n => n.component === 'dropdown', 'press'); }],
  ['appearance', 'Settings, appearance', h => settings(h, 'Appearance')],
  ['choice', 'Settings, choosing', h => { settings(h, 'Playback'); press(h, n => n.contract === 'paramControl' && n.events.press, 'press'); }],
  ['account', 'Account', h => layer(h, 'account')],
  ['choices', 'A dropdown’s menu', h => { library(h); press(h, n => n.component === 'dropdown'); }],
  ['menu', 'A row’s menu', h => { open(h, 'Tears of Ice'); press(h, named('more')); }],
  ['dialog', 'A dialog', h => { deck(h, 'search'); overlay(h, 'sampleDialog'); }],
  ['snackbar', 'A snackbar', h => { deck(h, 'search'); overlay(h, 'sampleSnackbar'); }],
  ['loading', 'Library, loading', h => { h.dataSrc.flags.slow = true; deck(h, 'library'); }],
  ['loadingBrowse', 'Browse, loading', h => { h.dataSrc.flags.slow = true; }],
  ['loadingAlbum', 'Album page, loading', h => { open(h, 'Tears of Ice'); h.dataSrc.flags.slow = true; h.dataSrc.reload(); }],
  ['loadingPage', 'Artist page, loading', h => { open(h, 'Deep Inertia'); h.dataSrc.flags.slow = true; h.dataSrc.reload(); }],
  ['offline', 'Offline, saved content', h => { h.tree(); h.dataSrc.flags.offline = true; }],
  ['unsaved', 'Offline, nothing saved', h => { h.dataSrc.flags.offline = true; deck(h, 'library'); }],
  ['failed', 'Loading failed', h => { deck(h, 'library'); h.dataSrc.flags.fail = true; }],
  ['signIn', 'Sign-in', h => { deck(h, 'search'); h.send({ type: 'session', event: { type: 'signedOut' } }); }],
  ['splash', 'Launch', h => deck(h, 'search')],
  ['d:libraryOpen', 'Library, back layer open', h => library(h)],
  ['d:artist', 'Artist page', h => open(h, 'Deep Inertia')],
  ['d:album', 'Album page', h => open(h, 'Tears of Ice')],
  ['d:playing', 'Now playing beside Browse', h => { playing(h); layer(h, 'nowPlaying'); }],
  ['d:peek', 'Browse, something playing', h => { playing(h); h.send({ type: 'closeLayer', layer: 'nowPlaying' }); }],
  ['d:results', 'Search results', h => results(h, 'salt')],
  ['d:rail', 'Rail opened', h => h.send({ type: 'toggleNavigation' })],
  ['d:settings', 'Settings', h => settings(h)],
  ['d:menu', 'A row’s menu', h => { open(h, 'Tears of Ice'); press(h, named('more')); }]
];

export const scenes = SCENES.map(([id, label]) => ({ id, device: id.startsWith('d:') ? 'desktop' : 'phone', label: label + (id.startsWith('d:') ? ', desktop' : ', phone') }));

// Long lists are cut short for the tree, their items being alike: the first ones, then some from all along, so that an
// alphabetical index keeps its letters. The model still sees them all, so what it counts is as in the app.
const FIRST = 9, ALONG = 6, ENTRIES = 5;
const few = list => list.length <= FIRST + ALONG ? list : [...list.slice(0, FIRST), ...Array.from({ length: ALONG }, (_, k) => list[FIRST + Math.floor(k * (list.length - FIRST) / ALONG)])];
const short = data => ({ ...data, get offline() { return data.offline; }, get(ref, params) {
  const d = data.get(ref, params);
  return { ...d, items: few(d.items).map(i => i.entries ? { ...i, entries: i.entries.slice(0, ENTRIES) } : i) };
} });

// App's props without what lies out of sight in a scene, so that it isn't drawn only to be left out: closed layers, the page
// under a layer that covers it, the deck's page under an app-bar page, a resting sheet's page.
const inSight = props => {
  const s = props.slots, covered = props.covered || {}, put = (n, slots) => ({ ...n, props: { ...n.props, slots: { ...n.props.slots, ...slots } } });
  const pages = (s.layers || []).filter(n => n.contract === 'fullscreenLayer' && n.props.open), hidden = pages.length > 0 && !!covered.page;
  return { ...props, slots: { ...s,
    deck: hidden ? [] : s.deck, under: hidden ? [] : (s.under || []).map(n => { const e = put(n, { back: [], front: [] }); e.props.emptied = true; return e; }),
    layers: (s.layers || []).filter(n => n.contract === 'sheetLayer' || n.props.open).map(n => n.contract === 'sheetLayer' && !n.props.open ? put(n, { page: [] }) : n) } };
};
// the sizes the pages reported, by device: a page starts from those it last had, and is drawn again only if they are not its own
const sizes = {};

// ── a scene run ──
// env: { mods (context.js loadModules), design (edits applied), comp, dark (MediaQueryList), own (a component's own motion) }
// → { props(): App's props, as they are now · changed: a size it reported since · width · height · fill }
export function runScene(id, env) {
  const m = env.mods, device = id.startsWith('d:') ? 'desktop' : 'phone', [, , go] = SCENES.find(s => s[0] === id);
  const h = drawingOn({ M: m.M, S: m.S, P: m.P, IX: m.IX, O: m.O, DL: m.DL, CP: m.CP, K: m.K, DR: m.DR, web: m.web,
    design: env.design, darkDevice: env.dark, comp: env.comp, state: { layout: device }, props: {}, measured: sizes[device] || {}, frozen: false, changed: false,
    keep: { node: () => null, get: () => null, set: nothing }, phoneRef: { current: null }, steps: { own: env.own },
    places: { rectOf: k => h.rects[k] || null, sent: nothing, elementOf: () => null }, rects: {},
    reorder: { bind: () => ({ down: nothing, key: nothing }) },
    // once the scene is set, what a control would do is not done but told (asked): the page does it and draws the scene again (act)
    runAction(a) {
      if (!a) return;
      if (h.frozen) { if (h.asked) h.asked(a); return; }
      if (Array.isArray(a)) return a.forEach(x => h.runAction(x));
      if (a.player) return m.IX.playerAction(h.player, a.player).commands.forEach(c => { if (c.type === 'load') { h.player.dispatch({ type: 'reported', fact: { kind: 'ready' } }); h.player.dispatch({ type: 'reported', fact: { kind: 'position', ms: 61000 } }); } });
      if (a.nav) h.model.dispatch(a.nav);
    },
    run: a => h.runAction(a),
    send: intent => h.model.dispatch(intent),
    nodes() { const all = []; walk(h.tree(), n => all.push(n)); return all; },
    measure(n, name, px) { const pid = n.page && n.page.config.id; if (!pid || (h.measured[pid] || {})[name] === px) return; h.measured = { ...h.measured, [pid]: { ...h.measured[pid], [name]: px } }; sizes[device] = h.measured; h.changed = true; },
    scrollerFor: () => ({ bind: nothing, forward: nothing }),
    frontPlatform: () => ({ refs: { scroller: { current: null } }, pass: nothing, scrolled: () => false, thumb: nothing, scrollbar: nothing }),
    appPagePlatform: () => ({ refs: { scroller: { current: null } }, scrolled: () => false, thumb: nothing, scrollbar: nothing }),
    coverSlot: (slots, name, platform) => (slots[name] || []).slice(0, 1).map(n => h.put(n, platform)),
    focus: nothing
  });
  h.player = m.Pl.createPlayer();
  h.dataSrc = m.S.simulate(nothing);
  h.model = h.newModel(DEVICES[device]);
  const shown = short(h.dataSrc);
  h.tree = () => m.K.contractTree(h.model, h.specs, h.comp, { look: h.look(), measured: h.measured, data: shown });
  if (id !== 'splash') h.send({ type: 'launched' });
  go(h);
  h.frozen = true;
  return {
    id, host: h, width: DEVICES[device].width, height: PHONE_H, fill: 'transparent',
    get changed() { return h.changed; },
    settles: id === 'splash',   // comes in over its first frame: read on the second drawing
    act(a) { h.frozen = false; try { h.runAction(a); } finally { h.frozen = true; } },
    props() {
      h.changed = false; h.geometry();
      this.tree = h.tree();
      const app = h.arrange(this.tree, null);
      this.fill = app.backFill;
      return inSight(app.props);
    }
  };
}

// ── what a mounted scene drew ──
const fiberOf = el => el[Object.keys(el).find(k => k.startsWith('__reactFiber'))];
// the props the component behind a host element was given
const given = el => { for (let f = fiberOf(el); f; f = f.return) if (f.memoizedProps && '__tplId' in f.memoizedProps) return f.memoizedProps; return null; };
// the boxes an element takes: its own, or (drawn through, display: contents) its children's
const boxed = el => getComputedStyle(el).display === 'contents' ? [...el.children].flatMap(boxed) : [el];
const union = rects => rects.reduce((a, r) => !a ? r : { left: Math.min(a.left, r.left), top: Math.min(a.top, r.top), right: Math.max(a.right, r.right), bottom: Math.max(a.bottom, r.bottom) }, null);
const size = r => ({ x: r.left, y: r.top, w: Math.round((r.right - r.left) * 10) / 10, h: Math.round((r.bottom - r.top) * 10) / 10 });
const INHERITED = ['color', 'font-family', 'font-size', 'font-weight', 'line-height', 'letter-spacing', 'color-scheme', 'direction', 'text-align'];
const seeThrough = c => c === 'transparent' || /,\s*0\)$|\/ 0\)$/.test(c);
const solid = c => !seeThrough(c) && !/^rgba\(|\//.test(c);
// what lies under an element up to the scene's edge, the nearest first; stops at the first opaque colour
function under(el, stage, fill) {
  const layers = [];
  for (let e = el; e && e !== stage; e = e.parentElement) {
    const cs = getComputedStyle(e);
    if (cs.backgroundImage !== 'none') layers.push(cs.backgroundImage);
    if (!seeThrough(cs.backgroundColor)) { if (solid(cs.backgroundColor)) return [layers, cs.backgroundColor]; layers.push('linear-gradient(' + cs.backgroundColor + ',' + cs.backgroundColor + ')'); }
  }
  return [layers, fill];
}

// the node a component draws: given itself, or as the interactive part it is made around (ix: the fab)
const nodeOf = p => p.component ? p : p.ix && p.ix.component ? p.ix : p;
// what is drawn, from the props its DC was given: them without React's own, its node, its component (own: the node's)
function component(all, dc, comps, specs, web) {
  const props = Object.fromEntries(Object.entries(all).filter(([k]) => !k.startsWith('__') && k !== 'key'));
  const self = !props.component && props.ix && dcOf(specs, props.ix.component, web.implements) === dc ? props.ix : props;
  const own = specs.components[self.component] && [dc, null].includes(dcOf(specs, self.component, web.implements)) || (self.nodeKey && comps.get(self.nodeKey) === self.component) ? self.component : null;
  return { props, self, own, id: own || dc[0].toLowerCase() + dc.slice(1) };
}

// every component drawn in a scene mounted in stage → [{ id (component), dc, props, style, box, fit, look, scene, where,
// hire, partOf, within (the component drawn right around it), key, signature, visible }]
export function harvest(stage, scene, specs) {
  const h = scene.host, hires = new Map(), comps = new Map();
  walk(scene.tree, n => { hires.set(n.key, n.hire); comps.set(n.key, n.component); });
  const frame = stage.getBoundingClientRect(), out = [], nth = {}, idOf = new Map();   // idOf: a drawn host → its component
  for (const host of stage.querySelectorAll('[data-sc-name]')) {
    const dc = host.getAttribute('data-sc-name'), all = given(host);
    if (dc === 'App') idOf.set(host, 'app');
    if (!all || dc === 'App' || all.emptied) continue;
    const { props, self, own, id } = component(all, dc, comps, specs, h.web);
    idOf.set(host, id);
    const roots = [...host.children].flatMap(boxed), r = union(roots.map(e => e.getBoundingClientRect()));
    if (!r) continue;
    const box = size(r);
    if (!box.w || !box.h) continue;
    // the node it is, else the nearest one around it: what it is a part of
    // a component that draws itself through another one is one example, not two
    const outer = host.parentElement.closest('[data-sc-name]'), around = own && outer && stage.contains(outer) ? nodeOf(given(outer) || {}) : null;
    if (around && self.nodeKey && around.nodeKey === self.nodeKey && around.component === own) { out.push({ id: dc[0].toLowerCase() + dc.slice(1), within: own, visible: false }); continue; }   // (told only as what is inside it)
    let key = self.nodeKey, partOf = null;
    if (!own || !key || comps.get(key) !== id) {
      for (let e = host.parentElement; e && e !== stage && !partOf; e = e.parentElement) { if (e.hasAttribute('data-sc-name')) { const g = given(e); if (g && g.nodeKey) { partOf = comps.get(g.nodeKey) || g.component; key = g.nodeKey; } } }
    }
    const seen = e => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }), root = roots.find(seen) || roots[0], cs = getComputedStyle(root), parent = host.parentElement, ps = getComputedStyle(parent);
    // a box placed by hand keeps its place in what holds it; one in the flow is its box, its margins taken back
    const placed = cs.position === 'absolute' || cs.position === 'fixed', holder = placed && root.offsetParent && stage.contains(root.offsetParent) ? size(root.offsetParent.getBoundingClientRect()) : placed ? size(frame) : null;
    const margin = holder ? [0, 0] : [parseFloat(cs.marginLeft) || 0, parseFloat(cs.marginTop) || 0];
    const fit = holder ? { position: 'absolute', left: holder.x - box.x, top: holder.y - box.y, width: holder.w, height: holder.h, display: 'block' }
      : { position: 'relative', left: -margin[0], top: -margin[1], width: box.w + 2 * margin[0], height: box.h + 2 * margin[1], display: 'grid' };
    const [layers, color] = under(parent, stage, scene.fill);
    const look = { ...Object.fromEntries(INHERITED.map(p => [p, ps.getPropertyValue(p)])), 'background-color': color, 'background-image': layers.join(',') || 'none' };
    const visible = seen(root) && r.right > frame.left && r.left < frame.right && r.bottom > frame.top && r.top < frame.bottom && !host.closest('[data-covers][inert]');
    const filled = Object.keys(props).filter(k => typeof props[k] === 'string' && props[k] !== '' && k !== 'nodeKey').concat(Object.keys(props.slots || {}).filter(k => (props.slots[k] || []).length)).sort();
    const place = key + ' ' + id, at = nth[place] = (nth[place] ?? -1) + 1;
    out.push({ id, dc, props, at, within: outer && stage.contains(outer) ? idOf.get(outer) || null : null, style: host.getAttribute('style') || '', box, fit, look, scene: scene.id, key: key || scene.id + '/' + out.length,
      hire: hires.get(key) || null, partOf: partOf && partOf !== id ? partOf : null, placeholder: props.placeholder === true, visible,
      signature: [hires.get(key), dc, partOf, filled.join(), props.shape, props.form, props.checked, String((props.resolve || (props.ix || {}).resolve || (() => ({})))({}).status || ''), props.visuals && JSON.stringify(props.visuals), Math.round(box.h / 8)].join('|') });
  }
  return out;
}

// per component (a loading one's apart, as 'placeholder:<id>'): its examples, one for each different hire, look and shape,
// the most common first (how many nodes are drawn so)
export function byComponent(found) {
  const of = new Map();
  for (const e of found) {
    if (!e.visible) continue;
    const id = (e.placeholder ? 'placeholder:' : '') + e.id;
    if (!of.has(id)) of.set(id, new Map());
    const all = of.get(id);
    if (!all.has(e.signature)) all.set(e.signature, { e, keys: new Set() });
    all.get(e.signature).keys.add(e.key);
  }
  return Object.fromEntries([...of].map(([id, all]) => [id, [...all.values()].sort((a, b) => b.keys.size - a.keys.size).map(x => ({ ...x.e, count: x.keys.size }))]));
}

// per component: those drawn right inside it, in any scene
export function insideOf(found) {
  const of = {};
  for (const e of found) if (e.within && e.within !== e.id) (of[e.within] = of[e.within] || new Set()).add(e.id);
  return of;
}

// whether a component takes states: one of its examples is, or holds, an interactive control
export const stateful = (specs, id, e) => extendsOf(specs, id, 'interactive') && !!(e.props.resolve || (e.props.ix && e.props.ix.resolve));
