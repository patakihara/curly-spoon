// The basic pieces, for the web: all a platform writes. A tree → what should be there (plain objects) → the page, where only what
// differs is changed, so a thing keeps its element, its scroll and its focus.
import { value, test } from './values.js';
const FLEX = { start: 'flex-start', end: 'flex-end', center: 'center', stretch: 'stretch' };
const KINDS = ['row', 'column', 'stack', 'grid', 'text', 'icon', 'image', 'field', 'box'];
const PLACED = new Set(['if', 'at', 'grow', 'shrink', 'width', 'height', 'opacity', 'sticky', 'padX', 'use', 'look', 'slot', 'name']);
const px = v => typeof v === 'number' ? v + 'px' : Array.isArray(v) ? v.map(px).join(' ') : v;
const there = v => v !== undefined && v !== null && v !== '' && v !== false;
const size = v => v === 'line' ? '1lh' : v === 'full' ? '100%' : px(v);
// what a piece says → what it is in CSS: always from the start side, so right-to-left needs nothing more
const CSS = { minWidth: 'min-width', minHeight: 'min-height', color: 'color', margin: 'margin', gap: 'gap', pad: 'padding', padX: 'padding-inline', padY: 'padding-block', padStart: 'padding-inline-start', padEnd: 'padding-inline-end', padTop: 'padding-top', padBottom: 'padding-bottom',
  fill: 'background', shadow: 'box-shadow', font: 'font-family', size: 'font-size', spacing: 'letter-spacing', line: 'line-height', figures: 'font-variant-numeric', alignText: 'text-align' };
const PLAIN = { weight: 'font-weight', aspect: 'aspect-ratio', scale: 'scale' };
const CSSK = Object.entries(CSS), PLAINK = Object.entries(PLAIN);
let mirrored = [], image = x => x;
export const setting = o => { mirrored = o.mirrored; image = o.image; };

function place(t, c, s, parent) {
  if (t.at) {
    s.position = 'absolute'; const a = t.at, v = k => size(value(a[k], c) ?? 'auto');
    if ('top' in a) s.top = v('top'); if ('bottom' in a) s.bottom = v('bottom'); if (!('top' in a) && !('bottom' in a)) s.top = s.bottom = '0';
    if ('start' in a) s['inset-inline-start'] = v('start'); if ('end' in a && a.end !== null) s['inset-inline-end'] = v('end'); if (!('start' in a) && !('end' in a)) s['inset-inline'] = '0';
  } else if (parent === 'stack') { s['grid-area'] = '1/1'; s['min-width'] ??= '0'; }
  if (parent === 'row' || parent === 'column') {
    s.flex = t.grow ? t.grow + ' 1 0' : t.shrink ? '0 1 ' + (size(value(t.width, c)) || 'auto') : s.flex || 'none';
    if (t.grow || t.shrink || parent === 'column') s['min-width'] ??= '0'; if (t.grow) s['min-height'] ??= '0';
  }
  if (t.sticky) { s.position = 'sticky'; s.top = '0'; s['z-index'] = 2; }
  if (t.opacity !== undefined) s.opacity = value(t.opacity, c);
  for (const k of ['width', 'height']) if (t[k] !== undefined) { const v = value(t[k], c); if (there(v)) s[k] = size(v); }
}
const node = (key, s, kids = []) => ({ key, s, kids, attrs: {}, text: null, on: null, later: null });

