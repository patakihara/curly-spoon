// app.json + where.json + backend.json → today's app-config: shows that nothing was lost. where.json is what the app components say; backend.json
// is what the backend says (filters, groups). What an object always has (close, retry, apply …) is core's, and is taken from today's file.
import { readFileSync } from 'node:fs';
import * as W from './words.mjs';
const { valWas, condWas, actionWas, actionsWas, split, clean, map, isObj, changesWas, layerWas, PAGE_STATE } = W;
const json = f => JSON.parse(readFileSync(new URL(f, import.meta.url)));
export const TODAY = json('../../../app/app-config.json');
const B = TODAY.buttons, sh = (name, more = {}) => ({ kind: 'shared', name, ...clean(more) }), nameWas = Object.fromEntries(Object.entries(PAGE_STATE).map(([a, b]) => [b, a]));
let BE;
const gateWas = k => k === 'welcome' ? 'onboarding' : k;
const asked = (A, s) => Object.keys((A.sources[s] || {}).asks || {});
const withWas = (A, s, c) => { const w = s.with || {}, same = asked(A, s.from).filter(k => c.state[k] && /^(options:|suggest$)/.test(s.from) && !(k in w)); const o = { ...Object.fromEntries(same.map(k => [k, '$' + k])), ...w }; return Object.keys(o).length ? map(o, x => valWas(x, c)) : undefined; };
const optionsWas = (o, c) => typeof o === 'string' ? optionsWas({ from: o }, c) : o.from ? clean({ dataSource: o.from, params: withWas(c.app, o, c) }) : o.map(x => clean({ value: x.value, label: valWas(x.label, c), when: x.if && condWas(x.if, c) }));
const sent = (A, src, n) => asked(A, src).includes(n) || String(A.sources[src]?.path).includes('{' + n + '}');
const typeOf = (d, o) => o ? 'choice' : { string: 'text', boolean: 'flag', number: 'number' }[typeof d];
function paramWas(n, x, p, c, A, src, look) {
  return clean({ type: x.type || typeOf(p.default, x.options), ...look, range: x.range, options: x.options && optionsWas(x.options, c), min: x.min, max: x.max, step: x.step, label: valWas(x.label, c), placeholder: n === 'find' ? undefined : valWas(x.placeholder, c), description: valWas(x.description, c),
    url: p.url, history: p.back ? 'pushFirst' : undefined, apply: p.waits ? 'onApply' : undefined, filter: x.counts, defaultPref: typeof p.default === 'string' && p.default[0] === '$' ? p.default.slice(5) : undefined, data: src && !sent(A, src, n) ? false : undefined });
}
const plainWas = (p, flip) => clean({ default: flip ? !p.default : typeof p.default === 'string' && p.default[0] === '$' ? null : p.default, reactions: p.changes && changesWas(p.changes).map(r => flip && typeof r.set === 'boolean' ? { ...r, set: !r.set } : r), scope: p.per && 'params.' + p.per.slice(1) });
function detailWas(e, show, c) {
  if (isObj(e)) return { title: valWas(e.title, c), subtitle: valWas(e.subtitle, c), image: e.image };
  const at = s => valWas(e + '.' + s.slice(1), c), one = v => typeof v === 'string' && v[0] === '$' ? at(v) : isObj(v) && v.first ? { if: { player: 'status', equals: 'idle' }, then: { text: v.else }, else: at(v.first) } : isObj(v) && v.text ? valWas(c.texts[v.text], c) : v;
  const { link, ...r } = show, o = map(r, one), pl = c.page === 'player';
  if (link) o.link = { kind: 'button', name: pl ? 'aboutLink' : 'link', label: at(link.label), action: { nav: { type: 'open', item: at(link.opens) } }, ...(pl ? {} : { when: { not: { path: W.pathWas(e + '.' + link.opens.slice(1), c), equals: null } } }) };
  return o;
}
function itemsWas(w, P, c) {   // the order the app component gives → today's list
  return (w || []).flatMap(u => {
    const y = typeof u === 'string' ? { use: u } : u, n = y.use, nm = y.name || n, when = y.if && condWas(y.if, c);
    if (n === 'logo') return { kind: 'logo', name: 'logo', label: { text: 'app.name' } };
    if (n.startsWith('leave.')) { const k = n.slice(6); if (c.layer && c.base) return { kind: 'button', name: k, label: { text: { up: 'action.back', close: 'action.close', collapse: 'player.close' }[k] }, action: { nav: { type: 'closeLayer', layer: layerWas(c.layer) } } }; return sh(k); }
    if (n === '$about.menu') return sh('more');
    if (n === '$app.menu') return sh('menu', { when }); if (n === '$app.account') return when ? { ...actionWas('account', c.app.actions.account, c), when, state: 'account' } : sh('account');
    if (n === '$app.search') return clean({ ...actionWas('search', c.app.actions.search, c), when });
    if (n === '$tab.words') return { kind: 'text', name: 'tab', text: valWas(n, c), when };
    const E = P.entries || {}, T = P.texts || {}, C = P.controls || {}, A = P.actions || {};
    if (y.show !== undefined && n in E) { const [, e] = split(E[n]), any = nm === 'facts' ? { any: ['badge', 'progress', 'series'].map(f => ({ not: { path: '$opener.' + f, equals: null } })) } : c.page === 'player' && n === 'about' ? { not: { path: '$player.current.about', equals: null } } : undefined; return clean({ kind: 'detail', name: nm, detail: detailWas(e, y.show, c), when: any }); }
    if (y.flips) { const [q, x] = split(C[n]), own = q ? condWas(q, c) : null, os = x.options;
      return os.map((o, i) => { const other = os[1 - i], last = { path: 'params.' + n, equals: os[1].value }, t = i ? last : { not: last }; return { kind: 'button', name: y.flips[i], label: valWas((y.says === 'current' ? o : other).label, c), action: { nav: { type: 'setParams', values: { [n]: other.value } } }, when: own ? { all: [...own.all, t] } : t }; }); }
    if (n in T) { const t = T[n]; if (n === 'notes') return [{ kind: 'text', name: n, text: valWas(t.else, c), when: { not: condWas(t.if, c) } }, { kind: 'text', name: n + 'Full', text: valWas(t.then, c), when: condWas(t.if, c) }];
      const [q, x] = split(t); return clean({ kind: 'text', name: nm, text: valWas(x, c), when: q ? condWas(q, c) : undefined }); }
    if (n in C) {
      const [q, x] = split(C[n]), w2 = q ? condWas(q, c) : undefined;
      if (y.folds) return sh('find', { placeholder: JSON.stringify(x.placeholder).includes('$title') ? undefined : valWas(x.placeholder, c) });
      if (y.steps) return { kind: 'switch', name: n, param: n, label: { if: { path: 'params.' + n, equals: x.options[0].value }, then: valWas(x.options[1].label, c), else: valWas(x.options[0].label, c) }, when };
      if (x.value === '$player.position') return { kind: 'seek', name: 'seek', label: valWas(x.label, c) };
      if (x.value.startsWith('$player.')) return playerControl(n, x, c, w2);
      return { kind: 'paramControl', name: nm, bind: n };
    }
    if (n in A) {
      const [q, x] = split(A[n]), w2 = q ? condWas(q, c) : undefined;
      if (typeof x === 'string') {
        if (x.startsWith('$player.')) { const k = x.slice(8); return B[k] ? sh(k) : actionWas(nm, c.app.player.actions[k], c); }
        const k = x.split('.')[1], own = JSON.parse(JSON.stringify(c.app.entry.actions[k]).replaceAll('$entry', '$about'));
        if (k === 'subscribe') return { ...actionWas(k, split(own)[1], c), state: { if: { path: '$marks.subscribed', includes: { bind: '$opener.id' } }, then: 'on', else: 'off' }, when: w2 };
        return sh(k, { label: k === 'request' ? valWas(split(own)[1].label, c) : undefined, when: w2 });
      }
      return actionWas(nm, A[n], c);
    }
    throw Error(c.page + ': nothing called ' + n);
  });
}
function playerControl(n, s, c, when) {   // a value of the player, as today's buttons
  const b = o => clean({ kind: 'button', name: n, label: valWas(s.label, c), ...o, when });
  if (n === 'shuffle') return b({ action: { player: { type: 'toggleShuffle' } }, checked: { bind: s.value } });
  if (n === 'repeat') return b({ action: { player: { type: 'cycleRepeat' } }, checked: { if: { player: n, equals: s.options[0] }, then: false, else: true }, state: { if: { player: n, equals: 'one' }, then: 'repeatOne', else: 'repeat' } });
  const menu = items => ({ nav: { type: 'openOverlay', overlay: { id: n, kind: 'menu', blocking: true, items } } }), is = (v, w) => ({ if: { player: n, equals: v }, then: w, else: !w });
  if (n === 'speed') return b({ action: menu(s.options.map(o => ({ kind: 'button', name: 'speedPreset', label: valWas(o.label, c), action: [{ player: { type: 'setSpeed', speed: o.value } }, { nav: { type: 'setPrefs', prefs: { speed: o.value } } }], id: String(o.value), checked: is(o.value, true) }))), text: valWas(s.figure, c), checked: is(1, false) });
  return b({ action: menu([sh('sleepTimes')]), text: valWas(s.figure, c), checked: is('off', false) });
}
const sleepWas = (s, c) => s.options.map(o => typeof o.value === 'number'
  ? { kind: 'button', name: 'sleepFor', label: valWas(o.label, c), action: { player: { type: 'setSleep', ms: o.value * 6e4 } }, id: String(o.value), checked: { if: { player: 'sleepMs', equals: o.value * 6e4 }, then: true, else: false } }
  : o.value === 'off' ? { kind: 'button', name: 'sleepOff', label: valWas(o.label, c), action: { player: { type: 'setSleep' } }, when: condWas(o.if, c) }
    : { kind: 'button', name: 'sleepTrackEnd', label: valWas(o.label, c), action: { player: { type: 'setSleep', atTrackEnd: true } }, checked: { if: { player: 'sleep', equals: 'trackEnd' }, then: true, else: false } });
