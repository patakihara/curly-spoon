// today's words ↔ this draft's. Each pair goes both ways, so make.mjs (today → app.json) and today.mjs (app.json → today) share them.
export const isObj = o => !!o && typeof o === 'object' && !Array.isArray(o);
export const map = (o, f) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, f(v, k)]));
export const clean = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
// a page's own state, by today's path
export const PAGE_STATE = { 'back.expanded': 'backOpen', 'back.headerHidden': 'headerHidden', 'back.openMore': 'openMore', 'back.scroll': 'backScroll', 'front.scroll': 'scroll', 'front.find.opened': 'findOpened', 'front.find.closed': 'findClosed' };
const back = map(PAGE_STATE, v => v), name = Object.fromEntries(Object.entries(back).map(([a, b]) => [b, a]));
export const LAYERS = { Dedede: 'settings' };   // today's stand-in name
const layerOf = n => LAYERS[n] || n, layerWas = n => Object.entries(LAYERS).find(([, v]) => v === n)?.[0] || n;
// ctx: { data: the name of the page's list data, lists, entry } · a path
export function path(p, c) {
  if (PAGE_STATE[p]) return '$' + PAGE_STATE[p];
  let m;
  if (p === 'params.typing') return '$q.typing';
  if ((m = /^params\.(\w+)$/.exec(p))) return '$' + m[1];
  if ((m = /^pending\.(\w+)$/.exec(p))) return '$' + m[1] + '.typed';
  return p.replace(/^\$opener/, '$about').replace(/^\$item/, '$entry').replace(/^\$prefs/, '$app').replace(/^\$marks/, '$app').replace(/^\$navigation/, '$bar').replace(/^\$content/, '$' + c.data);
}
export function pathWas(p, c) {
  const [h, ...r] = p.slice(1).split('.'), rest = r.length ? '.' + r.join('.') : '';
  if (name[h]) return name[h];
  if (h === 'about') return '$opener' + rest; if (h === 'entry') return '$item' + rest; if (h === 'bar') return '$navigation' + rest;
  if (h === 'app') return (r[0] === 'subscribed' ? '$marks' : '$prefs') + rest; if (h === c.data) return '$content' + rest;
  if (['player', 'value', 'move', 'place'].includes(h)) return p;
  if (p === '$q.typing') return 'params.typing';
  if (!(h in c.state)) throw Error('no state ' + p + ' on ' + c.page);
  return r[0] === 'typed' ? 'pending.' + h : 'params.' + h;
}
// ── conditions: a path and what it equals or includes, not, all, any
export function cond(x, c) {
  if (x.not) return { not: cond(x.not, c) }; if (x.all) return { all: x.all.map(y => cond(y, c)) }; if (x.any) return { any: x.any.map(y => cond(y, c)) };
  const E = x.equals;
  if (x.env === 'layout') return { path: '$app.wide', equals: E === 'wide' };
  if (x.player === 'queue') return { path: path(x.of, c).replace(/\.tracks$/, '.queued'), equals: { contains: 'all', absent: 'some', empty: 'nothingIs' }[E] };
  if (x.player) return { path: '$player.' + x.player, equals: E };
  if (x.derived === 'changed') return { path: path(x.of, c) + '.changed', equals: E };
  if (x.derived === 'filters') return { path: '$filters.picked', equals: E };
  if ('includes' in x) return { path: path(x.includes.bind, c).replace(/\.id$/, '.subscribed'), equals: true };
  if (x.path) return { path: path(x.path, c), equals: isObj(E) ? val(E, c) : E };
  throw Error('cond ' + JSON.stringify(x));
}
export function condWas(x, c) {
  if (x.not) return { not: condWas(x.not, c) }; if (x.all) return { all: x.all.map(y => condWas(y, c)) }; if (x.any) return { any: x.any.map(y => condWas(y, c)) };
  const p = x.path, E = x.equals, l = p.split('.').pop();
  if (p === '$app.wide') return { env: 'layout', equals: E ? 'wide' : 'compact' };
  if (l === 'queued') return { player: 'queue', of: pathWas(p.replace(/queued$/, 'tracks'), c), equals: { all: 'contains', some: 'absent', nothingIs: 'empty' }[E] };
  if (/^\$player\.\w+$/.test(p)) return { player: l, equals: E };
  if (l === 'changed') return { derived: 'changed', of: pathWas(p.replace(/\.changed$/, ''), c), equals: E };
  if (p === '$filters.picked') return { derived: 'filters', equals: E };
  if (l === 'subscribed') return { path: '$marks.subscribed', includes: { bind: pathWas(p.replace(/subscribed$/, 'id'), c) } };
  return { path: pathWas(p, c), equals: isObj(E) || typeof E === 'string' && E[0] === '$' ? valWas(E, c) : E };
}
// ── values: plain, '$path', words, if
const DERIVED = { total: () => '$total', contentSummary: () => '$total.words', filters: () => '$filters.picked', pageTitle: () => '$title' };
export function val(v, c = { data: 'none' }) {
  if (Array.isArray(v)) return v.map(x => val(x, c)); if (!isObj(v)) return v;
  if (v.bind) return path(v.bind, c);
  if (v.derived) return DERIVED[v.derived] ? DERIVED[v.derived](c) : path(v.of, c) + '.words';
  if (v.text) return clean({ text: v.text, args: v.args && map(v.args, x => val(x, c)) });
  if (v.if) return clean({ if: cond(v.if, c), then: val(v.then, c), else: val(v.else, c) });
  if (v.from === 'item') return '$about.title';
  return map(v, x => val(x, c));
}
export function valWas(v, c) {
  if (Array.isArray(v)) return v.map(x => valWas(x, c));
  if (typeof v === 'string' && v[0] === '$') {
    if (v === '$filters.picked') return { derived: 'filters' }; if (v === '$title') return { derived: 'pageTitle' };
    if (v === '$total') return { derived: 'total' };
    if (v.endsWith('.words')) return { derived: 'summary', of: pathWas(v.slice(0, -6), c) };
    return { bind: pathWas(v, c) };
  }
  if (!isObj(v)) return v;
  if (v.text) return clean({ text: v.text, args: v.args && map(v.args, x => valWas(x, c)) });
  if (v.if) return clean({ if: condWas(v.if, c), then: valWas(v.then, c), else: valWas(v.else, c) });
  return map(v, x => valWas(x, c));
}
// ── what an action does: one verb each, or several in order
const playerWas = (n, w) => ({ player: { type: n, ...w } });
export function does(a, c) {
  if (Array.isArray(a)) return a.map(x => does(x, c));
  if (a.if) return { if: cond(a.if, c), then: does(a.then, c), else: does(a.else, c) };
  const then = o => clean({ done: a.done && does(a.done, c), failed: a.failed && does(a.failed, c), ...o });
  if (a.message) return clean({ say: val(a.message, c), offer: a.button && action(a.button, c).it });
  if (a.data) return { send: a.data, ...clean({ with: a.params && val(a.params, c) }), ...then({}) };
  if (a.shell) return { copyLink: '$entry', ...then({}) };
  if (a.player) { const { type, ...w } = a.player; return clean({ do: '$player.' + type, with: Object.keys(w).length ? val(w, c) : undefined }); }
  const { type, ...n } = a.nav;
  switch (type) {
    case 'switchDeck': return clean({ open: n.deck, at: n.focus && '$' + n.focus });
    case 'openLayer': return { open: layerOf(n.layer) }; case 'closeLayer': return { close: layerOf(n.layer) };
    case 'openLayerPage': return { open: n.page }; case 'open': return { open: val(n.item, c) };
    case 'setParams': return { set: val(n.values, c) }; case 'setFollow': return { set: { following: n.follow } };
    case 'setPrefs': return { set: Object.fromEntries(Object.entries(n.prefs).map(([k, v]) => ['$app.' + k, v])) };
    case 'toggleExpanded': return { toggle: '$backOpen' }; case 'toggleNavigation': return { toggle: '$bar.expanded' };
    case 'toggleMark': return { toggle: path(n.id.bind, c).replace(/\.id$/, '.subscribed') };
    case 'resetParams': return { reset: n.names.map(x => '$' + x) };
    case 'session': return { set: { ['$app.' + { signedIn: 'signedIn', signedOut: 'signedIn', onboarded: 'onboarded' }[n.event.type]]: n.event.type !== 'signedOut' } };
    case 'navigateUrl': { const u = new URL(n.url, 'http://x'); return { open: u.pathname.slice(1), set: Object.fromEntries(u.searchParams) }; }
    case 'openOverlay': { const o = n.overlay;
      if (o.kind === 'menu') return { offer: Object.fromEntries(o.items.map(b => { const m = b.action.nav?.overlay; if (m && m.items[0].name === 'sleepTimes') return ['sleep', maybe(b.when, '$back.sleep', c)]; const x = action(b, c); return [x.name, maybe(x.when, x.it, c)]; })) };
      return { ask: { title: val(o.texts.title, c), text: val(o.texts.body, c), confirm: { label: val(o.confirm.label, c), does: does(o.confirm.action[1], c) } } }; }
  }
  throw Error('does ' + type);
}
// a menu's or a message's id is today's alone: names.json keeps none, today.mjs makes it from the action's name
export function doesWas(a, c, nm) {
  if (Array.isArray(a)) return a.map(x => doesWas(x, c, nm));
  if (a.if) return { if: condWas(a.if, c), then: doesWas(a.then, c, nm), else: doesWas(a.else, c, nm) };
  const then = o => clean({ ...o, done: a.done && doesWas(a.done, c, nm), failed: a.failed && doesWas(a.failed, c, nm) });
  if (a.say) return clean({ message: valWas(a.say, c), button: a.offer && actionWas(a.offer.name || offerName(a.offer), a.offer, c) });
  if (a.send) return then(clean({ data: a.send, params: a.with && valWas(a.with, c) }));
  if (a.copyLink) return then({ shell: 'copyLink' });
  if (a.do) { const t = a.do.split('.')[1]; return playerWas(t, a.with ? valWas(a.with, c) : {}); }
  if (a.offer) return { nav: { type: 'openOverlay', overlay: { id: nm === 'more' ? 'menu' : nm === 'sleepMenu' ? 'menuSleep' : nm, kind: 'menu', blocking: true, items: Object.entries(a.offer).map(([n, x]) => { const [w, it] = split(x); return it === '$back.sleep' ? c.sleepMenu(condWas(w, c)) : actionWas(n, x, c); }) } } };
  if (a.ask) { const id = nm; return { nav: { type: 'openOverlay', overlay: { id, kind: 'dialog', blocking: true, texts: { title: valWas(a.ask.title, c), body: valWas(a.ask.text, c) },
    cancel: { kind: 'button', name: 'cancel', label: { text: 'common.cancel' }, action: { nav: { type: 'closeOverlay', id } } },
    confirm: { kind: 'button', name: 'confirm', label: valWas(a.ask.confirm.label, c), action: [{ nav: { type: 'closeOverlay', id } }, doesWas(a.ask.confirm.does, c, nm)] } } } }; }
  const nav = o => ({ nav: clean(o) }), A = c.app;
  if (a.open) {
    if (a.open[0] === '$') return nav({ type: 'open', item: valWas(a.open, c) });
    if (a.set) return nav({ type: 'navigateUrl', url: '/' + a.open + '?' + new URLSearchParams(a.set) });
    if (A.decks[a.open]) return nav({ type: 'switchDeck', deck: a.open, focus: a.at && a.at.slice(1) });
    if (A.layers[a.open]) return nav({ type: 'openLayer', layer: layerWas(a.open) });
    return nav({ type: 'openLayerPage', layer: layerWas(c.layer), page: a.open });
  }
  if (a.close) return nav({ type: 'closeLayer', layer: layerWas(a.close) });
  if (a.reset) return nav({ type: 'resetParams', names: a.reset.map(x => x.slice(1)), page: { bind: '$here.page' } });
  if (a.toggle) return a.toggle === '$backOpen' ? nav({ type: 'toggleExpanded' }) : a.toggle === '$bar.expanded' ? nav({ type: 'toggleNavigation' }) : nav({ type: 'toggleMark', mark: 'subscribed', id: { bind: pathWas(a.toggle.replace(/subscribed$/, 'id'), c) } });
  const [k, v] = Object.entries(a.set)[0];
  if (k === 'following') return nav({ type: 'setFollow', follow: v });
  if (k === '$app.signedIn') return nav({ type: 'session', event: { type: v ? 'signedIn' : 'signedOut' } }); if (k === '$app.onboarded') return nav({ type: 'session', event: { type: 'onboarded' } });
  if (k.startsWith('$app.')) return nav({ type: 'setPrefs', prefs: { [k.slice(5)]: v } });
  return nav({ type: 'setParams', values: valWas(a.set, c) });
}
const offerName = a => a.label.text === 'common.undo' ? 'undo' : 'viewRequests';   // today's names of a message's button
// ── a child that is there only sometimes is a rule, like any other value: { if, then }
export const maybe = (when, it, c) => when ? { if: cond(when, c), then: it } : it;
export const split = x => isObj(x) && x.if && 'then' in x && !('else' in x) ? [x.if, x.then] : [null, x];
export function action(b, c) {
  const it = clean({ label: val(b.label, c), figure: val(b.text, c), on: val(b.checked, c), does: b.action == null ? undefined : does(b.action, c) });
  if (isObj(it.on) && it.on.then === true && it.on.else === false && it.on.if.path) { const q = it.on.if; it.on = q.equals === true ? q.path : q; }
  return { name: b.name, it, when: b.when };
}
export const actions = (l, c) => Object.fromEntries(l.map(b => { const x = action(b, c); return [x.name, maybe(x.when, x.it, c)]; }));
export function actionWas(n, x, c) {
  const [w, it] = split(x), on = it.on === undefined ? undefined : typeof it.on === 'string' && !it.on.endsWith('.subscribed') ? valWas(it.on, c) : isObj(it.on) && it.on.if ? valWas(it.on, c)
    : { if: condWas(typeof it.on === 'string' ? { path: it.on, equals: true } : it.on, c), then: true, else: false };
  return clean({ kind: 'button', name: n, label: valWas(it.label, c), text: valWas(it.figure, c), checked: on, action: it.does === undefined ? null : doesWas(it.does, c, n), when: w ? condWas(w, c) : undefined });
}
export const actionsWas = (o, c) => Object.entries(o).map(([n, x]) => actionWas(n, x, c));
// ── what changes a state by itself
const EV = { paramChange: 'changed', paramReselect: 'pressedAgain', paramPending: 'typed', editParam: 'typing' };
export const on = o => { const { type, name: n, ...r } = o; if (EV[type]) return n ? { [EV[type]]: '$' + n, ...r } : EV[type];
  if (type === 'openLayer') return { opened: layerOf(r.layer) }; if (type === 'focus') return { focused: r.target }; if (type === 'toggleExpanded') return 'pressed';
  return Object.keys(r).length ? { [type]: r } : type; };
export const onWas = o => { const inv = Object.fromEntries(Object.entries(EV).map(([a, b]) => [b, a]));
  if (typeof o === 'string') return { type: inv[o] || (o === 'pressed' ? 'toggleExpanded' : o) };
  const [[k, v], ...r] = Object.entries(o); if (inv[k]) return { type: inv[k], name: v.slice(1), ...Object.fromEntries(r) };
  if (k === 'opened') return { type: 'openLayer', layer: layerWas(v) }; if (k === 'focused') return { type: 'focus', target: v };
  return { type: k, ...v }; };
export const changes = l => l && l.length ? l.map(({ on: o, ...r }) => ({ on: on(o), ...r })) : undefined;
export const changesWas = l => (l || []).map(({ on: o, ...r }) => ({ on: onWas(o), ...r }));
export { layerOf, layerWas };