export function draw(t, c, parent, key) {
  if (t.if !== undefined && !test(t.if, c)) return [];
  if (t.each) { const { each, ...one } = t; return (value(each, c) || []).flatMap((x, i) => draw(one, Object.assign(Object.create(c), { each: x, nth: i }), parent, key + i)); }
  if (t.slot) {
    let kids = c.places[t.slot] || []; if (t.first) kids = kids.slice(0, value(t.first, c));
    const last = kids.length - 1; let wear = null, give = null;
    if (t.wear) { wear = {}; for (const k in t.wear) wear[k] = value(t.wear[k], c); } if (t.give) { give = {}; for (const k in t.give) give[k] = value(t.give[k], c); }
    return kids.map((k, i) => component(k, { nth: i, last: i === last, wear, give, t, c, parent })).filter(Boolean);
  }
  if (t.use) {
    const props = {}; for (const k in t) if (!PLACED.has(k) || k === 'padX') props[k] = value(t[k], c);
    const k = c.inner(t.use, props); k.id = key; return [component(k, { nth: 0, last: true, wear: null, give: null, t, c, parent })].filter(Boolean);
  }
  const kind = KINDS.find(k => k in t), s = {}, v = node(key, s);
  if (kind === 'row' || kind === 'column') { s.display = 'flex'; if (kind === 'column') s['flex-direction'] = 'column'; s['align-items'] = FLEX[t.align] || 'stretch'; if (t.wrap) s['flex-wrap'] = 'wrap'; }
  else if (kind === 'stack') { s.display = 'grid'; s['grid-template-columns'] = 'minmax(0,1fr)'; s.position = 'relative'; }
  else if (kind === 'grid') s.display = 'grid';
  if (t.justify) s['justify-content'] = FLEX[value(t.justify, c)];
  for (const [k, p] of CSSK) if (t[k] !== undefined) { let x = value(t[k], c); if (typeof x === 'string' && /^(\S+px|0) (\S+px|0) (\S+px|0) (\S+px|0)$/.test(x)) x = x.split(' '); if (there(x)) if (Array.isArray(x) && x.length === 4) { s[p + '-block'] = px(x[0]) + ' ' + px(x[2]); s[p + '-inline'] = px(x[3]) + ' ' + px(x[1]); } else s[p] = px(x); }   // four sides: the second is the end side
  for (const [k, p] of PLAINK) if (t[k] !== undefined) { const x = value(t[k], c); if (there(x)) s[p] = x; }
  if (t.radius !== undefined) { const r = value(t.radius, c); if (Array.isArray(r)) ['start-start', 'start-end', 'end-end', 'end-start'].forEach((k, i) => s['border-' + k + '-radius'] = px(r[i])); else if (there(r)) s['border-radius'] = px(r); }
  if (t.edge) s['box-shadow'] = '0 -1px 0 ' + value(t.edge, c);
  if (t.clip) s.overflow = 'hidden'; if (t.grey) s['backdrop-filter'] = 'grayscale(1)';
  place(t, c, s, parent);
  if (t.inert !== undefined && test(t.inert, c)) v.attrs.inert = '';   // seen, but nothing in it answers
  if (t.reads) v.attrs.dir = value(t.reads, c);   // the way it runs, where that isn't the language's: a player's buttons
  if (t.name) v.attrs['data-piece'] = c.name + '.' + t.name; if (t.reports) v.attrs['data-reports'] = t.reports;
  if (kind === 'text') {
    v.attrs.dir = 'auto'; v.text = value(t.text, c) ?? ''; const n = value(t.lines, c);
    if (n === 1) Object.assign(s, { 'white-space': 'nowrap', overflow: 'hidden', 'text-overflow': 'ellipsis', 'min-width': '0' }, t.grow ? {} : { flex: '0 1 auto' });
    else if (n) Object.assign(s, { display: '-webkit-box', '-webkit-box-orient': 'vertical', '-webkit-line-clamp': n, overflow: 'hidden', 'overflow-wrap': 'anywhere' });
    const short = value(t.orElse, c); if (short) v.later = el => shorten(el, short);
  } else if (kind === 'icon') {
    const g = value(t.icon, c) ?? ''; v.tag = 'span'; v.attrs.class = 'ms'; v.attrs['aria-hidden'] = 'true'; v.text = g; s['font-variation-settings'] = "'FILL' " + (value(t.filled, c) ? 1 : 0);
    if (mirrored.includes(g)) v.attrs['data-mirror'] = ''; const r = value(t.turned, c); if (r) s.rotate = r + 'deg';
  } else if (kind === 'image') { const i = value(t.image, c); if (i) s.background = image(i); }
  else if (kind === 'field') { v.tag = 'input'; v.value = value(t.field, c) ?? ''; v.attrs.placeholder = value(t.hint, c) ?? ''; v.attrs.tabindex = -1; v.attrs.class = 'field'; s['--hint'] = value(t.hintColor, c); }
  else {
    const list = t[kind], kids = []; for (let i = 0; i < list.length; i++) kids.push(...draw(list[i], c, kind, i));
    v.kids = kids;
  }
  if (kind === 'grid') { const gap = value(t.gap, c), max = value(t.columnMax, c), inside = 2 * (value(t.inside, c) || 0); v.later = el => { const st = getComputedStyle(el), w = el.clientWidth - inside - parseFloat(st.paddingLeft) - parseFloat(st.paddingRight), cols = `repeat(${Math.max(1, Math.ceil((w + gap) / (max + gap)))},minmax(0,1fr))`; if (el.__cols !== cols) el.style.gridTemplateColumns = el.__cols = cols; }; }
  if (t.scroll) {   // what scrolls is the box; its content lies in it with the padding
    const o = {}, y = t.scroll === 'y'; for (const k of ['position', 'top', 'bottom', 'inset-inline', 'inset-inline-start', 'inset-inline-end', 'height', 'width', 'flex', 'opacity', 'grid-area', 'min-width', 'min-height']) if (k in s) { o[k] = s[k]; delete s[k]; }
    Object.assign(s, y ? (t.reports ? {} : { 'min-height': '100%' }) : { width: 'max-content', 'min-width': '100%' }); Object.assign(o, { overflow: y ? 'hidden auto' : 'auto hidden', 'scrollbar-width': 'none', isolation: 'isolate' });
    const outer = node(key, o, [v]); outer.attrs = v.attrs; v.attrs = {}; v.key = 0; if (t.keepsInView) outer.later = el => inView(el, t.keepsInView); return [outer];
  }
  if (t.fits) v.attrs['data-fits'] = '';
  if (t.press) pressed(t, c, s, v);
  if (t.shows) { s.position ??= 'relative'; v.kids.push(layer(c.look)); }
  return [v];
}

