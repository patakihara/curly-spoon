// Once: writes app.json (the whole app-config, every object component-like) and where.json (what moved to the app components) from today's.
import { readFileSync, writeFileSync } from 'node:fs';
import * as W from './words.mjs';
const { val, cond, action, actions, maybe, clean, map, isObj, changes, PAGE_STATE, layerOf } = W;
const J = JSON.parse(readFileSync(new URL('../../../app/app-config.json', import.meta.url))), B = J.buttons;
const PLAY = JSON.stringify({ player: { type: 'playQueue', tracks: [{ bind: '$item.track' }] } });
const where = { pages: {}, layers: {} };
// what a page's list is called
const DATA = { browse: 'shelves', library: 'entries', search: 'results', shelfPage: 'entries', person: 'entries', collection: 'entries', episode: 'more', player: 'entries' };
const src = (s, c) => { const w = s.params && Object.fromEntries(Object.entries(map(s.params, x => val(x, c))).filter(([k, v]) => v !== '$' + k)); return w && Object.keys(w).length ? { from: s.dataSource, with: w } : s.dataSource; };
const options = (o, c) => o.dataSource ? src(o, c) : o.map(x => clean({ value: x.value, label: val(x.label, c), ...(x.when ? { if: cond(x.when, c) } : {}) }));
const LOOK = ['axis', 'motion'];
const control = (value, p, c) => clean({ value, label: val(p.label, c), placeholder: val(p.placeholder, c), description: val(p.description, c), options: p.options && options(p.options, c), min: p.min, max: p.max, step: p.step });
// Library's and a person's filters are data: the backend says which there are, with what to pick
const FILTERS = { library: ['genre', 'year', 'years', 'published', 'downloaded'], person: ['when'] }, backend = {};
const filter = (n, p, pol, when, more, c) => clean({ name: n, type: p.type, range: p.range, ...control(undefined, p, c), default: pol.default, waits: p.apply === 'onApply' || undefined, counts: p.filter, url: p.url, more, if: when && cond(when, c) });
const policy = (p, pol) => clean({ default: p.defaultPref ? '$app.' + p.defaultPref : pol.default, per: pol.scope && pol.scope.replace('params.', '$'), url: p.url, back: p.history === 'pushFirst' ? 'undoesIt' : undefined, waits: p.apply === 'onApply' || undefined, changes: changes(pol.reactions) });
const plain = (pol, flip) => clean({ default: flip ? !pol.default : pol.default, per: pol.scope && pol.scope.replace('params.', '$'), changes: changes(pol.reactions)?.map(r => flip && typeof r.set === 'boolean' ? { ...r, set: !r.set } : r) });

