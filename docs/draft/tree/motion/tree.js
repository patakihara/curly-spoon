// draws any of the trees: the only platform code here. One element per named piece.
const h = React.createElement, px = v => typeof v === 'number' ? v + 'px' : v;
const get = (s, sc) => s.slice(1).split('.').reduce((x, k) => x == null ? x : x[k], sc);
export function val(x, sc) {
  if (typeof x === 'string' && x[0] === '$') return get(x, sc);
  if (Array.isArray(x)) return x.map(y => val(y, sc));
  if (!x || typeof x !== 'object') return x;
  if ('if' in x) return val(x.if, sc) ? val(x.then, sc) : val(x.else, sc);
  if ('is' in x) { const [a, b] = val(x.is, sc); return a === b; }
  if ('less' in x) { const [a, b] = val(x.less, sc); return a - (+b || 0); }
  if ('by' in x) { const k = Math.max(0, Math.min(1, (+val(x.by, sc) || 0) * (x.times === undefined ? 1 : +val(x.times, sc) || 0))), a = val(x.from, sc), b = val(x.to, sc); return a + (b - a) * k; }
  return Object.fromEntries(Object.entries(x).map(([k, y]) => [k, val(y, sc)]));
}
const KINDS = ['box', 'row', 'column', 'stack', 'scroll', 'grid', 'text'];
export function draw(node, trees, env) {
  const t = trees[node.props.component]; if (!t) return h('div', { key: node.key, 'data-none': node.props.component });
  const p = env.propsOf(node), sc = { p, v: node.props.visuals || {}, f: node.props.partVisuals || {}, h: p.headerVisuals || {} };
  return piece(t, sc, node, trees, env, node.key);
}
function kids(list, sc, node, trees, env) {
  return list.flatMap((t, i) => {
    if (t.slot) return (node.props.slots[val(t.slot, sc)] || []).slice(val(t.from, sc) || 0, t.to ? val(t.to, sc) : undefined).filter(n => n.shown).map(n => draw(n, trees, env));
    if (t.each) return (val(t.each, sc) || []).map((x, k) => piece(t.do, { ...sc, [t.as]: x }, node, trees, env, t.as + k));
    if ('if' in t && !KINDS.some(k => k in t)) return val(t.if, sc) ? [piece(t.then, sc, node, trees, env, i)] : [];
    return [piece(t, sc, node, trees, env, i)];
  });
}
function piece(t, sc, node, trees, env, key) {
  const kind = KINDS.find(k => k in t), s = {}, V = k => val(t[k], sc), size = kind === 'text' ? null : V('size'), a = {};
  s.boxSizing = 'border-box'; s.position = 'relative';
  if (kind === 'row' || kind === 'column') { s.display = 'flex'; s.flexDirection = kind === 'row' ? 'row' : 'column'; s.minHeight = 0; }
  if (kind === 'scroll') { s.overflowY = 'auto'; s.minHeight = 0; }
  if (kind === 'grid') { s.display = 'grid'; s.gridTemplateColumns = 'repeat(' + V('columns') + ',minmax(0,1fr))'; }
  if (kind === 'text') { s.fontSize = px(V('size')); s.whiteSpace = 'nowrap'; s.overflow = 'hidden'; s.textOverflow = 'ellipsis'; }
  if (size === 'fill') Object.assign(s, { position: 'absolute', inset: 0 }); else if (size) { if (size.height !== 'content') s.height = px(size.height); s.width = px(size.width); if (size.height) s.flex = 'none'; }
  const at = V('at'); if (at) { s.position = 'absolute'; Object.entries(at).forEach(([k, v]) => { s[k] = px(v); }); }
  if (t.grow) Object.assign(s, { flex: 1, position: s.position }); if (t.square) s.aspectRatio = 1;
  if (t.fill) s.background = V('fill'); if (t.radius !== undefined) s.borderRadius = [].concat(V('radius')).map(px).join(' ');
  if (t.opacity !== undefined) s.opacity = V('opacity'); if (t.scale !== undefined) s.transform = 'scale(' + V('scale') + ')'; if (t.origin) s.transformOrigin = '50% 0';
  if (t.pad !== undefined) s.padding = [].concat(V('pad')).map(px).join(' '); if (t.padTop !== undefined) s.paddingTop = px(V('padTop')); if (t.gap !== undefined) s.gap = px(V('gap'));
  if (t.align) s.alignItems = t.align; if (t.centre) s.justifyContent = 'center'; if (t.clip) s.overflow = 'hidden'; if (t.hidden) s.visibility = 'hidden';
  if (t.clipTop !== undefined) s.clipPath = 'inset(' + px(V('clipTop')) + ' 0px 0px 0px)'; if (t.sticky !== undefined) { s.position = 'sticky'; s.top = px(t.sticky); s.zIndex = 2; }
  if (t.passes) s.pointerEvents = 'none'; else if (at || size === 'fill') s.pointerEvents = 'auto';
  if (t.name) a['data-piece'] = V('name'); if (t.item) a['data-item-id'] = V('item');
  if (t.onPress) a.onClick = e => { if (node.props.on[t.onPress]) { e.stopPropagation(); node.props.on[t.onPress](undefined, e); } };
  const m = V('measure'), refs = [];
  if (m) refs.push(el => el && node.props.measure(m, el.firstElementChild ? el.scrollHeight : 0));
  if (t.scroller) refs.push(el => el && env.scroller(node, el)); if (t.forwardsScroll) refs.push(el => el && env.forwards(node, el));
  if (refs.length) a.ref = el => refs.forEach(f => f(el));
  return h('div', { key, style: s, ...a }, kind === 'text' ? V('text') : kids(t[kind], sc, node, trees, env));
}