// what can be pressed: the innermost one under the pointer. Its look says how it shows that, in each state
function pressed(t, c, s, v) {
  if (t.press === 'go') { v.attrs['data-go'] = c.nth; v.attrs.role = 'button'; v.attrs.tabindex = 0; s.cursor = 'pointer'; return; }   // a letter: own behaviour, it asks nothing of core
  const L = t.feels ? c.feels(t.feels) : c.look, k = c.live; if (!c.press[t.press] && !(t.press in c.press) || !k) return;
  v.press = c; v.attrs.role = 'button'; v.attrs['data-press'] = ''; v.attrs.tabindex = k.enabled && t.keys !== false ? 0 : -1; if (!k.enabled) v.attrs['aria-disabled'] = 'true'; const label = c.called; if (label) v.attrs['aria-label'] = label;
  s.cursor = L.cursor || 'default'; if (there(L.contentOpacity) && L.contentOpacity !== 1) s.opacity = L.contentOpacity;
  s.outline = (L.focusRingWidth ?? 2) + 'px solid ' + (L.focusRing || 'transparent'); s['outline-offset'] = (L.focusRingOffset ?? -2) + 'px';
  if (!s.position) s.position = 'relative';
  if (!shows(c)) { s.isolation = 'isolate'; v.kids.unshift(layer(L, true)); }
}
const said = new WeakMap();   // whether a tree names the piece that answers the finger
const shows = c => { const t = c.tree; if (!said.has(t)) said.set(t, JSON.stringify(t).includes('"shows"')); return said.get(t); };
const layer = (L, under) => { const a = L.stateLayer || 0, tint = L.stateLayerColor && L.stateLayerColor !== 'content' ? L.stateLayerColor : 'currentColor';
  return node('layer', { position: 'absolute', inset: '0', 'border-radius': 'inherit', 'pointer-events': 'none', 'z-index': under ? -1 : undefined, background: a ? `color-mix(in srgb,${tint} ${Math.round(a * 1000) / 10}%,transparent)` : 'transparent' }); };

let TREES = {};
export const setTrees = t => { TREES = t; };
// a component: its tree, with what the place it is in says of it laid over it
export function component(k, o) {
  const T = TREES[k.tree]; if (!T) { missing.add(k.name); return null; }
  const c = Object.create(k); c.props = o.give || o.nth || o.last !== undefined ? { ...k.props, nth: o.nth, ...o.give } : k.props; c.tree = T;
  if (o.wear) c.look = { ...k.look, ...o.wear }; if (o.last) c.states = [...k.states, 'last'];
  let v = null; for (const x of Array.isArray(T) ? T : [T]) { v = draw(x, c, o.parent, k.id)[0]; if (v) break; } if (!v) return null;
  v.key = k.id; v.attrs['data-of'] = k.name; for (const x of k.states) v.attrs['data-' + x] = '';
  const t = o.t; if (t) {   // where it lies, as its holder says
    if (t.at || t.grow || t.shrink || t.sticky || t.width !== undefined || t.height !== undefined || t.opacity !== undefined) place(t.grow && v.s.width ? { ...t, width: undefined } : t, o.c, v.s, t.at || t.grow || t.shrink ? o.parent : null);
    if (t.slot && t.padX !== undefined) v.s['margin-inline'] = px(value(t.padX, o.c));
  }
  if (k.live) v.again = input => { k.at(input); return component(k, o); };
  return v;
}
export const missing = new Set();