const entry = (d, c) => {   // a detail: which entry it is, and which of its fields go where
  const of = (JSON.stringify(d).match(/"(\$opener|\$player\.current(\.about)?)(?=\.)/) || [])[1]; if (!of) return [{ title: val(d.title, c), subtitle: val(d.subtitle, c), image: d.image }, null];
  const p = W.path(of, c), rel = v => isObj(v) && v.bind ? '$' + v.bind.slice(of.length + 1) : isObj(v) && v.if ? { first: rel(v.else), else: v.then.text } : v;
  const { link, ...rest } = d, show = { ...map(rest, rel) };
  if (d.meta && d.meta.text) show.meta = { text: 'counts' };
  if (link) { const l = rel(link.label), a = rel(link.action.nav.item); show.link = clean({ opens: a, label: l }); }
  return [p, show];
};
const SHARED_ABOUT = { playNow: 1, playNext: 1, playLast: 1, request: 1 };
function part(items, c, w, out) {   // a list of items → named actions, controls, texts, entries; w: their order, for the app component
  for (const i of items) {
    const n = i.name;
    if (i.kind === 'shared' && ['back', 'close'].includes(n)) { w.push('leave.' + n); continue; }
    if (['collapse', 'up', 'close'].includes(n) && i.action.nav.type === 'closeLayer') { w.push('leave.' + n); continue; }
    if (i.kind === 'shared' && n === 'more') { w.push('$about.menu'); continue; }
    if (i.kind === 'shared' && ['menu', 'account'].includes(n) || i.kind === 'button' && ['search', 'account'].includes(n) && c.deck) { w.push(clean({ use: '$app.' + n, if: i.when && cond(i.when, c) })); continue; }
    if (i.kind === 'text' && n === 'tab') { w.push({ use: '$tab.words', if: cond(i.when, c) }); continue; }
    if (i.kind === 'logo') { w.push('logo'); continue; }
    if (i.kind === 'shared' && n === 'find') { (out.controls ||= {}).find = { value: '$find', placeholder: i.placeholder ? val(i.placeholder, c) : { text: 'find.in', args: { what: '$title' } } }; w.push({ use: 'find', folds: true }); continue; }
    if (i.kind === 'shared' && ['playPause', 'next', 'forward'].includes(n)) { (out.actions ||= {})[n] = '$player.' + n; w.push(n); continue; }
    if (SHARED_ABOUT[n] && c.opened) { (out.actions ||= {})[n] = maybe(i.when, '$about.' + n, c); w.push(n); continue; }
    if (n === 'subscribe') { (out.actions ||= {})[n] = maybe(i.when, '$about.subscribe', c); w.push(n); continue; }
    if (i.kind === 'detail') { const [e, show] = entry(i.detail, c); if (n !== 'facts') (out.entries ||= {})[n === 'detail' ? 'person' : n] = i.when && n !== 'about' ? maybe(i.when, e, c) : e; w.push(clean({ use: n === 'facts' ? 'about' : n === 'detail' ? 'person' : n, show, name: n })); continue; }
    if (i.kind === 'text') { if (n === 'notesFull') continue; (out.texts ||= {})[n] = n === 'notes' ? { if: { path: '$notes', equals: 'full' }, then: '$about.notes', else: '$about.notesShort' } : maybe(i.when, val(i.text, c), c); w.push(n); continue; }
    if (i.kind === 'paramControl') { (out.controls ||= {})[i.bind] = control('$' + i.bind, c.P[i.bind], c); w.push({ use: i.bind, name: n }); continue; }
    if (i.kind === 'switch') { (out.controls ||= {})[i.param] = control('$' + i.param, c.P[i.param], c); w.push({ use: i.param, steps: true, if: cond(i.when, c) }); continue; }
    if (i.kind === 'seek') { (out.controls ||= {}).position = { value: '$player.position', label: val(i.label, c) }; w.push({ use: 'position', name: 'seek' }); continue; }
    if (['shuffle', 'speed', 'repeat', 'sleep'].includes(n)) { (out.controls ||= {})[n] = maybe(i.when, playerControl(n, i, c), c); w.push(n); continue; }
    if (['orderNewest', 'seeMore'].includes(n)) { const s = n === 'seeMore' ? 'notes' : 'order'; (out.controls ||= {})[s] = s === 'order' ? maybe({ all: i.when.all.slice(0, 2) }, control('$order', c.P.order, c), c) : control('$notes', c.P.notes, c); w.push({ use: s, flips: s === 'order' ? ['orderNewest', 'orderOldest'] : ['seeMore', 'seeLess'], says: s === 'order' ? 'current' : 'other' }); continue; }
    if (['orderOldest', 'seeLess'].includes(n)) continue;
    if (['previous', 'back'].includes(n) && i.action.player) { (out.actions ||= {})[n === 'back' ? 'rewind' : n] = '$player.' + (n === 'back' ? 'rewind' : n); w.push(clean({ use: n === 'back' ? 'rewind' : n, name: n === 'back' ? n : undefined })); continue; }
    const a = action(i, c); (out.actions ||= {})[n] = maybe(a.when, a.it, c); w.push(n);
  }
  return out;
}
const playerControl = (n, i, c) => clean({ value: '$player.' + n, label: val(i.label, c), figure: val(i.text, c), options: n === 'repeat' ? ['off', 'all', 'one'] : n === 'speed' ? J.prefs.speed.options.map(o => ({ value: +o.value, label: o.label }))
  : n === 'sleep' ? B.sleepTimes.map(b => clean({ value: b.id ? +b.id : b.name === 'sleepOff' ? 'off' : 'trackEnd', label: val(b.label), ...(b.when ? { if: cond(b.when, c) } : {}) })) : undefined });
const rows = (rs, c, w, out) => { for (const r of rs || []) { const x = r.controls[0], n = x.bind || x.pref;
  if ((FILTERS[c.page] || []).includes(n)) { (backend[c.page] ||= []).push(filter(n, c.P[n], c.pol[n], r.when, x.more && true, c)); if (!out.filters) { out.filters = '$filters'; w.push({ use: 'filters' }); } continue; }
  if (n === 'from') { backend.libraryFrom = options(c.P.from.options, c); continue; }   // what Requests shows: another tab's choices for the same control
  if (x.options) { const d = src(x.options, c); c.extra.suggestions = d; (out.controls ||= {}).suggestions = { value: '$' + n, label: val(c.P[n].label, c), options: '$suggestions' }; w.push({ use: 'suggestions', name: n }); continue; }
  (out.controls ||= {})[n] = maybe(n === 'kind' && c.page === 'library' ? undefined : r.when, control((x.pref ? '$app.' : '$') + n, x.pref ? J.prefs[n] : c.P[n], c), c); w.push(clean({ use: n })); } return out; };
function list(k, c, w) {
  const press = a => !a ? undefined : JSON.stringify(a) === PLAY ? undefined : W.does(a, c);
  const actionOf = l => { const g = (l || []).find(g => g.action); if (!g) return; const a = action(g.action, c); return { [a.name]: maybe(a.when, a.it, c) }; };
  const grouped = P => P.map(p => p.groups && p.groups.map(g => clean({ ...g, action: undefined })));
  const P = k.presentations, one = p => clean({ groupAction: actionOf(p.groups), press: press(p.itemAction), move: p.onMove && W.does(p.onMove, c), follow: p.follow && action(p.follow, c).it });
  const kinds = P.map(one), flat = new Set(kinds.map(x => JSON.stringify(x))).size === 1; let L;
  if (flat) L = kinds[0]; else if (c.page === 'player') L = null;
  else throw Error('lists differ on ' + c.page);
  if (P.some(p => p.groups)) (backend.groups ||= {})[c.page] = grouped(P);
  w.list = { shows: P.length > 1 ? clean({ by: '$' + k.view, is: P.filter(p => !p.when).map(p => p.key), when: P.find(p => p.when) && { if: cond(P.find(p => p.when).when, c), then: P.find(p => p.when).key } }) : P[0].key, noPress: P.filter(p => !p.itemAction).map(p => p.key) };
  const base = clean({ of: '$' + c.data, actions: k.rowActions && Object.fromEntries(k.rowActions.map(a => [a.name, '$entry.' + a.name])), empty: val(k.empty, c), emptyAction: k.emptyAction && (a => ({ [a.name]: maybe(a.when, a.it, c) }))(action(k.emptyAction, c)) });
  return L ? { ...base, ...L } : { ...base, by: '$tab', is: Object.fromEntries(P.map((p, i) => [p.key, kinds[i]])) };
}
function page(p, more = {}) {
  const c = { page: p.id, data: DATA[p.id] || 'entries', opened: p.title && p.title.from === 'item', P: p.params || {}, pol: (p.statePolicy || {}).params || {}, extra: {}, ...more }, w = where.pages[p.id] = { back: {} , front: {} }, pol = p.statePolicy || {};
  const o = { title: val(p.title, c) }, back = {}, front = {}, SP = {}, look = {};
  for (const [n, x] of Object.entries(p.params || {})) { if (n === 'typing' || p.id === 'library' && n === 'from') continue; if ((FILTERS[p.id] || []).includes(n)) { if (!SP.picked) SP.picked = clean({ default: {}, per: pol.params[n].scope && '$tab', url: x.url }); } else SP[n] = policy(x, pol.params[n]); const l = Object.fromEntries(LOOK.filter(k => k in x).map(k => [k, x[k]])); if (Object.keys(l).length) look[n] = l; }
  if (Object.keys(look).length) w.motion = look;
  const own = { ...Object.fromEntries(Object.entries(pol.back || {}).map(([k, v]) => ['back.' + k, v])), ...Object.fromEntries(Object.entries(pol.front || {}).flatMap(([k, v]) => k === 'find' ? Object.entries(v).map(([q, z]) => ['front.find.' + q, z]) : [['front.' + k, v]])) };
  for (const [k, v] of Object.entries(own)) SP[PAGE_STATE[k]] = plain(v);
  if (pol.sheet) SP.backOpen = plain(pol.sheet.expanded, true);
  const k = p.kind === 'backdrop' ? p.front.content : (p.content || p.sheet?.content);
  if (k) { const from = k.dataSource, w0 = k.params && Object.fromEntries(k.params.map(x => [x.name, val(x.value, c)])), one = f => w0 && !w0.everyone ? { from: f, with: w0 } : f; o.data = { [c.data]: one(from) };
    if (['browse', 'library', 'search', 'shelfPage'].includes(p.id)) o.data.total = one(from + '.total');
    if (FILTERS[p.id]) o.data.filters = { from: p.id + '.filters', with: { id: '$about.id' } }; if (p.id === 'library') o.data.filters = 'library.filters'; }
  const H = (h, w2) => { part(h.items, c, w2.header = [], back); if (h.detail) { const [e, show] = entry(h.detail, c); (back.entries ||= {}).about = e; w2.about = show; if (h.detail.meta && h.detail.meta.text) (back.texts ||= {}).counts = val(h.detail.meta, c); } };
  if (p.kind === 'backdrop') {
    H(p.back.header, w.back); if (p.back.actions) part(p.back.actions, c, w.back.actions = [], back);
    for (const s of ['controls', 'panel']) if (p.back[s]) rows(p.back[s], c, w.back[s] = [], back);
    if (p.id === 'library') back.controls.tab = back.controls.tab.then, w.back.controls[0].if = cond(p.back.controls[0].when, c);
    if (p.back.panelActions) part(p.back.panelActions, c, w.back.panelActions = [], back);
    front.title = val(p.front.header.title, c); part(p.front.header.items, c, w.front.header = [], front); w.front.collapse = p.front.collapse; front.list = list(k, c, w.front);
  } else {
    H(p.header, w.back); if (p.controls) rows(p.controls, c, w.front.controls = [], front);
    if (p.body) part(p.body, c, (p.sheet ? w.back : w.front).body = [], p.sheet || c.opened && p.id === 'collection' ? back : front);
    if (p.sheet) front.controls = { tab: control('$tab', c.P.tab, c) };
    if (k) front.list = list(k, c, w.front);
  }
  if (Object.keys(c.extra).length) Object.assign(o.data, c.extra);
  w.drawn = p.sheet ? 'player' : p.kind;
  return clean({ ...o, statePolicy: Object.keys(SP).length ? SP : undefined, back: Object.keys(back).length ? back : undefined, front: Object.keys(front).length ? front : undefined });
}
const c0 = { page: 'app', data: 'none' };
const A = { name: { text: 'app.name' }, start: '$browse', languages: J.locales, keys: {}, statePolicy: {} };
for (const [n, p] of Object.entries(J.prefs)) A.statePolicy[n] = { default: p.default, kept: true };
Object.assign(A.statePolicy, { signedIn: { default: J.session.initial.signedIn, kept: true }, onboarded: { default: J.session.initial.onboarded, kept: true }, subscribed: { default: [], kept: true } });
// the app's own actions, and the keys
A.actions = { menu: { label: val(B.menu.label), does: { open: 'menu' } }, search: { label: { text: 'deck.search' }, does: { open: 'search', at: '$q' } }, account: { label: { text: 'account.open' }, does: { open: 'account' } } };
for (const s of J.shortcuts) { const i = s.intent; A.keys[s.keys] = i.type === 'back' ? { leave: true } : W.does({ nav: i }, c0); }
A.decks = {}; for (const d of J.decks) A.decks[d.id] = clean({ label: val(d.label), page: page(d.page, { deck: true }), statePolicy: d.statePolicy && { stack: { changes: changes(d.statePolicy.stack.reactions) } } });
A.bar = { statePolicy: map(J.navigation.statePolicy, x => plain(x)), actions: { labels: { label: { if: { path: '$bar.expanded', equals: true }, then: { text: 'drawer.close' }, else: { text: 'drawer.open' } }, does: { toggle: '$bar.expanded' } }, settings: { label: { text: 'layer.settings' }, does: { open: 'settings' } }, account: { label: { text: 'layer.account' }, does: { open: 'account' } } } };
A.pages = {}; A.layers = {};
for (const L of J.layers) { const n = layerOf(L.id), set = L.pages.set, id = p => p.id === 'home' ? n : p.id === 'library' ? 'librarySettings' : p.id;
  const ps = Object.fromEntries(set.map(p => { const key = id(p), q = page(p, { layer: n }); if (key !== p.id) { where.pages[key] = where.pages[p.id]; if (p.id !== 'library') delete where.pages[p.id]; } return [key, q]; }));
  const base = id(set.find(p => p.id === L.pages.base)), { [base]: first, ...rest } = ps; if (n === 'settings') where.keepLibrary = 1;
  A.layers[n] = clean({ label: val({ text: L.name }), page: first, statePolicy: { open: { ...plain(L.statePolicy.open), back: L.history === 'record' ? 'undoesIt' : undefined }, ...(L.statePolicy.stack ? { stack: clean({ changes: changes(L.statePolicy.stack.reactions), opensOn: L.linkTarget && '$' + L.linkTarget.deck }) } : {}) } });
  A.layers[n].statePolicy.open = clean(A.layers[n].statePolicy.open);
  for (const [k, v] of Object.entries(rest)) { A.pages[k] = v; where.pages[k].in = n; }
  where.layers[n] = { drawn: L.kind, base: L.pages.base, hidesBar: L.compact?.hidesNavWhenOpen, pageIds: set.map(p => id(p)) }; }
{ const d = J.decks.find(d => d.id === 'library'); delete where.keepLibrary; delete backend.library; page(d.page, { deck: true }); }   // its own again, after the settings page of that name
for (const [k, p] of Object.entries(J.pages)) A.pages[k] = page(p);
{ const L = A.decks.library.page, some = { not: { path: '$filters.picked', equals: 0 } };
  L.back.actions = { clearFilters: { if: some, then: { label: { text: 'filters.clear' }, does: { reset: ['$picked'] } } } };
  L.front.texts = { text: { if: { all: [{ path: '$backOpen', equals: false }, some] }, then: { text: 'filters.summary', args: { count: '$filters.picked' } } } }; }
A.pages.shelfPage.front.title = { text: 'content.count', args: { count: '$total' } };
{ const P = A.layers.settings.page, w = P.data.entries.with, A4 = {}; P.data.entries = P.data.entries.from;
  for (const k of ['playback', 'downloads', 'library', 'appearance']) A4[k] = { label: w[k + 'Title'], detail: w[k], does: { open: k === 'library' ? 'librarySettings' : k } };
  P.front.actions = A4; P.front.list = { of: '$entries' }; where.pages.settings.front.actions = Object.keys(A4); }
A.gates = Object.fromEntries(J.session.gates.map(g => { const q = page(g.page); where.pages[g.id] = where.pages[g.page.id]; delete where.pages[g.page.id]; if (g.id === 'onboarding') { where.pages.welcome = where.pages.onboarding; delete where.pages.onboarding; } return [g.id === 'onboarding' ? 'welcome' : g.id, { if: { path: '$app.' + { signIn: 'signedIn', onboarding: 'onboarded' }[g.id], equals: false }, page: q }]; }));
// an entry: a song, an album, a person … and what can be done with it
const cE = { page: 'entry', data: 'none', state: {} }, E = {}, menu = B.more.action.nav.overlay.items;
for (const b of menu) { const a = action(b, cE), s = B[b.name] && b.name !== 'playNow' && b.name.startsWith('play') ? val(B[b.name].label) : undefined; E[b.name] = maybe(a.when, clean({ label: a.it.label, short: s, does: a.it.does }), cE); }
{ const s = action({ ...B.playNow, label: { ...B.playNow.label, else: { text: 'menu.play' } } }, cE), fix = JSON.parse(JSON.stringify(s.it).replaceAll('$about', '$entry')); E.playNow.then = fix; }
for (const k of [J.decks[0], J.decks[2]].flatMap(d => d.page.front.content.rowActions)) { const b = k.kind === 'shared' ? B[k.name] : k, a = action(b, cE); E[k.name] = maybe(a.when, a.it, cE); }
A.entry = { press: { if: { path: '$entry.opens', equals: null }, then: { do: '$player.playQueue', with: { tracks: ['$entry.track'] } }, else: { open: '$entry' } }, actions: E };
where.menu = { leaves: ['request', 'keep', 'playTop', 'subscribe'] };
// the player
const body = J.layers[0].pages.set[0].body, by = n => body.find(b => b.name === n), cP = { page: 'player', data: 'entries' }, pl = (b, n) => { const a = action(b, cP); return maybe(a.when, a.it, cP); };
const spoken = { path: '$player.current.spoken', equals: true };
A.player = {
  statePolicy: { speed: { default: '$app.speed' }, shuffle: { default: false }, repeat: { default: 'off' }, sleep: { default: 'off' } },
  actions: { playPause: pl(B.playPause), next: pl(B.next), previous: pl(by('previous')), rewind: pl(by('back')), forward: pl(B.forward) }
};
A.notice = { ms: J.messages.ms, withActionMs: J.messages.withButtonMs };
A.splash = J.launch;
A.pageStatePolicy = Object.fromEntries([...Object.entries(J.statePolicies.back).map(([k, v]) => [PAGE_STATE['back.' + k], plain(v)]), ['scroll', plain(J.statePolicies.front.scroll)], ['findOpened', plain(J.statePolicies.find.opened)], ['findClosed', plain(J.statePolicies.find.closed)]]);
A.types = J.dataTypes;
const asks = { suggest: ['kind'], 'content:library': ['from', 'showEveryone'], 'content:search': [], shelf: ['sort'], person: ['sort', 'when'], 'content:browse': ['f'] };
A.sources = map(J.dataHandshakes, (h, k) => asks[k] || k === 'shelf' ? { ...h, asks: { ...h.asks, ...Object.fromEntries((asks[k] || []).map(x => [x, 'string'])), ...(k === 'shelf' ? { find: 'string' } : {}) } } : h);
const fit = (v0, ind = '', w = 150) => { const v = JSON.parse(JSON.stringify(v0)); const f = JSON.stringify(v, null, 1).replace(/\n\s*/g, ' '); if (!v || typeof v !== 'object' || ind.length + f.length < w) return f; const q = ind + '  ', e = Array.isArray(v) ? v.map(x => fit(x, q)) : Object.entries(v).map(([k, x]) => JSON.stringify(k) + ': ' + fit(x, q)); return Array.isArray(v) ? `[\n${e.map(x => q + x).join(',\n')}\n${ind}]` : `{\n${e.map(x => q + x).join(',\n')}\n${ind}}`; };
writeFileSync(new URL('app.json', import.meta.url), fit(A) + '\n'); writeFileSync(new URL('backend.json', import.meta.url), fit(backend) + '\n'); writeFileSync(new URL('where.json', import.meta.url), fit(where) + '\n');
console.log('app.json', JSON.stringify(A).length, 'today', JSON.stringify(J).length, 'where', JSON.stringify(where).length, 'lines', fit(A).split('\n').length);
