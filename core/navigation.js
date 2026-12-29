// Backdrop Nav — MODEL (implementation of api/api.d.ts)
// Pure: no DOM, no animation state. createModel(config, device, data) → Model
// `data` = { get(dataSource, params) → ContentData } (only needed by queries that resolve items)

import { filledConfig } from './buttons.js';
export const CONTRACT_VERSION = '18.0.0';
// ICU MessageFormat subset: {name}, {name, plural, =0 {…} one {…} other {…}} with #, {name, select, a {…} other {…}}
export function formatMessage(msg, args = {}, locale = 'en') {
  let out = '', i = 0;
  while (i < msg.length) {
    if (msg[i] !== '{') { out += msg[i++]; continue; }
    let d = 0, j = i; for (; j < msg.length; j++) { if (msg[j] === '{') d++; else if (msg[j] === '}' && --d === 0) break; }
    if (j >= msg.length) throw new Error('unbalanced message: ' + msg);
    const body = msg.slice(i + 1, j); i = j + 1;
    const m = body.match(/^\s*(\w+)\s*(?:,\s*(number)\s*|,\s*(plural|select)\s*,([\s\S]*))?$/);
    if (!m) throw new Error('bad placeholder {' + body + '}');
    const v = args[m[1]];
    const [, , number, kind, rest] = m;
    if (number) { out += v == null ? '' : new Intl.NumberFormat(locale).format(+v); continue; }
    if (!kind) { out += v == null ? '' : String(v); continue; }
    const cases = {}; let k = 0;
    while (k < rest.length) {
      const mm = rest.slice(k).match(/^\s*(=?[\w-]+)\s*\{/); if (!mm) { if (rest.slice(k).trim()) throw new Error('bad case in ' + body); break; }
      let dd = 0, st = k + mm[0].length - 1, e = st; for (; e < rest.length; e++) { if (rest[e] === '{') dd++; else if (rest[e] === '}' && --dd === 0) break; }
      cases[mm[1]] = rest.slice(st + 1, e); k = e + 1;
    }
    if (!('other' in cases)) throw new Error('no other case in ' + body);
    const pick = kind === 'plural' ? (cases['=' + v] ?? cases[new Intl.PluralRules(locale).select(+v)] ?? cases.other) : (cases[v] ?? cases.other);
    out += formatMessage(kind === 'plural' ? pick.replace(/#/g, new Intl.NumberFormat(locale).format(+v)) : pick, args, locale);
  }
  return out;
}
export const DERIVED_IDS = ['deckName', 'pageTitle', 'contentSummary', 'total', 'count', 'summary', 'scrolled', 'changed', 'filters'];
export const PARAM_TYPES = ['choice', 'choices', 'text', 'flag', 'number', 'date'];
// node keys of the contract tree (core/contracts.js), also how a focus command names what to focus: a deck page's, an
// overlay's, what a slot holds (slotKey) and a button under it (buttonKey)
export const deckPageKey = (deck, page) => 'deck:' + deck + '.page:' + page;
export const overlayKey = id => 'overlay:' + id;
export const slotKey = (at, slot) => at + '.' + slot;
export const buttonKey = (at, name) => at + ':' + name;
export const INTENT_TYPES = ['open', 'openLayerPage', 'back', 'up', 'switchDeck', 'reselectDeck', 'setParams', 'toggleParam', 'resetParams', 'applyParams', 'discardParams', 'editParam', 'setExpanded', 'toggleExpanded', 'scroll', 'toggleNavigation', 'openLayer', 'closeLayer', 'focus', 'setDevice', 'retry', 'setPrefs', 'openOverlay', 'closeOverlay', 'session', 'navigateUrl', 'restore', 'launched', 'openFind', 'closeFind', 'openMore', 'closeMore', 'toggleMark', 'setFollow'];
const major = v => parseInt(String(v || '0').split('.')[0], 10);
export function compatible(v) { return major(v) === major(CONTRACT_VERSION); }

const BASE_SWITCH_CHILDREN = ['deckSwitch', 'layerOpen'];
// what a reaction waits for, a lifecycle event or an intent: its type, and every other field it names ('paramChange' without
// a name: any param's)
const heard = (on, ev) => Object.entries(on).every(([k, v]) => k === 'type' ? v === ev.type || (v === 'baseSwitch' && BASE_SWITCH_CHILDREN.includes(ev.type)) : v === ev[k]);
// does a policy react to it
const reacts = (policy, ev) => !!policy && (policy.reactions || []).some(r => heard(r.on, ev));
// a back layer going from revealed to concealed, however it came about, is an event of its page
const concealing = (before, after) => before.back && before.back.expanded && !after.back.expanded ? applyEvent(after, { type: 'conceal' }) : after;
const SCROLL_THRESHOLD = 4;   // px of movement one way that counts as scrolling that way
const clone = v => v == null ? v : JSON.parse(JSON.stringify(v));
const readPath = (o, path) => path.split('.').reduce((x, k) => x == null ? x : x[k], o);

// ── page state from policy ─────────────────────────────────
export function newPageState(cfg) {
  // a field policy → its initial value; a group of policies (front.find) → a group of values
  const P = cfg.statePolicy, init = p => 'reactions' in p ? (p.scope ? {} : clone(p.default)) : Object.fromEntries(Object.entries(p).map(([k, x]) => [k, init(x)])), params = {};
  for (const k in P.params || {}) params[k] = init(P.params[k]);
  if (cfg.kind === 'appBar') return { config: cfg, params, scroll: init(P.scroll), ...(cfg.sheet && P.sheet ? { sheet: { expanded: !!P.sheet.expanded.default } } : {}), ...(P.find ? { find: init(P.find) } : {}) };
  const st = { config: cfg, params, back: {}, front: {} };
  for (const L of ['back', 'front']) for (const f in P[L]) st[L][f] = init(P[L][f]);
  return st;
}
function policyOf(ps, path) {           // path: 'back.expanded' | 'scroll' …
  return readPath(ps.config.statePolicy, path);
}
export function getField(ps, path) {
  const p = policyOf(ps, path), v = readPath(ps, path);
  if (!p.scope) return v;
  const k = readPath(ps, p.scope);
  return v && k in v ? v[k] : p.default;
}
function setIn(obj, path, val) {
  const [h, ...rest] = path.split('.');
  return { ...obj, [h]: rest.length ? setIn(obj[h], rest.join('.'), val) : val };
}
export function setField(ps, path, val) {
  const p = policyOf(ps, path);
  return setIn(ps, path, p.scope ? { ...readPath(ps, path), [readPath(ps, p.scope)]: val } : val);
}
// a lifecycle event or an intent: the page's fields that react to it change, resets ('default': every scope) before the
// rest; skip: paths that just changed (a param never reacts to its own change)
function applyEvent(ps, ev, skip) {
  const fields = [], before = ps;
  const walk = (node, prefix) => { for (const k in node) { const p = node[k], path = prefix ? prefix + '.' + k : k; if (p && 'reactions' in p) fields.push([path, p]); else if (p && typeof p === 'object') walk(p, path); } };
  walk(ps.config.statePolicy, '');
  const due = fields.filter(([path]) => !(skip && skip.has(path))).flatMap(([path, p]) => p.reactions.filter(r => heard(r.on, ev)).map(r => [path, p, r.set]));
  for (const [path, p, set] of due) if (set === 'default') ps = setIn(ps, path, p.scope ? {} : clone(p.default));
  for (const [path, , set] of due) if (set !== 'default') ps = setField(ps, path, set === 'toggle' ? !getField(ps, path) : set && typeof set === 'object' && 'use' in set ? ev[set.use] : clone(set));
  return concealing(before, ps);
}

// ── helpers on state ───────────────────────────────────────
const underIndex = stack => { for (let i = stack.length - 1; i >= 0; i--) if (stack[i].page.config.kind === 'backdrop') return i; return 0; };
const topOf = stack => stack[stack.length - 1];
const contentOf = cfg => cfg.kind === 'backdrop' ? cfg.front.content : cfg.content || null;
// group key of a value (§F GroupConfig)
// a back layer's param-control rows: controls, then panel
// a page of a layer's fixed set, by its id
export const layerPage = (L, id) => L.pages.set.find(p => p.id === id);
export const backRows = B => [...(B.controls || []), ...(B.panel || [])];
// every control with a More in these rows, and in their Mores (a More may hold controls with their own)
export function moreControls(rows, depth = 0) {
  if (depth > 8) return [];
  return (rows || []).flatMap(r => r.controls || []).filter(x => x.more).flatMap(x => [x, ...moreControls(x.more.rows, depth + 1)]);
}

export function groupKey(v, key) {
  if (v == null || v === '') return '#';
  if (key === 'decade') { const y = parseInt(v, 10); return Number.isFinite(y) ? Math.floor(y / 10) * 10 + 's' : '#'; }
  if (key === 'initial') { const c = String(v).trim().charAt(0).toLocaleUpperCase(); return /\p{L}/u.test(c) ? c : '#'; }
  return String(v);
}
// how a player queue relates to a list of tracks (or track ids)
function queueRelation(player, of) {
  const q = player ? player.getState().queue : [];
  if (!q.length) return 'empty';
  const ids = (Array.isArray(of) ? of : []).map(t => t && typeof t === 'object' ? t.id : t);
  return ids.length && ids.every(id => q.some(t => t.id === id)) ? 'contains' : 'absent';
}

export function createModel(config, device, data, player, sizes = {}) {   // sizes: Layout.sizes(the wide look): { railWidth, sideSheetWidth, placeholders } (design through composition)
  if (!compatible(config.contractVersion)) throw new Error('incompatible config contractVersion ' + config.contractVersion + ' (model ' + CONTRACT_VERSION + ')');
  config = filledConfig(config);
  const deckCfg = id => config.decks.find(d => d.id === id);
  const layerCfg = id => config.layers.find(l => l.id === id);
  const deckState = d => ({ stack: [{ page: newPageState(d.page), openedFrom: null }] });
  const layerState = L => ({ open: L.statePolicy.open.default, stack: [{ page: newPageState(layerPage(L, L.pages.base)), openedFrom: null }] });

  const DEFAULT_PREFS = Object.fromEntries(Object.entries(config.prefs).map(([k, S]) => [k, S.default]));
  // the values of a setPrefs its specs allow
  const allowed = (S, v) => S.type === 'flag' ? typeof v === 'boolean'
    : S.type === 'number' ? Number.isFinite(v) && (S.min == null || v >= S.min) && (S.max == null || v <= S.max) && (!S.step || Math.abs((v - (S.min || 0)) / S.step - Math.round((v - (S.min || 0)) / S.step)) < 1e-6)
    : (S.options || []).some(o => o.value === v);
  const withPrefs = (s, prefs) => ({ ...s, prefs: { ...s.prefs, ...Object.fromEntries(Object.entries(prefs || {}).filter(([k, v]) => config.prefs[k] && allowed(config.prefs[k], v))) } });
  const DEFAULT_SESSION = { signedIn: true, onboarded: true, permissions: {} };
  let state = {
    launch: config.launch ? 'starting' : 'ready',
    device: { ...device },
    prefs: { ...DEFAULT_PREFS },
    session: { ...DEFAULT_SESSION, ...(config.session && config.session.initial || {}) },
    overlays: [],
    focusReturns: [],
    activeDeck: config.startDeck,
    focus: config.startDeck,
    decks: Object.fromEntries(config.decks.map(d => [d.id, deckState(d)])),
    layers: Object.fromEntries(config.layers.map(L => [L.id, layerState(L)])),
    history: [],
    navigation: Object.fromEntries(Object.entries(config.navigation.statePolicy).map(([k, p]) => [k, clone(p.default)])),
    marks: {}
  };

  // ── params ───────────────────────────────────────────────
  function paramValue(page, name) {
    if (!(page && page.config.statePolicy.params && page.config.statePolicy.params[name])) return undefined;
    const S = (page.config.params || {})[name], set = getField(page, 'params.' + name), v = set == null && S && S.defaultPref ? state.prefs[S.defaultPref] : set;
    // a chosen option that is not offered now counts as the default
    const gone = S && Array.isArray(S.options) && S.options.some(o => o.value === v && o.when && !query.condition(state, config, o.when, page));
    return gone ? paramDefault(page, name) : v;
  }
  const paramDefault = (page, name) => {
    const d = page.config.statePolicy.params[name].default, S = (page.config.params || {})[name];
    return d == null && S && S.defaultPref ? state.prefs[S.defaultPref] : d;
  };
  // what a control shows: the pending value ('onApply' params), else the applied one
  function shownValue(page, name) { return page && page.pending && name in page.pending ? page.pending[name] : paramValue(page, name); }
  const waits = (page, name) => ((page.config.params || {})[name] || {}).apply === 'onApply';
  const withPending = (pg, pending) => { const { pending: _, ...o } = pg; return Object.keys(pending).length ? { ...o, pending } : o; };
  function sourceList(src, page) {
    if (Array.isArray(src)) return src;
    if (src && src.dataSource && data) { const p = {}; for (const k in src.params || {}) p[k] = resolveValue(src.params[k], page); return (data.get(src.dataSource, p).items) || []; }
    return [];
  }
  function optionValues(page, name) { const S = page.config.params && page.config.params[name]; return S && S.options ? sourceList(S.options, page).map(o => o.value) : null; }
  // a pushFirst param off its default (back returns it to the default)
  function pushedParam(page) {
    const P = (page && page.config.params) || {};
    return Object.keys(P).find(k => P[k].history === 'pushFirst' && JSON.stringify(paramValue(page, k)) !== JSON.stringify(paramDefault(page, k))) || null;
  }
  // ── queries ──────────────────────────────────────────────
  const query = {
    supports(s, c, intent) {
      if (!intent || !INTENT_TYPES.includes(intent.type)) return false;
      const t = intent.target || {};
      if ((intent.deck || t.deck) && !deckCfg(intent.deck || t.deck)) return false;
      const lid = intent.layer || t.layer;
      if (lid && !layerCfg(lid)) return false;
      if (intent.type === 'openLayerPage' && !(lid && layerPage(layerCfg(lid), intent.page))) return false;
      if ((intent.type === 'openLayer' || intent.type === 'closeLayer') && !lid) return false;
      if ((intent.type === 'switchDeck' || intent.type === 'reselectDeck') && !intent.deck) return false;
      if (intent.type === 'open' && !(intent.item && intent.item.opens)) return false;
      return true;
    },
    layoutClass: (s, c) => s.device.width < c.breakpoints.compactMax ? 'compact' : 'wide',
    sideMode(s, c, layer) {
      const L = c.layers.find(l => l.id === layer);
      if (query.layoutClass(s, c) === 'compact' || !L || L.kind !== 'sheet') return null;
      if (s.device.width - (sizes.railWidth || 0) - (sizes.sideSheetWidth || 0) >= c.breakpoints.minContent) return 'beside';
      return s.device.touch ? 'modal' : 'auto';
    },
    currentPage(s) {
      const f = s.focus;
      if (s.layers[f] && s.layers[f].open) return topOf(s.layers[f].stack).page;
      return topOf(s.decks[s.activeDeck].stack).page;
    },
    underPage(s) { const st = s.decks[s.activeDeck].stack; return st[underIndex(st)].page; },
    visibleItems(page, content) { return (content && content.items) || []; },   // the data source applies the params
    presentation(page, cc = contentOf(page.config)) {
      if (!cc) return { key: 'default' };
      const all = cc.presentations || [], held = all.find(p => p.when && query.condition(state, config, p.when, page));
      if (held) return held;
      const P = all.filter(p => !p.when), key = cc.view ? paramValue(page, cc.view) : 'default';
      return P.find(p => p.key === key) || P[0] || { key: 'default' };
    },
    contentParams(page, cc = contentOf(page.config)) {
      const out = {}, P = page.config.params || {};
      for (const x of (cc && cc.params) || []) out[x.name] = resolveValue(x.value, page);   // e.g. { name: 'id', value: { bind: '$opener.id' } }
      for (const k in P) if (P[k].data !== false) out[k] = paramValue(page, k);
      return out;
    },
    navVisible(s, c) {
      if (query.layoutClass(s, c) === 'wide') return true;
      return !c.layers.some(L => s.layers[L.id].open && L.kind === 'sheet' && L.compact.hidesNavWhenOpen);
    },
    historyMode(s, c, L) { return typeof L.history === 'string' ? L.history : L.history[query.layoutClass(s, c)]; },
    backAction(s, c) {
      if (s.overlays.some(o => o.spec.blocking)) return 'closeOverlay';
      if (c.layers.some(L => L.kind === 'drawer' && s.layers[L.id].open)) return 'closeDrawer';   // drawers are transient: back closes them first (also on pointer)
      if (!(s.layers[s.focus] && s.layers[s.focus].open) && topOf(s.decks[s.activeDeck].stack).page.config.kind === 'backdrop' && (query.underPage(s).back.openMore || []).length) return 'closeMore';   // so is an open More
      if (!s.device.touch) return lastValidRecord(s) >= 0 ? 'undoRecord' : 'exit';
      if (findOpened(s)) return 'closeFind';
      const f = s.focus;
      if (s.layers[f] && s.layers[f].open) { const lt = topOf(s.layers[f].stack).page; return lt.sheet && lt.sheet.expanded ? 'collapseSheet' : s.layers[f].stack.length > 1 ? 'popLayer' : 'closeLayer'; }
      const st = s.decks[s.activeDeck].stack, top = topOf(st).page, u = query.underPage(s);
      if (top.sheet && top.sheet.expanded) return 'collapseSheet';
      if (top.config.kind === 'backdrop' && u.back.expanded && !u.config.statePolicy.back.expanded.default) return 'collapse';
      if (top.config.kind === 'backdrop' && pushedParam(u)) return 'resetParam';
      if (st.length > 1) return 'pop';
      if (s.activeDeck !== c.startDeck) return 'startDeck';
      return 'exit';
    },
    historyEntries(s, c) {
      if (!s.device.touch) return s.history.slice();
      const out = [], st = s.decks[s.activeDeck].stack, u = query.underPage(s);
      if (s.activeDeck !== c.startDeck) out.push({ kind: 'deckSwitch', from: c.startDeck, to: s.activeDeck });
      st.slice(1).forEach(() => out.push({ kind: 'push', deck: s.activeDeck }));
      if (topOf(st).page.config.kind === 'backdrop' && u.back.expanded && !u.config.statePolicy.back.expanded.default) out.push({ kind: 'expand', deck: s.activeDeck });
      if (topOf(st).page.config.kind === 'backdrop' && pushedParam(u)) out.push({ kind: 'param', deck: s.activeDeck, param: pushedParam(u), page: u.config.id });
      c.layers.forEach(L => { const ls = s.layers[L.id]; if (!ls.open) return; out.push({ kind: 'layerOpen', layer: L.id }); ls.stack.slice(1).forEach(() => out.push({ kind: 'layerPush', layer: L.id })); });
      s.overlays.filter(o => o.spec.blocking && o.spec.history !== 'ignore').forEach(o => out.push({ kind: 'overlay', id: o.spec.id }));
      return out;
    },
    gate(s, c) {
      const gates = (c.session && c.session.gates) || [];
      const hit = gates.find(g => g.when === 'signedOut' ? !s.session.signedIn
        : g.when === 'onboardingPending' ? s.session.signedIn && !s.session.onboarded
        : g.when && g.when.permissionMissing ? s.session.permissions[g.when.permissionMissing] !== 'granted' : false);
      return hit ? hit.id : null;
    },
    // the destination (§11): a gate, else an open recorded layer, else the active deck's stack; params of its top page as a query
    url(s, c) {
      const R = c.routes; if (!R) return '/';
      const g = query.gate(s, c);
      if (g && R.gate && R.gate[g]) return R.base + R.gate[g];
      const L = c.layers.find(L => s.layers[L.id].open && query.historyMode(s, c, L) === 'record' && R.layer && R.layer[L.id]);
      let u, st;
      if (L) { st = s.layers[L.id].stack; u = R.base + R.layer[L.id] + st.slice(1).map(e => '/' + slug(layerKey(L, e.page.config.id))).join(''); }
      else { st = s.decks[s.activeDeck].stack; u = R.base + R.deck[s.activeDeck] + st.slice(1).map((e, k) => '/' + slug(lastSegment(e.page.config.id, st[k].page.config.id))).join(''); }
      return u + ((R.params || 'none') === 'top' ? paramQuery(topOf(st).page) : '');
    },
    snapshot(s, c) {
      const P = c.persist || { stacks: 'all', pageFields: [], layers: 'none' };
      const decks = {};
      Object.keys(s.decks).forEach(id => {
        if (P.stacks === 'none' || (P.stacks === 'activeDeck' && id !== s.activeDeck)) return;
        decks[id] = { pages: s.decks[id].stack.map(e => ({ id: e.page.config.id, fields: Object.fromEntries(P.pageFields.filter(p => readPath(e.page, p) !== undefined).map(p => [p, clone(readPath(e.page, p))])) })) };
      });
      const layers = {};
      if (P.layers !== 'none') c.layers.forEach(L => { if (P.layers === 'all' || query.historyMode(s, c, L) === 'record') layers[L.id] = s.layers[L.id].open ? s.layers[L.id].stack.map(e => e.page.config.id) : []; });
      return { version: 1, contractVersion: CONTRACT_VERSION, activeDeck: s.activeDeck, decks, layers, prefs: { ...s.prefs }, marks: { ...s.marks }, navigation: { ...s.navigation } };
    },
    intentForShortcut(s, c, keys) {
      const sc = (c.shortcuts || []).find(x => x.keys === keys && (x.when !== 'pointer' || !s.device.touch));
      return sc ? sc.intent : null;
    }
  };
  function currentSurface(s) {
    const top = s.overlays.length ? s.overlays[s.overlays.length - 1] : null;
    if (top && top.spec.blocking) return { kind: 'overlay', id: top.spec.id };
    if (s.layers[s.focus] && s.layers[s.focus].open) return { kind: 'layer', layer: s.focus };
    const st = s.decks[s.activeDeck].stack;
    return topOf(st).page.config.kind === 'appBar' ? { kind: 'appBarPage', deck: s.activeDeck } : { kind: 'frontLayer', deck: s.activeDeck };
  }
  const sameSurface = (x, y) => JSON.stringify(x) === JSON.stringify(y);
  // ── what a dispatch reports: the state changes the reducer makes, each with the intent that did it, and platform commands
  let cause = null;   // the intent being dispatched
  const changed = (ev, field, id, from, to, details) => ev.push({ changed: field, id, from, to, by: cause, ...(details ? { details } : {}) });
  const stackChanged = (ev, kind, id, from, to, page, openedFrom) => changed(ev, kind + '.stack', id, from, to, { page, openedFrom });
  const layerToggled = (ev, id, open) => changed(ev, 'layer.open', id, !open, open);
  // leaving an app-bar page with the deck: which kind it was, and the item it was opened from
  const deckSwitched = (ev, from, to) => { const left = topOf(state.decks[from].stack); changed(ev, 'app.activeDeck', null, from, to, left.page.config.kind === 'appBar' ? { page: 'appBar', openedFrom: left.openedFrom } : undefined); };
  const revealed = (ev, page, expanded) => changed(ev, 'backLayer.expanded', page.config.id, !expanded, expanded);
  const sheetRevealed = (ev, page, expanded) => changed(ev, 'pageSheet.expanded', page.config.id, !expanded, expanded);
  const headerHid = (ev, page, hidden) => changed(ev, 'backLayer.headerHidden', page.config.id, !hidden, hidden);
  // the fields of a page a reaction may move that something on screen follows
  function pageChanged(ev, before, after) {
    if (before.back && before.back.expanded !== after.back.expanded) revealed(ev, after, after.back.expanded);
    if (before.sheet && before.sheet.expanded !== after.sheet.expanded) sheetRevealed(ev, after, after.sheet.expanded);
  }
  function restoreFocus(s, opened, ev) {
    let k = s.focusReturns.length - 1;
    while (k >= 0 && !sameSurface(s.focusReturns[k].opened, opened)) k--;
    if (k < 0) return s;
    const r = s.focusReturns[k];
    ev.push({ command: 'focus', surface: r.surface, element: r.element });
    // what was opened from a layer now closed returns to where that layer returned
    const on = x => r.opened.kind === 'layer' && sameSurface(x.surface, r.opened) ? { ...x, surface: r.surface, element: r.element } : x;
    return { ...s, focusReturns: s.focusReturns.filter((_, j) => j !== k).map(on) };
  }
  // '$player' paths: the player state plus its current track
  // '$content' paths: the page's content items, all their tracks (item.track / item.tracks) and their number
  const contentView = page => {
    const cc = page && contentOf(page.config); if (!cc || !data) return undefined;
    const items = query.visibleItems(page, data.get(cc.dataSource, query.contentParams(page)));
    return { items, total: items.length, empty: data.get(cc.dataSource, query.contentParams(page)).status === 'ready' && !items.length, tracks: items.flatMap(i => i.track ? [i.track] : Array.isArray(i.tracks) ? i.tracks : []) };
  };
  const playerView = () => { if (!player) return undefined; const p = player.getState(); return { ...p, current: player.current() }; };
  // ── component references (config → design system) ─────
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  // what opened a page, as it is now where the data source can say (DataSource.item), else as it was opened
  // the item as the backend has it now. One drawing asks for it again and again: looked up once until the turn is over
  let asked = null;
  const itemNow = id => {
    if (!asked) { asked = new Map(); queueMicrotask(() => { asked = null; }); }
    if (!asked.has(id)) asked.set(id, data && data.item && data.item(id));
    return asked.get(id);
  };
  const openerNow = page => page.opener && (itemNow(page.opener.id) || page.opener);
  function pageValue(page, path, scope) {
    if (path && path[0] === '$') { const [h, ...rest] = path.slice(1).split('.'); const v = scope && h in scope ? scope[h] : h === 'opener' && page ? openerNow(page) : h === 'player' ? playerView() : h === 'marks' ? state.marks : h === 'prefs' ? state.prefs : h === 'navigation' ? state.navigation : h === 'content' ? contentView(page) : undefined; return rest.length ? readPath(v, rest.join('.')) : v; }
    if (!page) return undefined;
    if (path.startsWith('pending.')) return shownValue(page, path.slice(8));   // a param's pending value, else its applied one
    if (path.startsWith('params.') && (page.config.statePolicy.params || {})[path.slice(7)]) return paramValue(page, path.slice(7));
    const p = readPath(page.config.statePolicy, path);
    return p && typeof p === 'object' && 'reactions' in p ? getField(page, path) : readPath(page, path);
  }
  // a PropValue → a plain value (bind, derived, text, if); scope: repeat elements
  function resolveValue(v, page, scope, s = state, c = config) {
    const val = x => resolveValue(x, page, scope, s, c);
    return v === null || typeof v !== 'object' || Array.isArray(v) ? v
      : 'bind' in v ? pageValue(page, v.bind, scope)
      : 'derived' in v ? query.derived(s, c, v.derived, page, v.of)
      : 'text' in v ? query.text(s, c, { text: v.text, args: Object.fromEntries(Object.entries(v.args || {}).map(([k, x]) => [k, val(x)])) })
      : 'if' in v ? val(query.condition(s, c, v.if, page, scope) ? v.then : v.else) : v;
  }
  const deepResolve = (x, page, scope) => x === null || typeof x !== 'object' ? x : Array.isArray(x) ? x.map(y => deepResolve(y, page, scope)) : 'bind' in x && Object.keys(x).length === 1 ? pageValue(page, x.bind, scope) : Object.fromEntries(Object.entries(x).map(([k, y]) => [k, deepResolve(y, page, scope)]));
  Object.assign(query, {
    // 18.0: a config value (PropValue / Actions with binds) → plain, for contracts (core/contracts.js); scope: { item } etc.
    value(s, c, v, page, scope) { return resolveValue(v, page, scope, s, c); },
    resolved(x, page, scope) { return deepResolve(x, page, scope); },
    playerView() { return playerView(); },
    derived(s, c, id, page, of) {
      const v = of ? pageValue(page, of) : undefined;
      switch (id) {
        case 'deckName': return query.value(s, c, deckCfg(s.activeDeck).label, page);
        case 'pageTitle': { const t = page && page.config.title; return typeof t === 'string' ? t : t && t.text ? query.text(s, c, t) : ''; }
        case 'total': {
          if (!page || !data) return 0;
          const cc = contentOf(page.config); if (!cc) return 0;
          return query.visibleItems(page, data.get(cc.dataSource, query.contentParams(page))).length;
        }
        case 'scrolled': {
          if (!page) return false;
          return (page.config.kind === 'appBar' ? getField(page, 'scroll') : getField(page, 'front.scroll')) > 0;
        }
        case 'changed': {
          const name = of && of.startsWith('params.') ? of.slice(7) : null, pol = name && page && (page.config.statePolicy.params || {})[name];
          return !!pol && !same(pageValue(page, 'pending.' + name), pol.default);
        }
        case 'filters': return Object.entries((page && page.config.params) || {}).filter(([k, P]) => P.filter && !same(paramValue(page, k), paramDefault(page, k))).length;
        case 'count': return Array.isArray(v) ? v.length : v == null || v === '' || v === false ? 0 : 1;
        case 'summary': {
          const name = of && of.startsWith('params.') ? of.slice(7) : null, opts = name && page ? query.paramOptions(s, c, page, name) : [];
          const label = x => { const o = opts.find(o => o.value === x); return o ? o.label : String(x); };
          return v == null ? '' : Array.isArray(v) ? v.map(label).join(', ') : typeof v === 'string' && opts.length ? label(v) : String(v);
        }
        case 'contentSummary': {
          if (!page) return '';
          if (page.config.kind === 'appBar') return query.derived(s, c, 'pageTitle', page);
          const F = page.config.front;
          const d = data ? data.get(F.content.dataSource, query.contentParams(page)) : null;
          return query.text(s, c, { text: 'content.count', args: { count: query.visibleItems(page, d).length } });
        }
      }
      return undefined;
    },
    condition(s, c, k, page, scope) {
      if (!k) return true;
      if ('not' in k) return !query.condition(s, c, k.not, page, scope);
      if ('all' in k) return k.all.every(x => query.condition(s, c, x, page, scope));
      if ('any' in k) return k.any.some(x => query.condition(s, c, x, page, scope));
      if ('env' in k) {
        if (k.env === 'sheet') {
          const S = c.layers.find(L => L.kind === 'sheet'), open = !!(S && s.layers[S.id].open && query.layoutClass(s, c) === 'wide');
          return same(!open ? 'none' : query.sideMode(s, c, S.id) === 'beside' ? 'beside' : 'over', k.equals);
        }
        return same(k.env === 'layout' ? query.layoutClass(s, c) : k.env === 'touch' ? s.device.touch : k.env === 'dir' ? query.dir(s, c) : undefined, k.equals);
      }
      if ('layer' in k && 'open' in k) return !!(s.layers[k.layer] && s.layers[k.layer].open) === !!k.open;
      if ('derived' in k) return same(query.derived(s, c, k.derived, page, k.of), deepResolve(k.equals, page, scope));
      if ('player' in k) {
        if (!player) return false;
        const p = player.getState();
        if (k.player === 'queue') return queueRelation(player, k.of ? pageValue(page, k.of, scope) : []) === k.equals;
        return same(p[k.player], k.equals);
      }
      if ('path' in k && 'includes' in k) { const v = pageValue(page, k.path, scope), x = deepResolve(k.includes, page, scope); return Array.isArray(v) && v.some(y => same(y, x)); }
      if ('path' in k) return k.equals === null ? pageValue(page, k.path, scope) == null : same(pageValue(page, k.path, scope), deepResolve(k.equals, page, scope));   // a field not there is null
      return false;
    },
    paramOptions(s, c, page, name) {
      const S = page && page.config.params && page.config.params[name]; if (!S || !S.options) return [];
      return sourceList(S.options, page).filter(o => !o.when || query.condition(s, c, o.when, page)).map(o => ({ value: o.value, label: typeof o.label === 'object' && o.label ? query.text(s, c, o.label) : o.label == null ? o.value : o.label }));
    },
    paramTarget(s, intent) { return paramTargetLoc(s, intent).page; },
    groups(s, c, page, items, cc) {
      const P = query.presentation(page, cc), G = (P.groups || []).find(g => !g.when || query.condition(s, c, g.when, page));
      if (!G) return [{ key: '', items: items.slice() }];
      const out = [];
      const worded = v => v && typeof v === 'object' && v.text ? query.text(s, c, v) : v;   // a group may be worded by the app (TextRef)
      for (const it of items) { const k = groupKey(worded(pageValue(page, G.by, { item: it })), G.key), last = out[out.length - 1]; if (last && last.key === k) last.items.push(it); else out.push({ key: k, items: [it] }); }
      return out;
    },
    text(s, c, ref) {
      const id = typeof ref === 'string' ? ref : ref.text, args = (ref && ref.args) || {}, T = c.texts || {}, loc = s.prefs.locale, def = c.locales ? c.locales.default : loc;
      const msg = (T[loc] && T[loc][id]) ?? (T[def] && T[def][id]);
      return msg == null ? id : formatMessage(msg, args, loc);
    },
    dir(s, c) { const L = c.locales && c.locales.supported.find(l => l.id === s.prefs.locale); return (L && L.dir) || 'ltr'; },
    contentView(page, d, c, offline) {
      const pc = page.config, cc = pc.kind === 'backdrop' ? pc.front.content : pc.content;
      const items = d && d.items ? query.visibleItems(page, d) : [];
      if (!d || d.status === 'loading') return { state: 'loading', showItems: false, placeholders: sizes.placeholders || 0, banner: false, retry: false };
      if (d.status === 'error') {
        if (offline && items.length) return { state: 'offlineStale', showItems: true, placeholders: 0, banner: true, retry: true };
        if (offline) return { state: 'offline', showItems: false, placeholders: 0, banner: false, retry: false };
        return { state: 'error', showItems: false, placeholders: 0, banner: false, retry: d.error ? d.error.retryable : true };
      }
      if (offline && d.stale) return { state: items.length ? 'offlineStale' : 'empty', showItems: items.length > 0, placeholders: 0, banner: true, retry: true };   // saved items the filters all hide: the ordinary empty state
      if (!items.length) return { state: 'empty', showItems: false, placeholders: 0, banner: false, retry: false };
      return { state: 'ready', showItems: true, placeholders: 0, banner: false, retry: false };
    },
    focusOrder(s, c) {
      const top = s.overlays.length ? s.overlays[s.overlays.length - 1] : null;
      if (top && top.spec.blocking) return [{ kind: 'overlay', id: top.spec.id }];
      const cover = c.layers.find(L => covering(s, c, L));
      if (cover) return [{ kind: 'layer', layer: cover.id }];
      const d = s.activeDeck, st = s.decks[d].stack, order = [{ kind: 'nav' }];
      if (topOf(st).page.config.kind === 'appBar') order.push({ kind: 'appBarPage', deck: d });
      else order.push({ kind: 'backLayer', deck: d }, { kind: 'frontLayer', deck: d });
      c.layers.forEach(L => { if (s.layers[L.id].open) order.push({ kind: 'layer', layer: L.id }); });
      return order;
    },
    // what is covered, so takes no input. page: the decks' page and the navigation · sheet: the sheet layer · layers: the
    // other layers. A gate's page, the splash and a blocking overlay cover all three; a covering drawer or fullscreen layer the
    // first two; a covering sheet layer the page
    covered(s, c) {
      const layers = !!query.gate(s, c) || s.launch === 'starting' && !!c.launch || s.overlays.some(o => o.spec.blocking);
      const sheet = layers || c.layers.some(L => L.kind !== 'sheet' && covering(s, c, L));
      return { page: sheet || c.layers.some(L => covering(s, c, L)), sheet, layers };
    }
  });
  // an open layer covers what is under it, unless it is a side sheet the content stays usable
  // beside (beside, and auto: it is over the content only until the pointer leaves it)
  function covering(s, c, L) {
    const wide = query.layoutClass(s, c) === 'wide';
    return s.layers[L.id].open && !(wide && L.kind === 'sheet' && query.sideMode(s, c, L.id) !== 'modal');
  }
  // URL (§11): lowercase slugs, '-' for spaces in segments and option values; the top page's url params as ?name=value&…
  const enc = encodeURIComponent, dec = x => { try { return decodeURIComponent(x); } catch (e) { return x; } };
  // slug: lowercase; every run of characters other than letters, digits and '.' becomes one '-' (trimmed); non-ASCII letters percent-encoded
  const slug = x => enc(String(x).toLowerCase().replace(/[^\p{L}\p{N}.]+/gu, '-').replace(/^-+|-+$/g, ''));
  const DATE = /^\d{4}-\d{2}-\d{2}$/;
  function encParam(S, v, page, name) {
    if (S.type === 'choice') return slug(v);
    if (S.type === 'choices') { const o = optionValues(page, name) || []; return [...v].sort((a, b) => o.indexOf(a) - o.indexOf(b)).map(slug).join(','); }
    if (S.type === 'text') return enc(String(v).toLowerCase()).replace(/%20/g, '+');
    if (S.type === 'flag') return v ? '1' : '0';
    if (S.range && Array.isArray(v)) return v.map(x => enc(String(x))).join('..');
    return enc(String(v));
  }
  function decParam(S, raw, page, name) {
    const o = optionValues(page, name), okNum = x => Number.isFinite(x) && (S.min == null || x >= S.min) && (S.max == null || x <= S.max);
    const pick = r => { const k = dec(r).toLowerCase(); return o ? o.find(v => dec(slug(v)) === k) : dec(r); };   // options match by slug, case-insensitive
    const one = r => S.type === 'number' ? (r.trim() !== '' && okNum(+r) ? +r : undefined) : S.type === 'date' ? (DATE.test(dec(r)) || (S.range && r === '') ? dec(r) : undefined) : dec(r);
    switch (S.type) {
      case 'choice': return pick(raw);
      case 'choices': { const v = raw ? raw.split(',').map(pick) : []; return v.every(x => x !== undefined) ? v : undefined; }
      case 'text': return dec(raw.replace(/\+/g, ' ')).toLowerCase();
      case 'flag': return raw === '1' ? true : raw === '0' ? false : undefined;
      default: {
        if (!S.range) return one(raw);
        const p = raw.split('..'); if (p.length !== 2) return undefined;
        const a = one(p[0]), b = one(p[1]); return a === undefined || b === undefined || (a > b && b !== '') ? undefined : [a, b];
      }
    }
  }
  function paramQuery(page) {
    const P = (page && page.config.params) || {}, out = [];
    for (const k in P) { if (!P[k].url) continue; const v = paramValue(page, k); if (JSON.stringify(v) === JSON.stringify(paramDefault(page, k))) continue; out.push(enc(k) + '=' + encParam(P[k], v, page, k)); }
    return out.length ? '?' + out.join('&') : '';
  }
  function applyQuery(page, qs) {
    const P = (page && page.config.params) || {}; if (!qs) return page;
    for (const x of qs.split('&').filter(Boolean)) {
      const j = x.indexOf('='), raw = j < 0 ? '' : x.slice(j + 1), want = dec(j < 0 ? x : x.slice(0, j)).toLowerCase();
      const k = Object.keys(P).find(n => n.toLowerCase() === want); if (!k || !P[k].url) continue;
      const v = decParam(P[k], raw, page, k); if (v !== undefined) page = setField(page, 'params.' + k, v);
    }
    return page;
  }
  // a layer page's part of the url: a page of the set by its id, an opened one by its item's
  const layerKey = (L, pageId) => layerPage(L, pageId) ? pageId : lastSegment(pageId, L.id);
  // page id = parentId + '/' + itemId  →  itemId
  function lastSegment(id, parentId) { return id.slice(parentId.length + 1); }
  // resolve a child config of parentCfg by item id (searches every content param set, e.g. all tabs)
  function resolveChild(parentCfg, itemId, opener) {
    const pc = contentOf(parentCfg); if (!pc) return null; const ds = pc.dataSource;
    const fresh = { ...newPageState(parentCfg), opener }, base = query.contentParams(fresh), P = parentCfg.params || {}, variants = [base];
    for (const k in P) if (P[k].type === 'choice' && P[k].data !== false) (optionValues(fresh, k) || []).forEach(v => variants.push({ ...base, [k]: v }));
    for (const params of variants) {
      const items = (data && data.get(ds, params).items) || [];
      const it = items.find(i => (i.id === itemId || dec(slug(i.id)) === dec(itemId).toLowerCase()) && i.opens && i.opens.kind !== 'layerPage');
      if (it) { const cfg = childConfig(parentCfg, it); if (cfg) return { cfg, item: it }; }
    }
    return null;
  }
  // segs: item ids or their slugs, one per level below the base
  function stackFromSegs(baseCfg, segs) {
    const out = [{ page: newPageState(baseCfg), openedFrom: null }];
    let parent = baseCfg, parentOpener;
    for (const sg of segs) {
      const hit = resolveChild(parent, sg, parentOpener);
      if (!hit) break;
      const { cfg, item } = hit;
      out.push({ page: pageFor(cfg, item), openedFrom: item.id });
      if (cfg.kind === 'appBar') break;
      parent = cfg; parentOpener = item;
    }
    return out;
  }

  function lastValidRecord(s) {
    for (let k = s.history.length - 1; k >= 0; k--) {
      const r = s.history[k];
      if (r.kind === 'push' && s.decks[r.deck].stack.length < 2) continue;
      if (r.kind === 'layerOpen' && !s.layers[r.layer].open) continue;
      if (r.kind === 'layerPush' && s.layers[r.layer].stack.length < 2) continue;
      if (r.kind === 'param') { const st = s.decks[r.deck].stack, u = st[underIndex(st)].page; if (r.deck !== s.activeDeck || u.config.id !== r.page || pushedParam(u) !== r.param) continue; }
      return k;
    }
    return -1;
  }

  // ── state transforms ─────────────────────────────────────
  const patchDeck = (s, id, fn) => ({ ...s, decks: { ...s.decks, [id]: fn(s.decks[id]) } });
  const patchLayer = (s, id, fn) => ({ ...s, layers: { ...s.layers, [id]: fn(s.layers[id]) } });
  const patchUnder = (s, fn, deck = s.activeDeck) => patchDeck(s, deck, d => {
    const stack = d.stack.slice(), i = underIndex(stack);
    stack[i] = { ...stack[i], page: fn(stack[i].page) };
    return { ...d, stack };
  });
  const patchTop = (s, fn) => {
    const f = s.focus;
    if (s.layers[f] && s.layers[f].open) return patchLayer(s, f, l => { const st = l.stack.slice(); st[st.length - 1] = { ...topOf(st), page: fn(topOf(st).page) }; return { ...l, stack: st }; });
    return patchDeck(s, s.activeDeck, d => { const st = d.stack.slice(); st[st.length - 1] = { ...topOf(st), page: fn(topOf(st).page) }; return { ...d, stack: st }; });
  };
  const record = (s, r) => s.device.touch ? s : { ...s, history: [...s.history, r] };
  const dropLast = (s, pred) => { const h = s.history.slice(); for (let k = h.length - 1; k >= 0; k--) if (pred(h[k])) { h.splice(k, 1); break; } return { ...s, history: h }; };
  const popDeck = (s, id) => patchDeck(s, id, d => {
    const stack = d.stack.slice(0, -1), i = underIndex(stack);
    stack[i] = { ...stack[i], page: applyEvent(stack[i].page, { type: 'return' }) };
    return { ...d, stack };
  });
  const enterDeck = (s, id) => {
    const D = deckCfg(id);
    if (reacts(D.statePolicy && D.statePolicy.stack, { type: 'deckSwitch' })) return patchDeck(s, id, () => deckState(D));
    return patchUnder(s, p => applyEvent(p, { type: 'deckSwitch' }), id);
  };
  // a page template opened by an item: id = parent id + '/' + item id; { from: 'item' } titles read the item's field
  const childConfig = (parentCfg, item) => {
    const T = (config.pages || {})[item.opens.template]; if (!T) return null;
    const own = T.title && T.title.from === 'item' ? item[T.title.field || 'title'] ?? item.id : null;
    const t = own == null ? T.title : own.text ? own : String(own);
    return { ...T, id: parentCfg.id + '/' + item.id, title: t };
  };
  const pageFor = (cfg, item) => ({ ...newPageState(cfg), opener: item, template: item.opens.template });   // template: composition's page exceptions name it
  const isOver = (s, L) => query.layoutClass(s, config) === 'compact' || query.sideMode(s, config, L.id) !== 'beside';

  function closeLayerState(s, id, fromHistory) {
    const L = layerCfg(id);
    let hist = s.history;
    if (!fromHistory && query.historyMode(s, config, L) === 'record') {
      let k = hist.length - 1; while (k >= 0 && !(hist[k].kind === 'layerOpen' && hist[k].layer === id)) k--;
      if (k >= 0) hist = hist.filter((r, j) => j < k || (j > k && r.layer !== id));
    }
    return { ...patchLayer(s, id, l => ({ ...l, open: false })), focus: s.activeDeck, history: hist };
  }
  const closeLayerWithFocus = (s, id, fromHistory, ev) => restoreFocus(closeLayerState(s, id, fromHistory), { kind: 'layer', layer: id }, ev);
  // opening a layer: its stack back at its base page where the stack's policy says so, the focus on it, to return to where
  // it was
  function openLayer(s, L, sentBy, ev) {
    if (s.layers[L.id].open) return s;
    const reset = reacts(L.statePolicy.stack, { type: 'layerOpen' });
    const from = currentSurface(s);
    s = patchLayer(s, L.id, l => ({ open: true, stack: reset ? layerState(L).stack : l.stack }));
    s = { ...s, focus: L.id, focusReturns: [...s.focusReturns, { opened: { kind: 'layer', layer: L.id }, surface: from, element: sentBy || null }] };
    if (query.historyMode(s, config, L) === 'record') s = record(s, { kind: 'layerOpen', layer: L.id });
    layerToggled(ev, L.id, true);
    return s;
  }
  let scrollRun = 0;   // how far the content has been scrolled since it last turned
  // the navigation's own fields, and each layer's open policy, hear an event or an intent: they become what its reaction sets
  function navigationReactions(s, e, ev) {
    Object.entries(config.navigation.statePolicy).forEach(([k, p]) => {
      const due = p.reactions.filter(r => heard(r.on, e)); if (!due.length) return;
      const was = s.navigation[k], set = (due.find(r => r.set !== 'default') || due[0]).set;
      const now = set === 'default' ? clone(p.default) : set === 'toggle' ? !was : set && typeof set === 'object' ? e[set.use] : set;
      if (now === was) return;
      s = { ...s, navigation: { ...s.navigation, [k]: now } };
      changed(ev, 'navigation.' + k, null, was, now);
    });
    return s;
  }
  function openReactions(s, e, ev) {
    s = navigationReactions(s, e, ev);
    config.layers.forEach(L => {
      const p = L.statePolicy.open;
      const due = p.reactions.filter(r => heard(r.on, e) && (!r.side || r.side === query.sideMode(s, config, L.id)));
      if (!due.length) return;
      const was = s.layers[L.id].open, r = due.find(x => x.set !== 'default') || due[0], set = r.set;
      const open = set === 'default' ? p.default : set === 'toggle' ? !was : set && typeof set === 'object' ? e[set.use] : set;
      if (open && !was) s = openLayer(s, L, e.sentBy, ev);
      else if (!open && was) {
        const at = s.focus, held = at !== L.id && s.layers[at] && s.layers[at].open;   // another layer took over: the focus stays on it
        s = closeLayerWithFocus(s, L.id, false, held ? [] : ev); if (held) s = { ...s, focus: at };
        layerToggled(ev, L.id, false);
      }
    });
    return s;
  }
  // a stack whose policy reacts to an intent goes back to its base page (deckSwitch and layerOpen are heard as the deck is
  // entered and the layer opened)
  function stackReactions(s, intent, ev) {
    const reset = (kind, id, was, fresh, pushed) => {
      s = patch(kind, id, fresh);
      s = { ...s, history: s.history.filter(r => !(r.kind === pushed && (r.deck === id || r.layer === id))) };
      if (was.length > 1) stackChanged(ev, kind, id, was.length, 1, topOf(was).page.config.kind, was[1].openedFrom);
    };
    const patch = (kind, id, fresh) => kind === 'deck' ? patchDeck(s, id, () => fresh) : patchLayer(s, id, l => ({ ...l, stack: fresh.stack }));
    config.decks.forEach(D => { if (reacts(D.statePolicy.stack, intent)) reset('deck', D.id, s.decks[D.id].stack, deckState(D), 'push'); });
    config.layers.forEach(L => { if (reacts(L.statePolicy.stack, intent)) reset('layer', L.id, s.layers[L.id].stack, layerState(L), 'layerPush'); });
    return s;
  }

  // the page a params intent applies to, and how to patch it in place
  function findPage(s, id) {
    const where = [{ st: s.decks[s.activeDeck].stack, patch: (s2, k, fn) => patchDeck(s2, s2.activeDeck, d => { const st = d.stack.slice(); st[k] = { ...st[k], page: fn(st[k].page) }; return { ...d, stack: st }; }) }];
    config.layers.forEach(L => { if (s.layers[L.id].open) where.push({ st: s.layers[L.id].stack, patch: (s2, k, fn) => patchLayer(s2, L.id, l => { const st = l.stack.slice(); st[k] = { ...st[k], page: fn(st[k].page) }; return { ...l, stack: st }; }) }); });
    for (const w of where) for (let k = w.st.length - 1; k >= 0; k--) if (w.st[k].page.config.id === id) return { page: w.st[k].page, patch: fn => w.patch(s, k, fn) };
    return { page: null };
  }
  function paramTargetLoc(s, intent) {
    if (intent.page) return findPage(s, intent.page);
    const names = intent.type === 'setParams' ? Object.keys(intent.values || {}) : intent.type === 'toggleParam' ? [intent.name] : intent.names || [];
    const declares = p => { const P = p.config.params || {}; return names.length ? names.every(k => P[k]) : Object.keys(P).length > 0; };
    const cur = query.currentPage(s);
    if (declares(cur)) return { page: cur, patch: fn => patchTop(s, fn) };
    const u = query.underPage(s);
    return declares(u) ? { page: u, patch: fn => patchUnder(s, fn) } : { page: null };
  }
  let pushNext = false;   // set when a pushFirst param leaves its default (the URL change pushes)
  // set params on a page: only declared, changed values; then policy reactions (resets, on), history, events
  // a range is applied from low to high ('' is an open end)
  const ordered = (S, v) => S && S.range && Array.isArray(v) && v[0] !== '' && v[1] !== '' && v[0] > v[1] ? [v[1], v[0]] : v;
  function changeParams(s, loc, vals, ev, fromBack) {
    const P = loc.page, D = P.config.params || {};
    vals = Object.fromEntries(Object.entries(vals || {}).map(([k, v]) => [k, ordered(D[k], v)]));
    const moved = Object.keys(vals || {}).filter(k => D[k] && JSON.stringify(paramValue(P, k)) !== JSON.stringify(vals[k]));
    if (!moved.length) {   // picked again (e.g. the active tab): only policy reactions on paramReselect
      const same = Object.keys(vals || {}).filter(k => D[k]); if (!same.length || fromBack) return s;
      let np = P; same.forEach(k => { np = applyEvent(np, { type: 'paramReselect', name: k }); });
      if (np === P) return s;
      s = loc.patch(() => np);
      pageChanged(ev, P, np);
      return s;
    }
    let np = P; moved.forEach(k => { np = setField(np, 'params.' + k, clone(vals[k])); });
    const skip = new Set(moved.map(k => 'params.' + k));
    moved.forEach(k => { np = applyEvent(np, { type: 'paramChange', name: k }, skip); });
    // a waiting value belongs to the scope it was set in: it goes when that scope's param moves
    const stays = Object.entries(np.pending || {}).filter(([k]) => !skip.has((np.config.statePolicy.params[k] || {}).scope));
    if (stays.length < Object.keys(np.pending || {}).length) np = withPending(np, Object.fromEntries(stays));
    s = loc.patch(() => np);
    const opens = !!(P.sheet && !P.sheet.expanded && np.sheet.expanded);   // its content was not showing: it has no motion of its own
    moved.forEach(k => {
      const S = D[k], was = paramValue(P, k), def = paramDefault(P, k);
      if (!fromBack && S.history === 'pushFirst' && JSON.stringify(was) === JSON.stringify(def)) { pushNext = true; if (P.config.kind === 'backdrop') s = record(s, { kind: 'param', deck: s.activeDeck, param: k, page: P.config.id }); }
      let direction = 0;
      if (S.type === 'choice' && S.axis) { const o = optionValues(P, k) || []; direction = Math.sign(o.indexOf(vals[k]) - o.indexOf(was)); }
      changed(ev, 'page.params', P.config.id, was, vals[k], { name: k, motion: opens ? 'default' : S.motion || 'default', direction, ...(P.back && !P.back.expanded && np.back.expanded ? { reveals: true } : {}) });
    });
    pageChanged(ev, P, np);
    if (P.back && np.back && !!P.back.headerHidden !== !!np.back.headerHidden) headerHid(ev, np, !!np.back.headerHidden);
    return s;
  }

  // ── reactions to intents: after its own change, the pages an intent concerns hear it: the page it names, else the current
  // page (a named layer's top page), and for a back layer's intent the page under it too (expanding: only when the current
  // page has no sheet, which would be what expands)
  function hear(s, intent, ev) {
    s = stackReactions(s, intent, ev);
    if (intent.type !== 'focus') s = openReactions(s, intent, ev);   // focus is heard before it moves
    const panel = intent.type === 'scroll' && intent.surface === 'panel';
    if (panel && !query.underPage(s).back.expanded) return s;   // a concealed panel doesn't scroll
    const heardAs = intent.type === 'scroll' ? { ...intent, top: Math.max(0, +intent.top || 0) } : intent;
    const under = st => ({ page: query.underPage(st), patch: fn => patchUnder(st, fn) });
    const current = st => ({ page: query.currentPage(st), patch: fn => patchTop(st, fn) });
    const layer = st => ({ page: topOf(st.layers[intent.layer].stack).page, patch: fn => patchLayer(st, intent.layer, l => ({ ...l, stack: [...l.stack.slice(0, -1), { ...topOf(l.stack), page: fn(topOf(l.stack).page) }] })) });
    const cur = query.currentPage(s), expands = intent.type === 'toggleExpanded' || intent.type === 'setExpanded';
    const reachesUnder = (panel || intent.type === 'openMore' || intent.type === 'closeMore' || expands && !cur.sheet) && cur !== query.underPage(s);
    const locs = intent.page ? [st => findPage(st, intent.page)]
      : intent.layer ? [layer]
      : [current, ...(reachesUnder ? [under] : [])];
    for (const loc of locs) {
      const { page: before, patch } = loc(s); if (!before) continue;
      let after = applyEvent(before, heardAs);
      if (JSON.stringify(after) === JSON.stringify(before)) continue;
      if (after.back && after.back.expanded && !before.back.expanded && after.back.headerHidden) after = setField(after, 'back.headerHidden', false);   // revealing shows the header
      s = patch(() => after);
      if (before.back && !!before.back.headerHidden !== !!after.back.headerHidden) headerHid(ev, after, !!after.back.headerHidden);
      pageChanged(ev, before, after);
    }
    return s;
  }

  // the current page's find box, opened or holding text (not merely shown by scrolling): a back closes it
  function findOpened(s) {
    const page = query.currentPage(s), app = page.config.kind === 'appBar';
    const F = app ? page.find : page.front.find, item = (app ? page.config : page.config.front).header.items.find(x => x.kind === 'find');
    return !!(item && F && (F.opened || String(paramValue(page, item.param) || '')));
  }

  // what a dismissing back closes, as the intent that closes it (the find box: 'closeFind'): the topmost blocking overlay,
  // a drawer, an open More, an opened find box, an expanded sheet, a layer (its opened page first). null: nothing is open
  function dismissal(s) {
    const over = s.overlays.filter(o => o.spec.blocking).pop(); if (over) return { type: 'closeOverlay', id: over.spec.id };
    const drawer = config.layers.find(L => L.kind === 'drawer' && s.layers[L.id].open); if (drawer) return { type: 'closeLayer', layer: drawer.id };
    const layer = s.layers[s.focus] && s.layers[s.focus].open ? s.layers[s.focus] : null;
    const page = query.currentPage(s);
    if (!layer && page.config.kind !== 'appBar' && (query.underPage(s).back.openMore || []).length) return { type: 'closeMore' };
    if (findOpened(s)) return 'closeFind';
    if (page.sheet && page.sheet.expanded) return { type: 'setExpanded', expanded: false };
    if (!layer) return null;
    return layer.stack.length > 1 ? { type: 'up', target: { layer: s.focus } } : { type: 'closeLayer', layer: s.focus };
  }

  // the keyboard goes to the control of a param on a deck's own page (in the back layer's header, or its rows)
  // → the state in which its page has heard that it is being edited: what follows from that is part of the same change
  function focusParam(s, deck, name, ev) {
    const page = config.decks.find(d => d.id === deck).page, back = slotKey(deckPageKey(deck, page.id), 'back');
    const inHeader = page.back.header.items.find(x => x.kind === 'paramControl' && x.bind === name);
    const to = element => {
      ev.push({ command: 'focus', surface: { kind: 'backLayer', deck }, element });
      return patchDeck(s, deck, d => ({ ...d, stack: [{ ...d.stack[0], page: applyEvent(d.stack[0].page, { type: 'editParam', name, editing: true }) }, ...d.stack.slice(1)] }));
    };
    if (inHeader) return to(slotKey(back, 'header') + '.items:' + inHeader.name);
    for (const group of ['controls', 'panel']) for (const [j, row] of (page.back[group] || []).entries()) {
      const i = row.controls.findIndex(x => x.bind === name);
      if (i >= 0) return to(slotKey(back, group) + ':' + j + '.controls:' + i);
    }
    return s;
  }

  // ── reducer ──────────────────────────────────────────────
  function reduce(s, intent) {
    const ev = [];
    switch (intent.type) {
      case 'open': {
        const { item, origin } = intent;
        if (!item || !item.opens) break;
        if (item.opens.kind === 'layerPage') return reduce(s, { type: 'openLayerPage', layer: origin.layer, page: item.opens.page });
        const L = origin.layer ? layerCfg(origin.layer) : null;
        const target = (L ? L.linkTarget : deckCfg(origin.deck).linkTarget) || 'activeDeck';
        const deck = target === 'activeDeck' ? s.activeDeck : target.deck;
        const parent = L ? deckCfg(deck).page : query.underPage(s).config;
        const cfg = childConfig(parent, item); if (!cfg) break;
        const prev = s.activeDeck;
        s = patchDeck(s, deck, d => ({ ...d, stack: [...d.stack, { page: pageFor(cfg, item), openedFrom: L ? null : item.id }] }));
        s = { ...s, activeDeck: deck, focus: deck };
        if (L && isOver(s, L)) { s = patchLayer(s, L.id, l => ({ ...l, open: false })); layerToggled(ev, L.id, false); }
        s = record(s, { kind: 'push', deck, prevDeck: prev });
        if (prev !== deck) deckSwitched(ev, prev, deck);
        const depth = s.decks[deck].stack.length;
        stackChanged(ev, 'deck', deck, depth - 1, depth, cfg.kind, L ? null : item.id);
        break;
      }
      case 'openLayerPage': {
        const L = layerCfg(intent.layer);
        s = patchLayer(s, L.id, l => ({ ...l, stack: [...l.stack, { page: newPageState(layerPage(L, intent.page)), openedFrom: null }] }));
        if (query.historyMode(s, config, L) === 'record') s = record(s, { kind: 'layerPush', layer: L.id });
        const depth = s.layers[L.id].stack.length;
        stackChanged(ev, 'layer', L.id, depth - 1, depth, layerPage(L, intent.page).kind, null);
        break;
      }
      case 'back': {
        if (intent.dismiss) {   // only what is open closes (Escape); a pointer device's history does the rest
          const d = dismissal(s);
          if (d === 'closeFind') return reduce(s, { type: 'closeFind' });
          if (!d && s.device.touch) break;
          if (d) return reduce(s, { type: d.type, ...d });
        }
        const a = query.backAction(s, config);
        if (a === 'exit') { ev.push({ command: 'exit' }); break; }
        if (a === 'closeFind') return reduce(s, { type: 'closeFind' });
        if (a === 'closeOverlay') { const k = s.overlays.map(o => o.spec.blocking).lastIndexOf(true); const id = s.overlays[k].spec.id; s = { ...s, overlays: s.overlays.filter((_, j) => j !== k) }; changed(ev, 'app.overlays', id, s.overlays.length + 1, s.overlays.length); s = restoreFocus(s, { kind: 'overlay', id }, ev); break; }
        if (a === 'undoRecord') {
          const k = lastValidRecord(s), r = s.history[k];
          s = { ...s, history: s.history.slice(0, k) };
          if (r.kind === 'push') {
            const entry = topOf(s.decks[r.deck].stack);
            s = popDeck(s, r.deck);
            if (r.prevDeck !== r.deck) { s = { ...s, activeDeck: r.prevDeck, focus: r.prevDeck }; deckSwitched(ev, r.deck, r.prevDeck); }
            const depth = s.decks[r.deck].stack.length;
            stackChanged(ev, 'deck', r.deck, depth + 1, depth, entry.page.config.kind, entry.openedFrom);
          } else if (r.kind === 'deckSwitch') {
            s = { ...enterDeck(s, r.from), activeDeck: r.from, focus: r.from };
            deckSwitched(ev, r.to, r.from);
          } else if (r.kind === 'layerOpen') {
            s = closeLayerWithFocus(s, r.layer, true, ev); layerToggled(ev, r.layer, false);
          } else if (r.kind === 'param') {
            const u = query.underPage(s);
            s = changeParams(s, { page: u, patch: fn => patchUnder(s, fn, r.deck) }, { [r.param]: clone(paramDefault(u, r.param)) }, ev, true);
          } else if (r.kind === 'layerPush') {
            const kind = topOf(s.layers[r.layer].stack).page.config.kind;
            s = patchLayer(s, r.layer, l => ({ ...l, stack: l.stack.slice(0, -1) }));
            const depth = s.layers[r.layer].stack.length;
            stackChanged(ev, 'layer', r.layer, depth + 1, depth, kind, null);
          }
          break;
        }
        if (a === 'popLayer') { const kind = topOf(s.layers[s.focus].stack).page.config.kind; s = patchLayer(s, s.focus, l => ({ ...l, stack: l.stack.slice(0, -1) })); const depth = s.layers[s.focus].stack.length; stackChanged(ev, 'layer', s.focus, depth + 1, depth, kind, null); break; }
        if (a === 'closeDrawer') { const L = config.layers.find(L => L.kind === 'drawer' && s.layers[L.id].open); s = closeLayerWithFocus(s, L.id, false, ev); layerToggled(ev, L.id, false); break; }
        if (a === 'closeLayer') { const id = s.focus; s = closeLayerWithFocus(s, id, false, ev); layerToggled(ev, id, false); break; }
        if (a === 'resetParam') { const u = query.underPage(s), k = pushedParam(u); s = changeParams(s, { page: u, patch: fn => patchUnder(s, fn) }, { [k]: clone(paramDefault(u, k)) }, ev, true); s = dropLast(s, r => r.kind === 'param' && r.param === k); break; }
        if (a === 'collapseSheet') { s = patchTop(s, p => ({ ...p, sheet: { expanded: false } })); sheetRevealed(ev, query.currentPage(s), false); break; }
        if (a === 'closeMore') return reduce(s, { type: 'closeMore' });
        if (a === 'collapse') { s = patchUnder(s, p => concealing(p, { ...p, back: { ...p.back, expanded: false } })); revealed(ev, query.underPage(s), false); break; }
        if (a === 'pop') { const entry = topOf(s.decks[s.activeDeck].stack); s = popDeck(s, s.activeDeck); const depth = s.decks[s.activeDeck].stack.length; stackChanged(ev, 'deck', s.activeDeck, depth + 1, depth, entry.page.config.kind, entry.openedFrom); break; }
        if (a === 'startDeck') { const from = s.activeDeck; s = { ...enterDeck(s, config.startDeck), activeDeck: config.startDeck, focus: config.startDeck }; deckSwitched(ev, from, config.startDeck); break; }
        break;
      }
      case 'up': {              // in-app back arrow: pop that stack, drop its matching record
        const t = intent.target || (s.layers[s.focus] && s.layers[s.focus].open ? { layer: s.focus } : { deck: s.activeDeck });
        if (t.layer) {
          if (s.layers[t.layer].stack.length < 2) break;
          const kind = topOf(s.layers[t.layer].stack).page.config.kind;
          s = patchLayer(s, t.layer, l => ({ ...l, stack: l.stack.slice(0, -1) }));
          s = dropLast(s, r => r.kind === 'layerPush' && r.layer === t.layer);
          const depth = s.layers[t.layer].stack.length;
          stackChanged(ev, 'layer', t.layer, depth + 1, depth, kind, null);
        } else {
          const d = t.deck, tp = topOf(s.decks[d].stack).page;
          if (tp.config.kind === 'backdrop' && (tp.back.openMore || []).length) return reduce(s, { type: 'closeMore', page: tp.config.id });   // an open More closes before the page
          if (s.decks[d].stack.length < 2) break;
          const entry = topOf(s.decks[d].stack);
          s = dropLast(popDeck(s, d), r => r.kind === 'push' && r.deck === d);
          const depth = s.decks[d].stack.length;
          stackChanged(ev, 'deck', d, depth + 1, depth, entry.page.config.kind, entry.openedFrom);
        }
        break;
      }
      case 'switchDeck': {
        const from = s.activeDeck, to = intent.deck;
        if (from === to) break;
        s = { ...enterDeck(s, to), activeDeck: to, focus: to };
        s = openReactions(s, { type: 'deckSwitch' }, ev);
        s = { ...s, focus: to };
        s = record(s, { kind: 'deckSwitch', from, to });
        deckSwitched(ev, from, to);
        if (intent.focus) s = focusParam(s, to, intent.focus, ev);
        break;
      }
      case 'reselectDeck': {
        const id = intent.deck;
        if (intent.focus) s = focusParam(s, id, intent.focus, ev);
        const st = s.decks[id].stack;
        if (st.length < 2) {
          const before = st[0].page, after = applyEvent(before, { type: 'reselect' });
          s = patchDeck(s, id, d => ({ ...d, stack: [{ ...d.stack[0], page: after }] }));
          pageChanged(ev, before, after);
          break;
        }
        const leaving = topOf(st);
        s = patchDeck(s, id, d => ({ ...d, stack: [{ ...d.stack[0], page: applyEvent(d.stack[0].page, { type: 'return' }) }] }));
        s = { ...s, history: s.history.filter(r => !(r.kind === 'push' && r.deck === id)) };
        stackChanged(ev, 'deck', id, st.length, 1, leaving.page.config.kind, st[1].openedFrom);
        break;
      }
      case 'setParams': case 'toggleParam': case 'resetParams': {
        const loc = paramTargetLoc(s, intent); if (!loc.page) break;
        const P = loc.page, D = P.config.params || {};
        let vals;
        if (intent.type === 'setParams') vals = intent.values;
        else if (intent.type === 'toggleParam') { const cur = shownValue(P, intent.name) || []; vals = { [intent.name]: cur.includes(intent.option) ? cur.filter(x => x !== intent.option) : [...cur, intent.option] }; }
        else vals = Object.fromEntries((intent.names || Object.keys(D)).filter(k => D[k]).map(k => [k, clone(paramDefault(P, k))]));
        // an 'onApply' param's new value waits in pending (unless the intent applies it, it is a reset, or it empties a text);
        // an applied value replaces any pending one of the same param
        const emptied = k => vals[k] === '' && P.config.params[k].type === 'text';
        const held = intent.type !== 'resetParams' && !intent.apply ? Object.keys(vals || {}).filter(k => D[k] && waits(P, k) && !emptied(k)) : [];
        const pending = { ...(P.pending || {}) };
        Object.keys(vals || {}).forEach(k => { if (held.includes(k)) pending[k] = clone(vals[k]); else delete pending[k]; });
        if (JSON.stringify(pending) !== JSON.stringify(P.pending || {})) {
          let np = withPending(P, pending);
          held.forEach(k => { np = applyEvent(np, { type: 'paramPending', name: k }); });
          s = loc.patch(() => np);
          pageChanged(ev, P, np);
        }
        vals = Object.fromEntries(Object.entries(vals || {}).filter(([k]) => !held.includes(k)));
        if (Object.keys(vals).length) s = changeParams(s, paramTargetLoc(s, intent), vals, ev, false);
        break;
      }
      case 'applyParams': case 'discardParams': {
        const loc = paramTargetLoc(s, intent); if (!loc.page || !loc.page.pending) break;
        const P = loc.page, names = (intent.names || Object.keys(P.pending)).filter(k => k in P.pending);
        if (!names.length) break;
        const vals = Object.fromEntries(names.map(k => [k, P.pending[k]]));
        s = loc.patch(pg => withPending(pg, Object.fromEntries(Object.entries(P.pending).filter(([k]) => !names.includes(k)))));
        if (intent.type === 'applyParams') s = changeParams(s, paramTargetLoc(s, { ...intent, names }), vals, ev, false);
        break;
      }
      case 'setExpanded': {
        const cp = query.currentPage(s);
        if (cp.sheet) { if (cp.sheet.expanded !== intent.expanded) { s = patchTop(s, p => ({ ...p, sheet: { expanded: intent.expanded } })); sheetRevealed(ev, cp, intent.expanded); } break; }
        const u = query.underPage(s);
        if (intent.expanded && u.back.headerHidden) { s = patchUnder(s, p => ({ ...p, back: { ...p.back, headerHidden: false } })); headerHid(ev, u, false); }
        s = patchUnder(s, p => concealing(p, { ...p, back: { ...p.back, expanded: intent.expanded } }));
        changed(ev, 'backLayer.expanded', u.config.id, u.back.expanded, intent.expanded);
        break;
      }
      case 'openMore': case 'closeMore': {   // a control's More (BackLayerState.openMore): opening reveals the back layer
        const loc = intent.page ? findPage(s, intent.page) : { page: query.underPage(s), patch: fn => patchUnder(s, fn) };
        const P = loc.page; if (!P || P.config.kind !== 'backdrop') break;
        const open = P.back.openMore || [];
        if (intent.type === 'closeMore') {
          if (!open.length) break;
          const left = open.slice(0, -1);
          s = loc.patch(p => ({ ...p, back: { ...p.back, openMore: left } }));
          changed(ev, 'backLayer.openMore', P.config.id, open, left, { name: open[open.length - 1] });
          s = restoreFocus(s, { kind: 'backLayer', deck: s.activeDeck }, ev);
          break;
        }
        const control = moreControls(backRows(P.config.back)).find(x => x.bind === intent.name);
        if (!control || open[open.length - 1] === intent.name) break;
        const under = P === query.underPage(s);
        if (!P.back.expanded) revealed(ev, P, true);
        const now = [...open.filter(k => k !== intent.name), intent.name];
        s = loc.patch(p => ({ ...p, back: { ...p.back, expanded: true, openMore: now } }));
        if (under) {   // focus goes to the More's close, and back to what opened it when it closes
          const on = { kind: 'backLayer', deck: s.activeDeck }, element = intent.sentBy || null;
          s = { ...s, focusReturns: [...s.focusReturns.filter(r => !(sameSurface(r.opened, on) && r.element === element)), { opened: on, surface: on, element }] };
          const more = slotKey(slotKey(deckPageKey(on.deck, P.config.id), 'back'), 'more');
          ev.push({ command: 'focus', surface: on, element: buttonKey(slotKey(more, 'close'), control.more.close.name) });
        }
        changed(ev, 'backLayer.openMore', P.config.id, open, now, { name: intent.name });
        break;
      }
      case 'setFollow': {   // a sheet's list follows its current item, until it is scrolled by hand
        const loc = findPage(s, intent.page), p = loc.page;
        if (!p || !p.sheet || !!p.sheet.away !== intent.follow) break;
        s = loc.patch(pg => ({ ...pg, sheet: { ...pg.sheet, away: !intent.follow } }));
        changed(ev, 'pageSheet.away', p.config.id, !!p.sheet.away, !intent.follow);
        break;
      }
      case 'toggleExpanded': {   // a sheet flips; a back layer does what its page's reaction to this intent says (nothing without one)
        const cp = query.currentPage(s);
        if (cp.sheet) return reduce(s, { type: 'setExpanded', expanded: !cp.sheet.expanded });
        break;
      }
      case 'openFind': case 'closeFind': {   // 18.0: the local search's open / closed state (FindState) on the page part that scrolls
        const cur = query.currentPage(s), app = cur.config.kind === 'appBar', base = app ? 'find' : 'front.find';
        const pol = app ? cur.config.statePolicy.find : cur.config.statePolicy.front.find; if (!pol) break;
        const item = (app ? cur.config.header.items : cur.config.front.header.items).find(x => x.kind === 'find');
        const patch = p => { let q = setField(setField(p, base + '.opened', intent.type === 'openFind'), base + '.closed', intent.type === 'closeFind'); if (intent.type === 'closeFind' && item) q = setField(q, 'params.' + item.param, ''); return q; };
        s = app ? patchTop(s, patch) : patchUnder(s, patch);
        break;
      }
      case 'scroll': {
        const top = +intent.top || 0;
        if (intent.surface === 'panel') break;   // the back layer's panel scrolls as its page's reaction to this intent says
        // the content moved: its page hears which way (while the back layer is concealed) and that it came back to the top
        const told = [];   // … and so does the navigation
        const moved = (p, prev) => {
          const d = top - prev, tell = type => { told.push(type); p = applyEvent(p, { type }); };
          scrollRun = Math.sign(d) === Math.sign(scrollRun) ? scrollRun + d : d;   // a slow scroll adds up
          if (!(p.back && p.back.expanded)) {
            if (top > 0 && scrollRun > SCROLL_THRESHOLD) tell('scrollDown');
            if (top > 0 && scrollRun < -SCROLL_THRESHOLD) tell('scrollUp');
          }
          if (prev > 0 && top <= 0) tell('scrollTop');
          return p;
        };
        // the deck's top page, whatever has the focus: a layer beside it can have it while the page is scrolled
        const stack = s.decks[s.activeDeck].stack, cur = topOf(stack).page;
        if (cur.config.kind === 'appBar') { const prev = getField(cur, 'scroll') || 0; s = patchDeck(s, s.activeDeck, d => ({ ...d, stack: [...stack.slice(0, -1), { ...topOf(stack), page: moved(setField(cur, 'scroll', intent.top), prev) }] })); told.forEach(type => { s = navigationReactions(s, { type }, ev); }); break; }
        const u0 = query.underPage(s), prevTop = getField(u0, 'front.scroll') || 0;
        s = patchUnder(s, p => moved(setField(p, 'front.scroll', intent.top), prevTop));
        told.forEach(type => { s = navigationReactions(s, { type }, ev); });
        const u1 = query.underPage(s);
        if (!!u0.back.headerHidden !== !!u1.back.headerHidden) headerHid(ev, u1, !!u1.back.headerHidden);
        break;
      }
      case 'toggleNavigation': break;   // what follows is in the navigation's state policy
      case 'openLayer': s = openLayer(s, layerCfg(intent.layer), intent.sentBy, ev); break;
      case 'closeLayer': {
        if (!s.layers[intent.layer].open) break;
        s = closeLayerWithFocus(s, intent.layer, false, ev);
        layerToggled(ev, intent.layer, false);
        break;
      }
      case 'focus': {
        s = openReactions(s, intent, ev);
        if (s.focus !== intent.target) s = { ...s, focus: intent.target };
        break;
      }
      case 'setDevice': s = { ...s, device: { ...intent.device } }; break;
      case 'retry': {
        // the content named by its source (the page's own when none is named), asked for again with that content's params
        // (a closed layer's page too: it is still drawn while the layer leaves)
        const drawn = [s.decks[s.activeDeck], ...config.layers.map(L => s.layers[L.id])].flatMap(x => x.stack.map(e => e.page));
        const page = intent.page ? drawn.reverse().find(p => p.config.id === intent.page) : query.currentPage(s); if (!page) break;
        const cfg = page.config, held = [cfg.front && cfg.front.content, cfg.content, cfg.sheet && cfg.sheet.content].filter(Boolean);
        const cc = intent.dataSource ? held.find(x => x.dataSource === intent.dataSource) : contentOf(cfg);
        const ref = intent.dataSource || (cc && cc.dataSource);
        if (ref) ev.push({ command: 'loadAgain', dataSource: ref, params: query.contentParams(page, cc) });
        break;
      }
      case 'setPrefs': s = withPrefs(s, intent.prefs); break;
      case 'toggleMark': {
        const set = s.marks[intent.mark] || [], next = set.includes(intent.id) ? set.filter(x => x !== intent.id) : [...set, intent.id];
        s = { ...s, marks: { ...s.marks, [intent.mark]: next } };
        changed(ev, 'app.marks', intent.mark, set.length, next.length);
        break;
      }
      case 'openOverlay': {
        if (s.overlays.some(o => o.spec.id === intent.overlay.id)) break;
        const from = currentSurface(s);
        s = { ...s, overlays: [...s.overlays, { spec: intent.overlay, sentBy: intent.sentBy || null }] };
        if (intent.overlay.blocking) {   // focus goes into it, and back to what opened it when it closes
          const opened = { kind: 'overlay', id: intent.overlay.id };
          s = { ...s, focusReturns: [...s.focusReturns, { opened, surface: from, element: intent.sentBy || null }] };
          ev.push({ command: 'focus', surface: opened, element: overlayKey(intent.overlay.id) });
        }
        changed(ev, 'app.overlays', intent.overlay.id, s.overlays.length - 1, s.overlays.length);
        if (intent.overlay.timeoutMs) ev.push({ command: 'closeAfter', id: intent.overlay.id, ms: intent.overlay.timeoutMs });
        break;
      }
      case 'closeOverlay': {
        const list = s.overlays; if (!list.length) break;
        const idx = intent.id ? list.findIndex(o => o.spec.id === intent.id) : list.length - 1;
        if (idx < 0) break;
        const id = list[idx].spec.id;
        s = { ...s, overlays: list.filter((_, k) => k !== idx) };
        changed(ev, 'app.overlays', id, list.length, s.overlays.length);
        s = restoreFocus(s, { kind: 'overlay', id }, ev);
        break;
      }
      case 'launched': if (s.launch === 'starting') { s = { ...s, launch: 'ready' }; changed(ev, 'app.launch', null, 'starting', 'ready'); } break;
      case 'session': {
        const e = intent.event, ses = { ...s.session, permissions: { ...s.session.permissions } };
        if (e.type === 'signedIn') ses.signedIn = true;
        if (e.type === 'onboarded') ses.onboarded = true;
        if (e.type === 'permission') ses.permissions[e.name] = e.status;
        if (e.type === 'signedOut') {
          ses.signedIn = false;
          s = { ...s, decks: Object.fromEntries(config.decks.map(d => [d.id, deckState(d)])), layers: Object.fromEntries(config.layers.map(L => [L.id, layerState(L)])),
                overlays: [], focusReturns: [], history: [], activeDeck: config.startDeck, focus: config.startDeck };
        }
        const was = s.session;
        s = { ...s, session: ses };
        changed(ev, 'app.session', null, was, ses);
        break;
      }
      case 'navigateUrl': {
        const R = config.routes; if (!R) break;
        const qi = intent.url.indexOf('?'), path = qi < 0 ? intent.url : intent.url.slice(0, qi), qs = qi < 0 ? '' : intent.url.slice(qi + 1);
        const segs = path.slice(R.base.length).split('/').filter(Boolean).map(x => dec(x).toLowerCase());
        const find = T => T ? Object.keys(T).find(k => T[k].toLowerCase() === segs[0]) : undefined;
        const closeRecorded = () => config.layers.forEach(L => { if (s.layers[L.id].open && query.historyMode(s, config, L) === 'record') s = patchLayer(s, L.id, l => ({ ...l, open: false })); });
        const gid = find(R.gate), lid = find(R.layer), deck = find(R.deck);
        if (gid) {   // a gate shows only while it applies; otherwise the start deck
          if (query.gate(s, config) !== gid) { closeRecorded(); s = { ...s, activeDeck: config.startDeck, focus: config.startDeck }; }
          break;
        }
        if (lid) {
          const L = layerCfg(lid), ids = L.pages.set.map(p => p.id);
          const pages = segs.slice(1).map(sg => ids.find(id => dec(slug(id)) === sg)).filter(Boolean);
          const stack = [layerState(L).stack[0], ...pages.map(p => ({ page: newPageState(layerPage(L, p)), openedFrom: null }))];
          stack[stack.length - 1] = { ...stack[stack.length - 1], page: applyQuery(stack[stack.length - 1].page, qs) };
          s = patchLayer(s, lid, () => ({ open: true, stack }));
          s = { ...s, focus: lid };
          break;
        }
        const d = deck || config.startDeck, base = deckCfg(d).page;
        const stack = stackFromSegs(base, deck ? segs.slice(1) : []);
        stack[stack.length - 1] = { ...stack[stack.length - 1], page: applyQuery(stack[stack.length - 1].page, qs) };
        closeRecorded();
        s = patchDeck(s, d, () => ({ stack }));
        s = { ...s, activeDeck: d, focus: d };
        break;
      }
      case 'restore': {
        const snap = intent.snapshot; if (!snap || snap.version !== 1 || (snap.contractVersion && !compatible(snap.contractVersion))) break;
        Object.keys(snap.decks || {}).forEach(id => {
          const D = deckCfg(id); if (!D) return;
          const pages = snap.decks[id].pages;
          let stack = stackFromSegs(D.page, pages.slice(1).map((p, k) => lastSegment(p.id, pages[k].id)));
          stack = stack.map((e, k) => {
            const f = pages[k] && pages[k].fields; if (!f) return e;
            let p = e.page; Object.keys(f).forEach(path => { p = setIn(p, path, clone(f[path])); });
            return { ...e, page: p };
          });
          s = patchDeck(s, id, () => ({ stack }));
        });
        Object.keys(snap.layers || {}).forEach(id => {
          const L = layerCfg(id), ids = snap.layers[id]; if (!L || !ids.length) return;
          s = patchLayer(s, id, () => ({ open: true, stack: ids.map(pid => ({ page: newPageState(layerPage(L, pid) || layerPage(L, L.pages.base)), openedFrom: null })) }));
        });
        if (snap.activeDeck && s.decks[snap.activeDeck]) s = { ...s, activeDeck: snap.activeDeck, focus: snap.activeDeck };
        const top = config.layers.filter(L => s.layers[L.id].open).pop();   // layers are drawn in config order
        if (top) s = { ...s, focus: top.id };
        if (snap.prefs) s = withPrefs(s, snap.prefs);
        if (snap.marks) s = { ...s, marks: { ...snap.marks } };
        if (snap.navigation) s = { ...s, navigation: { ...s.navigation, ...snap.navigation } };
        break;
      }
    }
    return { state: s, events: ev };
  }
  // what an intent makes of the state, which stays as it is: the new state and the events. Switching to the active deck is
  // reselecting it
  function outcome(intent) {
    if (intent.type === 'switchDeck' && intent.deck === state.activeDeck) intent = { ...intent, type: 'reselectDeck' };
    const before = config.routes ? query.url(state, config) : null;
    pushNext = false; cause = intent;
    const r = reduce(state, intent), next = hear(r.state, intent, r.events);
    const paramIntent = intent.type === 'setParams' || intent.type === 'toggleParam' || intent.type === 'resetParams' || intent.type === 'applyParams';
    if (config.routes && intent.type !== 'scroll') {
      const after = query.url(next, config);
      if (after !== before) r.events.push({ command: 'url', url: after, replace: intent.type === 'navigateUrl' || intent.type === 'restore' || (paramIntent && !pushNext) });
    }
    return { state: next, events: r.events };
  }
  return {
    config,
    data,
    player,
    getState: () => state,
    dispatch(intent) {
      const r = outcome(intent); state = r.state;
      return r.events;
    },
    preview: intent => outcome(intent).events,
    query
  };
}
