// The composition over the things: → a tree of components, each { id, name, props, look, parts, states, places, press, surface }.
import { value, test } from './values.js';
const KEYS = new Set(['use', 'from', 'each', 'only', 'left', 'if', 'for', 'by', 'is', 'but', 'label', 'with']);
// design-changes.json puts a few new components beside today's: whose look they have, and which parts
const LOOK_OF = { gridGroup: 'gridLayout', listGroup: 'listLayout' }, PARTS = { tab: { bar: 'tabBar' } };
export function composer(h, composition, changes, trees) {
  const { P, IX, CP, model } = h, C = composition.components, free = {}, found = new Set();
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
  const iconOf = t => glyph(composition.icons[t.names[0]], t.props.state);

  // a row of controls has no name of its own: `only` means it by its controls'
  const called = z => z.kind === 'paramControlRow' ? z.children.controls.flatMap(x => x.names) : z.names;
  // the thing of that name: a child of this one, else one anywhere in it
  function reach(t, name) {
    if (t.children[name]) return t.children[name][0];
    for (let level = [t]; level.length;) { const next = level.flatMap(x => Object.values(x.children).flat()); const hit = next.find(x => x.names.includes(name)); if (hit) return hit; level = next; }
    return null;
  }
  // what a composition's value reads: the thing's contract, or that of one around it ('$content.index')
  const scope = (t, around) => ({ props: new Proxy(t.props, { get: (p, k) => k === 'icon' ? iconOf(t) : k in p ? p[k] : (around.find(a => a.kind === k) || {}).props }), states: [], look: {}, parts: {}, places: {}, words, env });

  function used(x, t, around, surface) {   // one { use: … } with t as its thing → a component
    const c = x.use, f = freeOf(c), s = scope(t, around); if (x.if && !test(x.if, s)) return null;
    const get = (k, v) => { const x = value(v, s); return (k === 'icon' || k === 'trailing') && v !== '$icon' ? glyph(x) : x; };
    const props = {}, settings = { ...f.picks }, press = {};
    for (const k of f.props) { const v = k in x ? get(k, x[k]) : t.props[k]; if (v !== undefined) props[k] = v; }
    // with: a child this component draws itself, from that child's contract. No child: nothing is filled
    for (const [k, m] of Object.entries(x.with || {})) { const kid = (t.children[k] || [])[0]; if (!kid || !kid.shown) continue; found.add(kid.key); const ks = scope(kid, [t, ...around]); for (const p in m) props[p] = value(m[p], ks); }
    for (const k of f.variants) if (k in x) settings[k] = x[k];
    for (const [k, v] of Object.entries(x)) if (!KEYS.has(k) && !f.props.includes(k) && !f.slots.includes(k) && !f.variants.includes(k)) press[k] = v;
    const main = press.press || press.change || press.open, asks = main && main.includes('.') ? around.find(a => a.kind === main.split('.')[0]) : t, action = main ? asks.send(main.split('.').pop(), main === 'setParams' && t.kind === 'paramControl' ? !t.props.value : undefined) : null;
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
    me.places = {}; const taken = new Set(), fills = f.slots.filter(k => k in x).map(k => [k, [].concat(x[k])]);
    for (const [, l] of fills) for (const y of l) if (y.from) taken.add(reach(t, y.from)); else if (y.only) (t.children[y.each] || []).forEach(z => called(z).some(n => y.only.includes(n)) && taken.add(z));
    for (const [k, l] of fills) me.places[k] = l.flatMap(y => filled(y, t, around2, me.look[k + 'Surface'] || inner, taken));
    return me;
  }
  function filled(y, t, around, surface, taken) {
    // but: these of a list are drawn otherwise, in their own place in it
    if (y.but) { const { but, ...rest } = y; return (t.children[y.each] || []).flatMap(z => { const k = called(z).find(n => n in but), w = k ? { ...but[k] } : rest; return z.shown ? app(w.use, { ...w, each: 1 }, z, around, surface).map(q => (q.id = z.key, q)) : []; }); }
    if (typeof y === 'string') { const k = Object.values(t.children).flat().find(z => z.kind === C[y].for) || t; return app(y, {}, k, around, surface); }   // one of the app's own, for a child of that kind
    let on = y.each ? t.children[y.each] || [] : y.from ? [reach(t, y.from)] : [t];
    if (y.only) on = on.filter(z => called(z).some(n => y.only.includes(n))); if (y.left) on = on.filter(z => !taken.has(z));
    return on.filter(z => z && z.shown).flatMap(z => app(y.use, y, z, around, surface)).map(c => (c.id = y.each || y.from ? c.id || c.thing.key : t.key + '>' + c.name, c));
  }
  // one of the app's own components is its tree, with what was said where it is used laid over it; any other is one of design's
  function app(name, said, t, around, surface) {
    let X = C[name]; found.add(t.key);
    if (!X || X.for !== t.kind) return [used({ ...said, use: name }, t, around, surface)].filter(Boolean).map(c => (c.id = t.key, c));
    if (X.by) return app(X.is[value(X.by, scope(t, around))], said, t, around, surface);
    const { from, each, only, left, use, ...more } = said;
    return [used({ ...X, ...more }, t, around, surface)].filter(Boolean).map(c => (c.id = t.key, c));
  }
  return { of: root => app('app', {}, root, [], undefined)[0], found };
}
