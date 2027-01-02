// The basic pieces, for the web: all that a platform would write. draw(tree, component) → element.
const SIDES = { top: 'top', bottom: 'bottom', start: 'insetInlineStart', end: 'insetInlineEnd' };
const FLEX = { start: 'flex-start', end: 'flex-end', center: 'center', stretch: 'stretch' };
const KINDS = ['row', 'column', 'stack', 'grid', 'text', 'icon', 'image', 'field', 'box', 'slot', 'use'];
const PLACE = ['at', 'grow', 'sticky', 'opacity', 'if', 'each', 'use', 'look'];
const px = v => typeof v === 'number' ? v + 'px' : Array.isArray(v) ? v.map(px).join(' ') : v;
const there = v => v !== undefined && v !== null && v !== '' && v !== false;

// ── values: "@look", "$prop", "%state", sums of them, and if / then / else
const dig = (o, path) => path.split('.').reduce((x, k) => x == null ? undefined : Array.isArray(x) ? x[k % x.length] : x[k], o);
export function value(v, c) {
  if (v && typeof v === 'object' && 'if' in v) return value(holds(v.if, c) ? v.then : v.else, c);
  if (v && typeof v === 'object' && v.percent) return value(v.percent, c) + '%';
  if (Array.isArray(v)) return v.map(x => value(x, c));
  if (typeof v !== 'string' || !/^-?[@$%#]/.test(v)) return v;
  if (v.includes('+')) return v.split('+').reduce((n, x) => n + +value(x, c), 0);
  if (v[0] === '-') return -value(v.slice(1), c);
  const k = v.slice(1).replace(/\((.+?)\)/, (_, x) => value(x, c));
  if (v[0] === '#') return (c.slots[k] || []).length || null;   // how many a slot holds
  return v[0] === '$' ? dig(c.props, k) : v[0] === '%' ? c.states.includes(k) : dig(c.look, k) ?? dig(c.parts, k);
}
function holds(t, c) {
  if (t[0] === '!') return !holds(t.slice(1), c);
  const [, a, op, b] = /^(.+?)(?:([=>])(.+))?$/.exec(t), x = value(a, c);
  return !op ? there(x) : op === '=' ? String(x) === b : +x > +value(b, c);
}

// ── what a piece may say about its size, its look and its place
function style(t, c, el, parent) {
  const s = el.style, g = k => value(t[k], c), set = (k, v) => { if (there(v)) s[k] = px(v); };
  ['width', 'minWidth', 'height', 'minHeight', 'color', 'opacity', 'margin', 'gap'].forEach(k => set(k, k === 'opacity' ? String(g(k) ?? '') : k === 'height' && t.height === '1 line' ? '1lh' : g(k)));
  set('padding', g('pad')); set('paddingInline', g('padX')); set('paddingBlock', g('padY')); set('paddingInlineStart', g('padStart')); set('paddingInlineEnd', g('padEnd')); set('paddingTop', g('padTop')); set('paddingBottom', g('padBottom'));
  set('background', g('fill')); set('borderRadius', g('radius')); set('boxShadow', g('shadow') || (t.edge && '0 -1px 0 ' + g('edge')));
  set('fontFamily', g('font')); set('fontSize', g('size')); s.fontWeight = g('weight') ?? ''; set('letterSpacing', g('spacing')); set('lineHeight', g('line')); set('textAlign', g('alignText')); set('fontVariantNumeric', g('figures'));
  if (t.clip) s.overflow = 'hidden';
  if (t.square) s.aspectRatio = '1'; if (t.aspect) s.aspectRatio = g('aspect');
  if (t.grey) s.backdropFilter = 'grayscale(1)';
  if (t.turned) s.transform = 'rotate(' + (g('turned') || 0) + 'deg)';
  s.boxSizing = 'border-box';
  place(t, c, el, parent);
}
function place(t, c, el, parent) {
  const s = el.style;
  if (t.at) {
    s.position = 'absolute';
    for (const [k, v] of Object.entries(t.at)) if (v !== null) s[SIDES[k]] = px(value(v, c) ?? 'auto');
    if (!('start' in t.at) && !('end' in t.at)) s.left = s.right = '0';
    if (!('top' in t.at) && !('bottom' in t.at)) s.top = s.bottom = '0';
  } else if (parent === 'stack') { s.gridArea = '1 / 1'; s.minWidth = '0'; }
  if (parent === 'row' || parent === 'column') { s.flex = t.grow ? t.grow + ' 1 0' : t.shrink ? '0 1 ' + px(value(t.width, c)) : 'none'; if (t.grow || t.shrink || parent === 'column') s.minWidth = s.minWidth || '0'; if (t.grow) s.minHeight = '0'; }
  if (t.sticky) { s.position = 'sticky'; s.top = '0'; s.zIndex = 2; }
  if (t.opacity !== undefined) s.opacity = value(t.opacity, c);
}

const MAKE = {
  row: t => ({ display: 'flex', alignItems: FLEX[t.align] || 'stretch', flexWrap: t.wrap ? 'wrap' : '' }),
  column: t => ({ display: 'flex', flexDirection: 'column', alignItems: FLEX[t.align] || 'stretch' }),
  stack: () => ({ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', position: 'relative' }),
  grid: () => ({ display: 'grid' }), box: () => ({})
};
const LEAF = {
  text(t, c, el) { el.dir = 'auto'; el.textContent = value(t.text, c) ?? ''; const n = value(t.lines, c);
    Object.assign(el.style, n === 1 ? { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: '0', flexShrink: 1 } : n ? { display: '-webkit-box', webkitBoxOrient: 'vertical', webkitLineClamp: n, overflow: 'hidden', overflowWrap: 'anywhere' } : {});
    const short = value(t.orElse, c); if (short) later(() => { const box = el.closest('[data-fits]'); if (!box) return;   // the whole row, were nothing in it cut short
      const full = [...box.children].reduce((n, x) => n + [x, ...x.querySelectorAll('div')].filter(y => !y.childElementCount).reduce((m, y) => m + Math.max(0, y.scrollWidth - y.clientWidth), x.offsetWidth), 0) + (box.children.length - 1) * parseFloat(getComputedStyle(box).columnGap || 0);
      if (full > box.clientWidth) el.textContent = short; }); },
  icon(t, c, el) { el.className = 'ms'; el.setAttribute('aria-hidden', 'true'); el.textContent = value(t.icon, c) ?? ''; el.style.fontVariationSettings = "'FILL' " + (value(t.filled, c) ? 1 : 0); },
  image(t, c, el) { const i = value(t.image, c); if (i) el.style.background = c.image(i); },
  field(t, c, el) { el.value = value(t.field, c) ?? ''; el.placeholder = value(t.hint, c) ?? ''; el.style.setProperty('--placeholder-ink', value(t.hintColor, c)); Object.assign(el.style, { border: 0, outline: 0, padding: 0, background: 'transparent', color: 'inherit', font: 'inherit' }); }
};
let jobs = []; const later = f => jobs.push(f);
export const settle = () => { jobs.forEach(f => f()); jobs = []; };

// ── a tree drawn: → elements (none, where its `if` doesn't hold; several, for a slot or an `each`)
export function draw(t, c, parent = null, extra = null) {
  if (t.if && !holds(t.if, c)) return [];
  if (t.each) { let at = 0; return (value(t.each, c) || []).flatMap(x => { const { each, ...one } = t, r = draw(one, { ...c, props: { ...c.props, ...x }, from: at }, parent); at += x.count || 0; return r; }); }
  if (t.slot) {
    let kids = c.slots[t.slot] || [];
    if (c.from !== undefined) kids = kids.slice(c.from, c.from + c.props.count);
    if (t.first) kids = kids.slice(0, value(t.first, c));
    const over = o => Object.fromEntries(Object.entries(o || {}).map(([a, v]) => [a, value(v, c)]));
    return kids.flatMap((k, i) => component({ ...k, look: { ...k.look, ...over(t.wear) }, props: { ...k.props, nth: i, last: i === kids.length - 1, ...over(t.give) } }, parent, t, c));
  }
  if (t.use) {
    const own = Object.fromEntries(Object.entries(t).filter(([k]) => !PLACE.includes(k)).map(([k, v]) => [k, value(v, c)]));
    return component({ ...c, name: t.use, look: t.look ? c.parts[t.look] || {} : c.look, props: { ...c.props, ...own }, press: {}, from: undefined }, parent, t, c);
  }
  const kind = KINDS.find(k => k in t), el = document.createElement(kind === 'field' ? 'input' : kind === 'icon' ? 'span' : 'div');
  let inner = el;
  if (MAKE[kind]) Object.assign(el.style, MAKE[kind](t));
  if (t.justify) el.style.justifyContent = FLEX[value(t.justify, c)];
  style(t, c, el, parent);
  if (t.scroll) {   // what scrolls is the box; its content lies in it with the padding
    inner = el.cloneNode(); ['position', 'top', 'left', 'right', 'bottom', 'height', 'flex', 'opacity', 'gridArea'].forEach(k => inner.style[k] = ''); el.style.padding = '0'; el.style.display = 'block';
    Object.assign(inner.style, t.scroll === 'y' ? { minHeight: '100%' } : { width: 'max-content', minWidth: '100%' }); el.style.overflow = t.scroll === 'y' ? 'hidden auto' : 'auto hidden'; el.style.scrollbarWidth = 'none'; el.style.isolation = 'isolate'; el.appendChild(inner); el.dataset.scroll = t.scroll;
  }
  if (LEAF[kind]) LEAF[kind](t, c, el);
  else inner.append(...(t[kind] || []).flatMap(x => draw(x, c, kind)));
  if (kind === 'grid') later(() => { const gap = value(t.gap, c), w = el.clientWidth - 2 * (value(t.inside, c) || 0) - parseFloat(getComputedStyle(el).paddingLeft) - parseFloat(getComputedStyle(el).paddingRight), max = value(t.columnMax, c); el.style.gridTemplateColumns = `repeat(${Math.max(1, Math.ceil((w + gap) / (max + gap)))}, minmax(0, 1fr))`; });
  if (c.props.key !== undefined && kind === 'column' && c.from !== undefined) el.dataset.group = c.props.key;
  if (t.press && there(c.look.contentOpacity) && c.look.contentOpacity !== 1) el.style.opacity = c.look.contentOpacity;
  if (t.fits) el.dataset.fits = '';
  if (t.keepsInView) later(() => { const x = el.querySelector('[data-' + t.keepsInView + ']'); if (!x) return; const a = x.getBoundingClientRect(), b = el.getBoundingClientRect(), m = parseFloat(x.style.marginInline) || 0; if (a.right + m > b.right) el.scrollLeft += a.right + m - b.right; else if (a.left - m < b.left) el.scrollLeft -= b.left - a.left + m; });
  const act = t.press && c.press && c.press[t.press];
  if (act) { el.setAttribute('role', 'button'); el.tabIndex = 0; if (c.props.label) el.setAttribute('aria-label', c.props.label); el.style.cursor = 'pointer'; el.onclick = e => { e.stopPropagation(); act(e, c, el); }; }
  return [el];
}
// a component: its own tree, placed as its holder says
let trees = {}, nameOf = x => x;
export const setTrees = (t, kin) => { trees = t; nameOf = kin; };
function component(n, parent, holder, hc) {
  const name = nameOf(n.name), tree = trees[name]; if (!tree) { (window.noTree = window.noTree || new Set()).add(n.name); return []; }
  const els = [].concat(tree).flatMap(x => draw(x, n, parent)).slice(0, 1);
  els.forEach(el => { el.dataset.of = n.name; n.states.forEach(x => el.dataset[x] = ''); if (holder) held(holder, hc, el, parent); });
  return els;
}
// what its holder says of a component, over what it says itself
function held(t, c, el, parent) {
  const s = el.style;
  if (t.at || t.grow || t.shrink || t.sticky) { const width = s.width; place(t, c, el, t.at ? parent : t.grow || t.shrink ? parent : null); if (t.grow) s.width = width; }
  if (!t.slot) { if (t.opacity !== undefined) s.opacity = value(t.opacity, c); return; }
  ['width', 'height', 'opacity'].forEach(k => { if (t[k] !== undefined) s[k] = k === 'opacity' ? value(t[k], c) : px(value(t[k], c)); });
  if (t.padX) s.marginInline = px(value(t.padX, c));
}