const rowsWas = (w, P, c) => w.flatMap(y => {
  if (y.use === 'filters') return BE[c.page].map(f => clean({ controls: [clean({ bind: f.name, more: f.more ? {} : undefined })], when: f.if && condWas(f.if, c) }));
  const [q, x] = split(P.controls[y.use]), pref = x.value.startsWith('$app.'), sug = y.use === 'suggestions';
  const row = clean({ controls: [clean({ [pref ? 'pref' : 'bind']: sug ? y.name : y.use, options: sug ? optionsWas(c.D.suggestions, c) : undefined, action: pref && y.use === 'speed' ? { player: { type: 'setSpeed', speed: { bind: '$value' } } } : undefined })], when: y.if ? condWas(y.if, c) : q ? condWas(q, c) : undefined });
  if (c.page === 'library' && y.use === 'kind') { const R = { path: 'params.tab', equals: 'requests' }; return [{ ...row, when: { not: R } }, { controls: [{ bind: 'from' }], when: R }]; }
  return row; });
function contentWas(l, w, c) {
  const PLAY = { player: { type: 'playQueue', tracks: [{ bind: '$item.track' }] } }, G = (BE.groups || {})[c.page] || [];
  const s = w.shows, keys = typeof s === 'string' ? [s] : s.is, all = [...keys.map(k => [k]), ...(s.when ? [[s.when.then, condWas(s.when.if, c)]] : [])];
  const ps = all.map(([key, when], i) => { const L = l.is ? l.is[key] : l, no = w.noPress.includes(key) && !(c.page === 'library' && !when);
    return clean({ key, when, groups: G[i] ? G[i].map((g, k) => clean({ ...g, action: L.groupAction && actionsWas(L.groupAction, c)[0] })) : undefined, itemAction: L.press ? W.doesWas(L.press, c, '') : no ? undefined : PLAY, onMove: L.move && W.doesWas(L.move, c, ''), follow: L.follow && actionWas('followSong', L.follow, c) }); });
  const d = c.D[c.data], from = d.from || d, w0 = { ...(from === 'content:library' ? { everyone: '$app.showEveryone' } : {}), ...d.with };
  return clean({ dataSource: from, params: c.params || (Object.keys(w0).length ? Object.entries(w0).map(([name, v]) => ({ name, value: valWas(v, c) })) : undefined), view: s.by && s.by.slice(1), presentations: ps, empty: valWas(l.empty, c), emptyAction: l.emptyAction && actionsWas(l.emptyAction, c)[0],
    rowActions: l.actions && Object.values(l.actions).map(r => { const k = r.split('.')[1]; return B[k] ? sh(k) : actionWas(k, c.app.entry.actions[k], c); }) });
}
export function config(A, WH, backend) {
  BE = backend;
  const pageWas = (key, p, more = {}) => {
    const w = WH.pages[key], D = p.data || {}, SP = p.statePolicy || {}, back = p.back || {}, front = p.front || {}, flip = w.drawn === 'player', fs = BE[key] || [];
    const C = Object.fromEntries([...Object.entries(back.controls || {}), ...Object.entries(front.controls || {})].filter(([k]) => k !== 'suggestions').map(([k, v]) => [k, split(v)[1]]));
    const state = { ...Object.fromEntries(Object.entries(SP).filter(([k]) => !(k in nameWas) && k !== 'picked')), ...Object.fromEntries(fs.map(f => [f.name, { default: f.default, url: f.url, waits: f.waits, per: SP.picked.per }])) };
    if (key === 'library') state.from = { default: 'all', url: true };
    const c = { app: A, page: key, D, data: Object.keys(D)[0], state, texts: back.texts || {}, sleepMenu: when => { const s = split(back.controls.sleep)[1]; return { kind: 'button', name: 'sleepMenu', label: valWas(s.label, { ...c, sleepMenu: 0 }), action: { nav: { type: 'openOverlay', overlay: { id: 'menuSleep', kind: 'menu', blocking: true, items: [sh('sleepTimes')] } } }, when }; }, ...more }, src = D[c.data] && (D[c.data].from || D[c.data]);
    const ctl = n => fs.find(f => f.name === n) || (n === 'from' ? { options: BE.libraryFrom, label: C.kind.label } : Object.values(C).find(x => x.value === '$' + n) || (flip ? front.controls[n] : {}));
    if (key === 'search') ctl('q').label = back.controls.suggestions.label;
    const params = Object.fromEntries(Object.entries(state).map(([n, s]) => [n, paramWas(n, ctl(n), s, c, A, src, (w.motion || {})[n])])), pp = Object.fromEntries(Object.entries(state).map(([n, s]) => [n, plainWas(s)]));
    if (key === 'search') { params.typing = { type: 'flag', data: false }; pp.typing = { default: false, reactions: [{ on: { type: 'editParam', name: 'q' }, set: { use: 'editing' } }, { on: { type: 'deckSwitch' }, set: 'default' }] }; }
    const pol = {}; if (Object.keys(pp).length) pol.params = pp;
    for (const [n, v] of Object.entries(SP)) if (n in nameWas) { if (flip) { pol.sheet = { expanded: plainWas(v, true) }; continue; } const ks = nameWas[n].split('.'); let o = pol; ks.slice(0, -1).forEach(k => o = o[k] ||= {}); o[ks.at(-1)] = plainWas(v); }
    if (key === 'settings') { c.params = Object.entries(front.actions).flatMap(([k, a]) => [{ name: k + 'Title', value: a.label }, { name: k, value: valWas(a.detail, c) }]); }
    const o = { id: more.id || key, title: p.title === '$about.title' ? { from: 'item' } : valWas(p.title, c), kind: w.drawn === 'backdrop' ? 'backdrop' : 'appBar' };
    if (Object.keys(params).length) o.params = params; if (Object.keys(pol).length) o.statePolicy = pol;
    const head = clean({ items: itemsWas(w.back.header, back, c), detail: w.back.about && detailWas(back.entries.about, w.back.about, c) });
    if (w.drawn === 'backdrop') {
      o.back = clean({ header: head, actions: w.back.actions && itemsWas(w.back.actions, back, c), controls: w.back.controls && rowsWas(w.back.controls, back, c), panel: w.back.panel && rowsWas(w.back.panel, back, c), panelActions: w.back.panelActions && itemsWas(w.back.panelActions, back, c) });
      if (key === 'library') o.back.panelActions[0].action.nav.names = fs.map(f => f.name);   // $picked: today each filter is a value of its own
      o.front = { header: { title: valWas(front.title, c), items: itemsWas(w.front.header, front, c) }, collapse: w.front.collapse, content: contentWas(front.list, w.front.list, c) };
      if (key === 'library') o.front.header.items[0].when.all.push(...['playlists', 'series'].map(k => ({ not: { path: 'params.kind', equals: k } })));   // where the backend gives no filters, none is picked
    } else {
      o.header = head; if (w.front.controls) o.controls = rowsWas(w.front.controls, front, c);
      const all = { entries: { ...back.entries, ...front.entries }, texts: { ...front.texts }, controls: { ...back.controls, ...front.controls }, actions: { ...back.actions, ...front.actions } };
      if (w.back.body || w.front.body) o.body = itemsWas(w.back.body || w.front.body, all, c);
      const k = front.list && contentWas(front.list, w.front.list, c);
      if (flip) o.sheet = { content: k, paramControl: { bind: 'tab' } }; else if (k) o.content = k;
    }
    return o;
  };
  const c0 = { app: A, page: 'app', data: 'none', state: {}, D: {} }, cE = { ...c0, page: 'entry', state: { tab: 1 } }, policy = p => plainWas(p);
  const sub = Object.entries(A.pages).filter(([k]) => WH.pages[k].in), idWas = (k, n) => k === n || k === 'player' ? WH.layers[n].base : k === 'librarySettings' ? 'library' : k;
  const PC = A.layers.nowPlaying.page.back.controls, buttons = { ...B, sleepTimes: sleepWas(split(PC.sleep)[1], c0) };
  for (const k of ['playPause', 'next', 'forward']) buttons[k] = { ...actionWas(k, A.player.actions[k], c0), ...(k === 'playPause' ? { state: B.playPause.state } : {}) };
  const E = A.entry.actions, about = k => JSON.parse(JSON.stringify(split(E[k])[1]).replaceAll('$entry', '$about'));
  for (const k of ['playNow', 'playNext', 'playLast']) { const x = about(k); buttons[k] = actionWas(k, { ...x, label: x.short || x.label }, c0); }
  buttons.request = actionWas('request', E.request, cE);
  buttons.more = JSON.parse(JSON.stringify(B.more)); buttons.more.action.nav.overlay.items = actionsWas(Object.fromEntries(Object.entries(E).filter(([k]) => !WH.menu.leaves.includes(k))), cE);
  const layers = Object.entries(A.layers).map(([n, L]) => { const w = WH.layers[n], all = [[n === 'nowPlaying' ? 'player' : n, L.page, true], ...sub.filter(([k]) => WH.pages[k].in === n)], { open, stack } = L.statePolicy;
    return clean({ id: layerWas(n), name: L.label.text, kind: w.drawn, linkTarget: stack?.opensOn && { deck: stack.opensOn.slice(1) }, history: open.back ? 'record' : 'ignore', statePolicy: clean({ stack: stack && { reactions: changesWas(stack.changes) }, open: policy(open) }),
      peek: w.drawn === 'sheet' ? TODAY.layers[0].peek : undefined, compact: w.hidesBar ? { hidesNavWhenOpen: true } : undefined,
      pages: { base: w.base, set: all.map(([k, p, base]) => pageWas(k, p, { layer: n, base, id: idWas(k, n) })) } }); });
  const BL = A.bar.actions.labels, nav = [['menu', false], ['menuClose', true]].map(([nm, e]) => ({ kind: 'button', name: nm, label: valWas(e ? BL.label.then : BL.label.else, c0), action: W.doesWas(BL.does, c0, ''), when: { all: [{ env: 'layout', equals: 'wide' }, { path: '$navigation.expanded', equals: e }] } }));
  const own = o => Object.fromEntries(Object.entries(A.pageStatePolicy).filter(([k]) => nameWas[k].startsWith(o)).map(([k, v]) => [nameWas[k].split('.').pop(), policy(v)]));
  const settings = Object.assign({}, ...['playback', 'downloads', 'librarySettings', 'appearance'].map(k => A.pages[k].front.controls));
  return {
    contractVersion: TODAY.contractVersion, startDeck: A.start.slice(1), breakpoints: TODAY.breakpoints,
    decks: Object.entries(A.decks).map(([id, d]) => clean({ id, label: valWas(d.label, c0), page: pageWas(id, d.page), statePolicy: d.statePolicy && { stack: { reactions: changesWas(d.statePolicy.stack.changes) } } })),
    layers, pages: Object.fromEntries(Object.entries(A.pages).filter(([k]) => !WH.pages[k].in).map(([k, p]) => [k, pageWas(k, p)])),
    navigation: { items: [...nav, ...['settings', 'account'].map(k => ({ ...actionWas(k, A.bar.actions[k], c0), when: { env: 'layout', equals: 'wide' } }))], statePolicy: map(A.bar.statePolicy, policy) },
    buttons, statePolicies: { back: own('back.'), front: own('front.scroll'), appBar: TODAY.statePolicies.appBar, find: own('front.find') },
    messages: { ms: A.notice.ms, withButtonMs: A.notice.withActionMs },
    routes: { base: '/', deck: map(A.decks, (d, k) => k), layer: Object.fromEntries(Object.entries(A.layers).filter(([, l]) => l.statePolicy.open.back).map(([k]) => [layerWas(k), k])), params: 'top', gate: Object.fromEntries(Object.keys(A.gates).map(k => [gateWas(k), k.replace(/[A-Z]/g, x => '-' + x.toLowerCase())])) },
    persist: TODAY.persist, shortcuts: Object.entries(A.keys).map(([keys, d]) => ({ keys, intent: d.leave ? { type: 'back', dismiss: true } : W.doesWas(d, c0, '').nav })),
    dataTypes: A.types, dataHandshakes: A.sources, locales: A.languages,
    prefs: Object.fromEntries(Object.entries(TODAY.prefs).map(([k]) => [k, { ...paramWas(k, settings[k], A.statePolicy[k], c0, A), ...(typeof A.statePolicy[k].default === 'number' ? { type: 'number' } : {}), default: A.statePolicy[k].default }])),
    launch: A.splash, session: { initial: { signedIn: A.statePolicy.signedIn.default, onboarded: A.statePolicy.onboarded.default }, gates: Object.entries(A.gates).map(([id, g]) => ({ id: gateWas(id), when: { signedIn: 'signedOut', onboarded: 'onboardingPending' }[g.if.path.slice(5)], page: pageWas(id, g.page, { id: 'gate/' + gateWas(id) }) })) },
  };
}
export const mine = () => config(json('app.json'), json('where.json'), json('backend.json'));
export function differ(a, b, p = '', out = []) {   // what differs, path by path; the order of fields doesn't matter
  const same = (x, y) => x === y || x && y && typeof x === 'object' && typeof y === 'object' && Array.isArray(x) === Array.isArray(y) && Object.keys(x).length === Object.keys(y).length && Object.keys(x).every(k => same(x[k], y[k]));
  if (same(a, b)) return out;
  if (a && b && typeof a === 'object' && typeof b === 'object' && Array.isArray(a) === Array.isArray(b)) { for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) differ(a[k], b[k], p + '/' + k, out); return out; }
  out.push(p + ': ' + JSON.stringify(a)?.slice(0, 170) + ' → ' + JSON.stringify(b)?.slice(0, 170)); return out;
}
if (process.argv[1].endsWith('today.mjs')) { const d = differ(TODAY, mine()); console.log(d.length, 'places differ from today'); for (const x of d.slice(0, +process.argv[2] || 80)) console.log(x); }
