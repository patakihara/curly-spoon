// The app components over the objects: → a tree of components, each { id, name, props, look, parts, states, places, press, surface }.
import { value, test } from './values.js';
const KEYS = new Set(['contract', 'bareComponent', 'like', 'show', 'as', 'each', 'if', 'by', 'is', 'label', 'draws']), isObj = v => v && typeof v === 'object' && !Array.isArray(v);
// design-changes.json puts a few new components beside today's: whose look they have, and which parts
const LOOK_OF = { gridGroup: 'gridLayout', listGroup: 'listLayout' }, PARTS = { tab: { bar: 'tabBar' } };
export function composer(h, composition, changes, trees) {
  const { P, IX, CP, model } = h, C = composition, D = composition.defaults, free = {}, found = new Set();
  const specs = h.specs, env = h.lenv(), words = id => { const t = h.S.config.texts, l = model.getState().prefs.locale; return (t[l] || {})[id] ?? t[h.S.config.locales.default][id] ?? id; };
  const freeOf = c => free[c] || (free[c] = (() => {
    const X = changes[c] || {}, f = specs.components[c] ? CP.freeComponent(specs.components, c) : { props: {}, slots: [], variants: {}, picks: {} };
    return { props: [...new Set([...Object.keys(f.props), ...Object.keys(X.props || {})])], slots: X.slots || f.slots, variants: Object.keys(f.variants), picks: f.picks || {},
      def: specs.components[c] || {}, parts: Object.entries({ ...((specs.components[LOOK_OF[c] || c] || {}).parts), ...(PARTS[c] || {}) }).filter(([, x]) => x), state: Object.entries(f.props).find(([, t]) => (t.type || t) === 'state')?.[0],
      states: statesOf(c) };
  })());
  const statesOf = c => { const o = []; for (let x = c; x; x = (specs.components[x] || {}).extends) o.push(...((specs.components[x] || {}).states || [])); return o; };
  const kin = c => { for (let x = c; x; x = (specs.components[x] || {}).extends) if (trees[x]) return x; return null; };
  const looks = (c, state, o) => P.resolveVisuals(specs, LOOK_OF[c] || c, state, { env, ...o });
  // the glyph of an icon, by the name the composition gives it
  const glyph = (i, o) => i && typeof i === 'object' ? glyph(i[o] ?? i.otherwise, o) : i ? specs.tokens['icon.' + i] : undefined;
  // what an app component's value reads: the object's contract, or that of one around it, the nearest first
  const scope = (t, around) => ({ props: new Proxy(t.props, { get: (p, k) => { if (k in p) return p[k]; for (const a of around) { if (a.contract === k) return a.props; if (k in a.props) return a.props[k]; } } }), states: [], look: {}, parts: {}, places: {}, words, env });
  // the app component of that name, whole: one that is like another is that one, with what it says itself laid over it
  function whole(n) { const X = C[n]; if (!X) throw Error('no app component ' + n); if (!X.like) return X; const { like, ...own } = X, b = whole(like), o = { ...b };
    for (const [k, v] of Object.entries(own)) o[k] = k === 'draws' ? { ...b.draws, ...v } : isObj(v) && Array.isArray(b[k]) ? [{ ...b[k][0], ...v }, ...b[k].slice(1)] : v; return o; }

  function used(x, t, around, surface, draws = x.draws || {}) {   // one app component with t as its object → a component
    const c = x.bareComponent, f = freeOf(c), s = scope(t, around); if (x.if && !test(x.if, s)) return null;
    const get = (k, v) => { const x = value(v, s); return k === 'icon' || k === 'trailing' ? glyph(x) : x; };
    const props = {}, settings = { ...f.picks }, press = {};
    for (const k of f.props) { const v = k in x ? get(k, x[k]) : t.props[k]; if (v !== undefined) props[k] = v; }
    for (const k of f.variants) if (k in x) settings[k] = x[k];
    for (const [k, v] of Object.entries(x)) if (!KEYS.has(k) && !f.props.includes(k) && !f.slots.includes(k) && !f.variants.includes(k)) press[k] = v;
    const main0 = press.press || press.change || press.open, main = isObj(main0) ? 'toggle ' + main0.toggle : main0, action = main ? t.send(main, main === 'set' ? !t.props.now : undefined) : null;
    const status = f.states.filter(k => t.props[k] === true && k !== 'disabled'), around2 = [t, ...around];
    const me = { id: null, name: c, tree: kin(c), thing: t, props, states: status, press, action, env, settings,
      called: ('label' in x ? value(x.label, s) : null) || props.label || t.props.label || props.text || t.props.title || t.props.text };   // what a screen reader calls it: its label, else its own words
    // its look: on the surface it lies on, in the state it is in
    const own = surface || looks(c, 'enabled', { variant: settings }).surface, on = own || c, inner = f.def.provides ? c : own;
    me.at = input => {
      const v = main ? IX.resolveInteraction(action, input, { model, player: h.player, shellActions: ['copyLink'] }, { checked: t.props.checked }) : null;
      me.live = v; const st = f.state ? props[f.state] : v ? v.state : 'enabled';
      me.states = [...new Set([...status, ...(v ? v.status : [])])];
      me.look = looks(c, st, { surface: on, variant: settings, status: me.states, page: t.node.page || null });
      return me;
    };
    me.feels = p => looks(p, me.live ? me.live.state : 'enabled', { surface: inner, variant: {}, status: me.states });   // the look of a press, where it is another component's
    me.at({});
    me.parts = Object.fromEntries(f.parts.map(([k, p]) => [k, looks(p, 'enabled', { surface: inner, variant: {} })]));
    if (t.props.placeholder) me.parts.placeholder = Object.fromEntries(Object.entries(f.def.placeholder || {}).map(([k, v]) => [k, v && v.token ? specs.tokens[v.token] : v]));
    me.inner = (p, pr) => ({ id: null, name: p, tree: kin(p), props: pr, states: [], press: {}, env, look: looks(p, 'enabled', { surface: inner, variant: {} }), parts: Object.fromEntries(freeOf(p).parts.map(([k, q]) => [k, looks(q, 'enabled', { surface: inner, variant: {} })])), places: {}, at: () => null, inner: me.inner });
    // each place: what the app component puts there, in order; 'controls' stands for every control that has no place of its own
    me.places = {}; const fills = f.slots.filter(k => Array.isArray(x[k])).map(k => [k, x[k]]), named = new Set(); const names = v => { if (typeof v === 'string') named.add(v); else if (Array.isArray(v)) v.forEach(names); else if (isObj(v)) { if (typeof v.show === 'string') named.add(v.show); Object.values(v).forEach(z => Array.isArray(z) && names(z)); } };
    fills.forEach(([, l]) => names(l));
    for (const [k, l] of fills) me.places[k] = l.flatMap(y => filled(y, t, around2, me.look[k + 'Surface'] || inner, named, draws));
    return me;
  }
  const all = t => Object.values(t.children).flat(), appOf = (t, around) => [t, ...around].find(a => a.contract === 'app');
  function filled(y, t, around, surface, named, draws) {
    const s = scope(t, around); if (isObj(y) && y.if && !test(y.if, s)) return [];
    if (isObj(y) && y.bareComponent && !y.each) return [used(y, t, around.slice(1), surface, { ...draws, ...y.draws })].filter(Boolean).map(c => (c.id = t.key + '>' + c.name, c));   // a bare component for this same object
    if (isObj(y) && y.each) return (t.children[y.each] || []).filter(z => z.shown).map(z => used(y, z, around, surface)).filter(Boolean).map(c => (found.add(c.thing.key), c.id = c.thing.key, c));
    const n = isObj(y) ? y.show : y; let as = isObj(y) && y.as, on;
    if (n === 'self') return app(pick(as, s), t, around.slice(1), surface).map(c => (c.id = t.key + '>' + c.name, c));
    if (n.startsWith('$app.')) on = appOf(t, around).children.actions.filter(z => z.name === n.slice(5)); else on = t.children[n] ? t.children[n].filter(z => !named.has(z.name) || z.name === n) : all(t).filter(z => z.name === n);
    return on.filter(z => z.shown).flatMap(z => app(pick(as || draws[z.name] || draws[n], s) || D[z.contract], z, around, surface));
  }
  const pick = (v, s) => isObj(v) ? pick(v.is[value(v.by, s)], s) : v;
  function app(name, t, around, surface) {
    let X = whole(name); found.add(t.key); if (X.by) return app(pick(X, scope(t, around)), t, around, surface);
    return [used(X, t, around, surface)].filter(Boolean).map(c => (c.id = t.key, c));
  }
  // the root, and each page by its name where there is one of that name
  D.page = 'deckPage'; const byName = z => { if (z.contract === 'page' && C[z.name]) D.page = z.name; };
  return { of: root => (all(root).forEach(byName), app(D.app, root, [], undefined)[0]), found };
}