// ── onto the page
const text = s => { let o = ''; for (const k in s) if (s[k] !== undefined && s[k] !== null) o += k + ':' + s[k] + ';'; return o; };
let later = [];
export const count = { made: 0, changed: 0 };
function put(v) {
  const el = document.createElement(v.tag || 'div'); count.made++; fresh(el, v, { s: '', attrs: {}, kids: [] });
  return el;
}
function fresh(el, v, was) {
  const css = text(v.s); if (css !== was.s) { el.style.cssText = css; el.__cols = null; if (was.s) count.changed++; } v.s = css;
  for (const k in v.attrs) if (was.attrs[k] !== v.attrs[k]) el.setAttribute(k, v.attrs[k]); for (const k in was.attrs) if (!(k in v.attrs)) el.removeAttribute(k);
  if (v.text !== null) { if (was.text !== v.text || el.__short) { el.textContent = v.text; el.__short = false; } } else if (v.value !== undefined) { if (el.value !== v.value) el.value = v.value; } else kids(el, v.kids, was.kids);
  el.__v = v; if (v.later) later.push([v.later, el]);
}
function kids(el, now, was) {
  const old = new Map(); for (const w of was) old.set(w.key, w);
  let at = el.firstChild;
  for (const v of now) {
    const w = old.get(v.key); let e;
    if (w && (w.tag || 'div') === (v.tag || 'div')) { old.delete(v.key); e = w.el; fresh(e, v, w); } else e = put(v);
    v.el = e; if (e === at) at = at.nextSibling; else el.insertBefore(e, at);
  }
  for (const w of old.values()) w.el.remove();
}
export function show(root, v) { kids(root, [v], root.__kids || []); root.__kids = [v]; const l = later; later = []; for (const [f, el] of l) f(el); }
// one component drawn again by itself: its look in another state
export function again(el, input) {
  const was = el.__v, v = was.again(input); v.el = el; const up = el.parentElement.__v; if (up) up.kids[up.kids.indexOf(was)] = v; fresh(el, v, was); const l = later; later = []; for (const [f, e] of l) f(e);
}
function shorten(el, short) {
  const box = el.closest('[data-fits]'); if (!box) return;   // the whole row, were nothing in it cut short
  const full = [...box.children].reduce((n, x) => n + [x, ...x.querySelectorAll('div')].filter(y => !y.childElementCount).reduce((m, y) => m + Math.max(0, y.scrollWidth - y.clientWidth), x.offsetWidth), 0) + (box.children.length - 1) * parseFloat(getComputedStyle(box).columnGap || 0);
  if (full > box.clientWidth) { el.textContent = short; el.__short = true; }
}
function inView(el, what) { const x = el.querySelector('[data-' + what + ']'); if (!x) return; const a = x.getBoundingClientRect(), b = el.getBoundingClientRect(), m = parseFloat(x.style.marginInline) || 0; if (a.right + m > b.right) el.scrollLeft += a.right + m - b.right; else if (a.left - m < b.left) el.scrollLeft -= b.left - a.left + m; }
// ── pointer and keys: one listener each for the whole page
export function listen(root, run) {
  const input = new WeakMap(), set = (el, p) => { const i = { ...(input.get(el) || {}), ...p }; input.set(el, i); let c = el; while (c && !(c.__v && c.__v.again)) c = c.parentElement; if (c && el.isConnected) again(c, i); }, of = e => e.target.closest && e.target.closest('[data-press]');
  let over = null, down = null; const on = (k, f, o) => root.addEventListener(k, f, o);
  const leave = () => { if (over) set(over, { hovered: false }); over = null; };
  on('pointerover', e => { if (e.pointerType === 'touch') return; const el = of(e); if (el === over) return; leave(); over = el; if (el) set(el, { hovered: true }); }); on('pointerleave', leave);
  on('pointerdown', e => { const el = of(e); if (el) { down = el; set(el, { pressed: true }); } }); addEventListener('pointerup', () => { if (down) set(down, { pressed: false }); down = null; });
  on('focusin', e => { const el = of(e); if (el === e.target) set(el, { focused: true, focusVisible: el.matches(':focus-visible') }); }); on('focusout', e => { const el = of(e); if (el === e.target) set(el, { focused: false, focusVisible: false }); });
  const go = (el, e) => { const c = el.__v.press; if (c.live.activatable && c.action) run(c.action, e, c); };
  on('click', e => { const g = e.target.closest('[data-go]'); if (g) return root.querySelectorAll('[data-piece$=".group"]')[g.dataset.go]?.scrollIntoView(); const el = of(e); if (el) go(el, e); }); on('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target === of(e)) { e.preventDefault(); go(e.target, e); } });
}
