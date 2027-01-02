// draws any of the trees: motion/tree.js with what the player needed on top (use, give, let, icon, slider, clock, off, shift, moves ...)
const h = React.createElement, px = v => typeof v === 'number' ? v + 'px' : v;
const get = (s, sc) => s.slice(1).split('.').reduce((x, k) => x == null ? x : x[k], sc);
const len = v => typeof v === 'number' ? v + 'px' : v;
export function val(x, sc) {
  if (typeof x === 'string' && x[0] === '$') return get(x, sc);
  if (Array.isArray(x)) return x.map(y => val(y, sc));
  if (!x || typeof x !== 'object') return x;
  if ('if' in x) return val(x.if, sc) ? val(x.then, sc) : val(x.else, sc);
  if ('is' in x) { const [a, b] = val(x.is, sc); return a === b; }
  if ('not' in x) return !val(x.not, sc); if ('all' in x) return x.all.every(y => val(y, sc)); if ('any' in x) return x.any.map(y => val(y, sc)).find(Boolean);
  if ('sum' in x) return val(x.sum, sc).reduce((a, b) => a + (+b || 0), 0);
  if ('less' in x) { const [a, b] = val(x.less, sc); return typeof a === 'string' && a.endsWith('%') ? `calc(${a} - ${len(+b || 0)})` : a - (+b || 0); }
  if ('clock' in x) { const t = +val(x.clock, sc) || 0; return Math.floor(t / 60000) + ':' + String(Math.floor(t / 1000) % 60).padStart(2, '0'); }
  if ('by' in x) { const k = Math.max(0, Math.min(1, (+val(x.by, sc) || 0) * (x.times === undefined ? 1 : +val(x.times, sc) || 0))), a = val(x.from, sc), b = val(x.to, sc); return a + (b - a) * k; }
  return Object.fromEntries(Object.entries(x).map(([k, y]) => [k, val(y, sc)]));
}
const KINDS = ['box', 'row', 'column', 'stack', 'scroll', 'grid', 'text', 'icon', 'slider'];
const START = { start: 'insetInlineStart', end: 'insetInlineEnd' };
export function draw(node, trees, env, given) {
  const t = trees[node.props.component]; if (!t) return h('div', { key: node.key, 'data-none': node.props.component });
  const p = { ...env.propsOf(node), ...given };
  return root(t, { ...env.scopeOf(node), ...(given || {}).around, p }, node, trees, env, node.key);
}
function root(t, sc, node, trees, env, key) { const S = { ...sc }; if (S.wear) S.l = { ...S.l, ...S.wear }; for (const [k, x] of Object.entries(t.let || {})) S[k] = val(x, S); return piece(t, S, node, trees, env, key); }
function kids(list, sc, node, trees, env) {
  return list.flatMap((t, i) => {
    if (t.slot) { const from = t.of ? val(t.of, sc).slots : sc.p.slots, give = t.give && val(t.give, sc), L = (from[val(t.slot, sc)] || []).slice(val(t.from, sc) || 0, t.to ? val(t.to, sc) : undefined).filter(n => n.shown !== false).map(n => draw(n, trees, env, { ...give, around: { peek: sc.peek, ...(t.wear ? { wear: val(t.wear, sc) } : {}) } }));
      return t.square ? L.map((x, k) => h('div', { key: 's' + k, style: { minWidth: val(t.square, sc), minHeight: val(t.square, sc), display: 'flex', alignItems: 'center', justifyContent: 'center' } }, x)) : L; }
    if (t.use) return [root(trees[t.use], { ...sc, ...env.partScope(t.use, node), p: val(t.give, sc) || {} }, node, trees, env, t.use)];
    if (t.each) return (val(t.each, sc) || []).map((x, k) => piece(t.do, { ...sc, [t.as]: x }, node, trees, env, t.as + k));
    if ('if' in t && !KINDS.some(k => k in t)) { const b = val(t.if, sc) ? t.then : t.else; return b ? kids([b], sc, node, trees, env).map((x, k) => React.cloneElement(x, { key: 'if' + i + (x.key ?? k) })) : []; }
    return [piece(t, sc, node, trees, env, i)];
  });
}
function piece(t, sc, node, trees, env, key) {
  const kind = KINDS.find(k => k in t), leaf = kind === 'text' || kind === 'icon', s = {}, V = k => val(t[k], sc), size = leaf ? null : V('size'), a = {};
  s.boxSizing = 'border-box'; s.position = 'relative';
  if (kind === 'row' || kind === 'column') { s.display = 'flex'; s.flexDirection = kind; if (t.flow) s.flexDirection = V('flow'); s.minHeight = 0; s.minWidth = 0; if (kind === 'row') s.flex = 'none'; }
  if (kind === 'box' && (t.align || t.centre)) s.display = 'flex';
  if (kind === 'stack') s.isolation = 'isolate';   // what lies over what is the order in the tree; nothing in it reaches out
  if (kind === 'scroll') { s.overflowY = 'auto'; s.minHeight = 0; }
  if (kind === 'grid') { s.display = 'grid'; s.gridTemplateColumns = 'repeat(' + V('columns') + ',minmax(0,1fr))'; }
  if (kind === 'text') { const L = +V('lines'); Object.assign(s, { fontSize: px(V('size')), fontWeight: V('weight'), fontFamily: V('font'), fontStretch: V('fontStretch'), lineHeight: V('lineHeight'), maxWidth: '100%', textWrap: L === 1 ? undefined : 'pretty' });
    if (L === 1) Object.assign(s, { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }); else if (L > 1) Object.assign(s, { overflow: 'hidden', display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: L }); }
  if (kind === 'icon') Object.assign(s, { fontFamily: 'Material Symbols Rounded', fontSize: px(V('size')), lineHeight: 1, fontFeatureSettings: "'liga'" });
  if (size === 'fill') Object.assign(s, { position: 'absolute', inset: 0 }); else if (size === 'none') s.display = 'contents';
  else if (size) { for (const k of ['height', 'width', 'minHeight', 'minWidth', 'maxWidth']) if (size[k] !== 'content' && size[k] != null) s[k] = px(size[k]); if (size.height != null || size.width != null) s.flex = 'none'; }
  const at = V('at'); if (at) { s.position = 'absolute'; Object.entries(at).forEach(([k, v]) => { if (v != null) s[START[k] || k] = px(v); }); }
  if (t.grow && V('grow')) Object.assign(s, { flex: 1 }); if (t.square) s.aspectRatio = 1; if (t.full) s.height = '100%'; if (t.wide) s.width = '100%'; if (t.stretch) { s.alignSelf = 'stretch'; s.flex = 'none'; s.display = 'flex'; s.alignItems = 'center'; }
  if (t.fill) s.background = V('fill'); if (t.color) s.color = V('color'); if (t.textSize) s.fontSize = px(V('textSize')); if (t.shadow) s.boxShadow = V('shadow') || 'none'; if (t.line) s.borderBottom = '1px solid ' + V('line');
  if (t.radius !== undefined) s.borderRadius = [].concat(V('radius')).map(px).join(' ');
  if (t.opacity !== undefined) s.opacity = V('opacity'); if (t.scale !== undefined) s.transform = 'scale(' + V('scale') + ')'; if (t.origin) s.transformOrigin = '50% 0';
  if (t.shift) s.transform = 'translate(' + V('shift').map(px).join(',') + ')';
  if (t.pad !== undefined) s.padding = [].concat(V('pad')).map(px).join(' '); if (t.padTop !== undefined) s.paddingTop = px(V('padTop')); if (t.gap !== undefined) s.gap = px(V('gap')); if (t.margin && V('margin')) s.margin = V('margin'); if (t.endRoom) s.marginInlineEnd = px(V('endRoom'));
  if (t.align) s.alignItems = V('align'); if (t.centre) s.justifyContent = 'center'; if (t.justify) s.justifyContent = V('justify'); if (t.direction) a.dir = V('direction'); if (t.clip && V('clip')) s.overflow = 'hidden'; if (t.hidden && V('hidden')) s.visibility = 'hidden'; if (t.layer) s.willChange = 'transform';
  if (t.clipTop !== undefined) s.clipPath = 'inset(' + px(V('clipTop')) + ' 0px 0px 0px)'; if (t.sticky !== undefined) { s.position = 'sticky'; s.top = px(t.sticky); s.zIndex = 2; }
  if (t.passes) s.pointerEvents = 'none'; else if (at || size === 'fill') s.pointerEvents = 'auto';
  if (t.off && V('off')) { s.pointerEvents = 'none'; a.inert = ''; }
  if (t.name) a['data-piece'] = V('name'); if (t.item) a['data-item-id'] = V('item'); if (t.current && V('current')) a['aria-current'] = 'true';
  const press = t.press || t.onPress; if (press) { const ev = val(press, sc), f = typeof ev === 'function' ? ev : node.props.on && node.props.on[ev]; if (f || node.props.activate && ev === 'press') { s.cursor = 'pointer'; a.onClick = e => { e.stopPropagation(); f ? f(undefined, e) : node.props.activate(e); }; if (node.props.label) a['aria-label'] = node.props.label; } }
  const m = V('measure'), refs = [];
  if (m) refs.push(el => el && node.props.measure(m, el.firstElementChild ? el.scrollHeight : 0));
  if (t.scroller) refs.push(el => el && env.scroller(node, el)); if (t.forwardsScroll) refs.push(el => el && env.forwards(node, el));
  if (t.moves) { const M = sc.motions, k = V('name'); refs.push(el => env.moves(el, M, node.key + '/' + k)); }
  if (refs.length) a.ref = el => refs.forEach(f => f(el));
  if (kind === 'slider') { const max = +V('max') || 1, v = +V('slider') || 0, th = V('thumb'); return h('div', { key, role: 'slider', 'aria-label': V('label'), style: { height: th, position: 'relative' } }, h('div', { style: { position: 'absolute', left: 0, right: 0, top: (th - V('line')) / 2, height: V('line'), borderRadius: V('line'), background: V('track') } }), h('div', { style: { position: 'absolute', left: `calc((100% - ${th}px) * ${Math.min(1, v / max)})`, top: 0, width: th, height: th, borderRadius: '50%', background: V('fill') } })); }
  return h('div', { key, style: s, ...a }, leaf ? V(kind) : kids(t[kind], sc, node, trees, env));
}
