// Library from trees: composition.json names what core gives (the contract tree, as it is today), components.json says how each is built.
import { draw as drawTree, setTrees, settle } from './pieces.js';
const json = f => fetch('./_lib/' + f + '?' + Math.random()).then(r => r.json());

// ── the contract tree, by name: a thing's own name, its param's, its presentation's, or the slot it is in
function namesOf(n, slot, at) { const a = at.get(n.key) || {}; return [slot, a.name, a.param && a.param.name, a.presentation && a.contract === 'content' ? a.presentation : null, ...(a.contract === 'paramControlRow' ? (n.props.slots.content || []).map(k => (at.get(k.key).param || {}).name) : [])]; }
function find(scope, name, use, at, kin) {
  let level = [scope];
  while (level.length) {
    const next = [];
    for (const n of level) for (const [slot, l] of Object.entries(n.props.slots || {})) for (const k of l) { if (namesOf(k, slot, at).includes(name) && (kin(k.props.component) === kin(use) || LENT[use])) return k; next.push(k); }
    level = next;
  }
  return null;
}
// a component takes what core gives under its own names. These are where today's drawing files work something out first, or take it from
// another thing than their own (LENT): what the contracts, or the tree, would have to say themselves
const LENT = { nowPlaying: 1, app: 1 };
const GIVES = {
  backLayer: n => Object.fromEntries((n.props.regions || []).map(r => [r.region, r])),
  frontLayer: n => { const C = ((n.props.slots.content || [])[0] || { props: {} }).props; return { index: C.index && n.props.position !== 'partial', keys: C.groups || [] }; },
  gridLayout: n => ({ loading: (n.props.slots.items || []).some(i => i.props.placeholder) }),
  gridCard: n => ({ aspect: 0.75, marked: n.props.dot || n.props.dimmed || n.props.badge, percent: n.props.progress * 100 + '%' }),
  listRow: n => ({ marked: n.props.dot || n.props.dimmed || n.props.progress != null, percent: n.props.progress * 100 + '%' }),
  nowPlaying: n => (n.props.slots.title || [])[0].props
};
export async function draw(stage, app, scene) {
  const [components, composition] = await Promise.all([json('components.json'), json('composition.json')]);
  const specs = scene.host.specs, kin = id => { for (let c = id; c; c = (specs.components[c] || {}).extends) if (components[c]) return c; return id; };
  const at = new Map(), walk = n => { if (!n || at.has(n.key)) return; at.set(n.key, { ...n.at, contract: n.contract }); Object.values(n.slots || {}).flat().forEach(walk); Object.values(n.given.slots).flat().forEach(walk); }; walk(scene.tree);
  setTrees(components, kin);
  const placed = new Set(), image = app.imageCss, root = { props: { ...app, slots: { ...app.slots, page: app.slots.deck } } };
  // a node of today's, as a component of the tree
  const made = (d, use, fills, parent) => {
    const p = d.props, v = p.resolve ? p.resolve({}) : null, look = v && !p.position ? p.look(v.state, v.status) : p.visuals || {};
    const c = { name: kin(p.component) === kin(use) ? p.component : use, props: { ...p, ...(GIVES[use] ? GIVES[use](d) : {}) }, look, parts: { ...p.partVisuals, placeholder: p.placeholderVisuals }, states: v ? v.status : [], image, slots: {}, press: { press: p.activate && v.activatable ? p.activate : p.on && p.on.press ? e => p.on.press(undefined, e) : null, go: (e, cc) => stage.querySelector('[data-group="' + cc.props.key + '"]').scrollIntoView() } };
    if (use === 'nowPlaying') { c.look = parent.parts.row; c.press.open = e => parent.props.on.open(undefined, e); }
    if (use === 'toggleSwitch') c.press.change = e => p.on.change(!p.value, e);
    placed.add(d.key);
    for (const [slot, f] of Object.entries(fills)) c.slots[slot] = [].concat(f).flatMap(x => fill(x, d, c, slot));
    return c;
  };
  const fill = (x, scope, parent, slot) => {
    if (typeof x === 'string') {   // another tree of the composition, or what each option is drawn as
      if (composition[x]) return fill(composition[x], scope, parent, slot);
      return scope.props.options.map((o, i) => { const q = scope.props.optionProps[i], v = q.resolve({}); return { name: x, props: { text: o.label, label: o.label }, look: q.look(v.state, [...new Set([...v.status, ...(o.selected ? ['selected'] : [])])]), parts: { bar: parent.look }, states: o.selected ? ['selected'] : [], image, slots: {}, press: { press: q.activate } }; });
    }
    const { use, from, each, ...fills } = x, nodes = each ? (scope.props.slots || {})[each] || [] : [find(scope, from, use, at, kin)];
    return nodes.filter(d => d && d.shown).map(d => made(d, use, fills, parent));
  };
  const { use, from, each, ...fills } = composition.app;
  const tree = made({ key: 'app', props: root.props }, 'app', fills, null);
  const scroll = [...stage.querySelectorAll('[data-scroll]')].map(e => [e.scrollTop, e.scrollLeft]);
  stage.replaceChildren(...drawTree(components.app, tree, 'stack')); stage.firstChild.style.cssText += ';position:absolute;inset:0;color-scheme:' + app.visuals.scheme; settle();
  [...stage.querySelectorAll('[data-scroll]')].forEach((e, i) => { if (scroll[i]) [e.scrollTop, e.scrollLeft] = scroll[i]; });
  // what the contract tree has, shown, in Library or under it, and the composition gave no place
  const left = []; const look = (n, slot) => { if (!n.shown) return; if (!placed.has(n.key)) left.push((at.get(n.key) || {}).contract + ' ' + (namesOf(n, '', at).filter(Boolean).join() || slot) + ' (' + n.props.component + ')'); Object.entries(n.props.slots || {}).forEach(([s, l]) => l.forEach(k => look(k, s))); };
  Object.entries(root.props.slots).forEach(([s, l]) => s !== 'deck' && l.forEach(k => look(k, s)));
  window.left = [...new Set(left)]; window.noTreeList = [...(window.noTree || [])];
}
