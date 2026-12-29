// Backdrop Nav — LAYOUT
// Pure: state + design (+ shell measurements) → what to draw and how it moves. No pixels, no timers, no DOM.
// No size constants: sizes come from design through composition (a look, core/compose.js lookAt); config holds none.

import { getField } from './navigation.js';

const sheetLayer = config => config.layers.find(L => L.kind === 'sheet');

// facts about the current layout that design values may depend on (Condition env keys)
export function env(state, config, q) {
  const layout = q.layoutClass(state, config), S = sheetLayer(config);
  const open = !!(S && state.layers[S.id].open && layout === 'wide');
  return { layout, touch: !!state.device.touch, dir: q.dir ? q.dir(state, config) : 'ltr', sheet: !open ? 'none' : q.sideMode(state, config, S.id) === 'beside' ? 'beside' : 'over' };
}

// 18.0: sizes come from design through composition — look = compose.js lookAt(specs, composition, env)
//   places: { contract, page, within } as composition matches them (within: the ancestor contracts, nearest first)
export const PEEK = { contract: 'header', page: null, within: ['sheetLayer'] };
export const NAVIGATION = { contract: 'navigation', page: null };
export const SHEET_LAYER = { contract: 'sheetLayer', page: null };
export const APP = { contract: 'app', page: null };
export const sizes = look => ({ railWidth: look.size(NAVIGATION, 'width'), sideSheetWidth: look.size(SHEET_LAYER, 'sideWidth'), placeholders: look.size(APP, 'placeholders') });   // core navigation's createModel sizes (wide look)
export const pageId = page => page.template || page.config.id;   // an opened page: its template (composition's page exceptions name it)
const backAt = page => ({ contract: 'backLayer', page: pageId(page), within: ['backdropPage'] });
// the contract a page is drawn as (api/contracts.js): an app-bar page with a sheet is a player page
export const pageContract = cfg => cfg.kind === 'backdrop' ? 'backdropPage' : cfg.sheet ? 'playerPage' : 'appBarPage';
const headerAt = (page, within = []) => page.config.kind === 'appBar'
  ? { contract: 'header', page: pageId(page), within: [pageContract(page.config), ...within] }
  : { contract: 'header', page: pageId(page), within: ['backLayer', 'backdropPage', ...within] };

export function geometry(state, config, q, look) {
  const wide = q.layoutClass(state, config) === 'wide', S = sheetLayer(config);
  const side = S ? q.sideMode(state, config, S.id) : null;
  const sheetOpen = !!(S && state.layers[S.id].open);
  const navigation = look.hire(NAVIGATION);
  const rail = wide ? look.size(NAVIGATION, 'width') : 0;
  const navFull = wide ? 0 : look.size(NAVIGATION, 'height'), navHeight = !wide && state.navigation.labelsHidden ? look.size(NAVIGATION, 'shortHeight') : navFull;   // the bar, shorter without its labels
  const peekHeight = wide || !S ? 0 : look.size(PEEK, 'height') + look.size(PEEK, 'gapBelow');   // the closed player above the bar, with the gap between them
  const width = state.device.width, height = state.device.height || look.size(APP, 'frameHeight');
  const contentWidth = width - rail - (wide && side === 'beside' && sheetOpen ? look.size(SHEET_LAYER, 'sideWidth') : 0);
  const contentHeight = height - navFull - peekHeight;   // (the page's own room stays as it is while the labels come and go)
  const floating = wide && S && !sheetOpen ? look.size(PEEK, 'margin') + look.size(PEEK, 'height') : 0;   // the floating peek
  const coveredBottom = q.covered(state, config).page ? 0 : navFull + peekHeight + floating;
  return { width, height, railWidth: rail, navHeight, peekHeight, contentWidth, contentHeight, coveredBottom, side, wide, navigation };
}

// back-layer regions (18.0: fixed) — header · actions · controls (the 'always' param-control rows) show concealed and expanded and
// stay put; panel (the 'expanded' rows) shows only expanded. An open More is the whole back layer: the panel holds it, at the top,
// and every other region fades out. A controls row whose when fails takes no room; without any left the controls fade out too, where they were
// a header with a detail shrinks from expandedHeight to height over the first (expandedHeight − height) of scroll (progress 0 → 1; collapse-first, 15.0)
const scrollOf = page => +getField(page, page.config.kind === 'appBar' ? 'scroll' : 'front.scroll') || 0;
const progressOf = (scroll, from, to) => from > to ? Math.max(0, Math.min(1, scroll / (from - to))) : 1;
// a back layer's panel scroll (collapse-first too): the header collapses by the larger of the two
const panelScroll = page => page.config.kind === 'backdrop' && page.back.expanded ? +page.back.scroll || 0 : 0;
export function barView(page, look, within = []) {
  const header = page.config.kind === 'appBar' ? page.config.header : page.config.back.header, at = headerAt(page, within);
  const h = look.size(at, 'height'), x = header.detail ? look.size(at, 'expandedHeight') || h : h, p = progressOf(Math.max(scrollOf(page), panelScroll(page)), x, h);   // from the scrolls only: expanding the back layer keeps the detail
  return { height: x - (x - h) * p, progress: p, distance: Math.max(0, x - h) };
}
// 15.0: scroll is collapse-first — 0 … distance collapses the bar (content still), beyond it the content scrolls
export function contentOffset(page, look, within = []) { return Math.max(0, scrollOf(page) - barView(page, look, within).distance); }
// the panel's own offset: its scroll past the collapse
export function panelOffset(page, look) { return Math.max(0, panelScroll(page) - barView(page, look).distance); }
export const BACK_REGIONS = ['header', 'actions', 'controls', 'panel'];
const controlRows = (page, look) => (page.config.back.controls || []).filter(r => holds(r.when, { env: look.env, page }));
function regionHeights(page, look, measured) {
  const B = page.config.back, at = backAt(page);
  return {
    header: barView(page, look).height,
    actions: (B.actions || []).length ? look.size(at, 'actionsHeight') : 0,
    controls: controlRows(page, look).length * look.size(at, 'basicHeight'),   // each controls row: the design's row height
    panel: has(page, 'panel') ? +((measured || {}).panel || 0) : 0,
  };
}
// the regions this back layer fills: from its config (an open More fills the panel)
const has = (page, region) => { const B = page.config.back; return region === 'header' || (region === 'actions' ? (B.actions || []).length > 0 : region === 'controls' ? (B.controls || []).length > 0 : (B.panel || []).length > 0 || (page.back.openMore || []).length > 0); };
// a hidden back-layer header lifts everything below it by its height
const headerLift = (page, H) => page.back.headerHidden ? H.header : 0;
const moreOpen = page => (page.back.openMore || []).length > 0;
// with geometry, a revealed panel is held to the room above the front layer's header (its top, capped); taller content scrolls
export function regions(page, look, measured, g) {
  const ex = page.back.expanded, more = moreOpen(page), H = regionHeights(page, look, measured), lift = headerLift(page, H), out = [];
  const front = g && ex ? frontLayer(page, g, look, { measured }).top : Infinity;
  let top = -lift;
  for (const region of BACK_REGIONS) {
    if (!has(page, region)) continue;
    const panel = region === 'panel', gone = region === 'controls' && !H.controls, shown = more ? panel : panel ? ex : !gone, at = more && panel ? 0 : top;
    const height = panel ? Math.min(H.panel, Math.max(0, front - at)) : gone ? page.config.back.controls.length * look.size(backAt(page), 'basicHeight') : H[region];
    out.push({ region, top: at, height, opacity: shown ? 1 : 0, interactive: shown, scrolls: panel && H.panel > height });
    top += H[region];
  }
  return out;
}
const backHeight = (page, look, measured, expanded) => { const H = regionHeights(page, look, measured); return moreOpen(page) ? H.panel : H.header + H.actions + H.controls + (expanded ? H.panel : 0) - headerLift(page, H); };

// conditions in design values (same Condition as config, §1): env keys + page-state paths
const readPath = (o, p) => p.split('.').reduce((x, k) => x == null ? x : x[k], o);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function holds(k, ctx) {
  if (!k) return true;
  if ('not' in k) return !holds(k.not, ctx);
  if ('all' in k) return k.all.every(x => holds(x, ctx));
  if ('any' in k) return k.any.some(x => holds(x, ctx));
  if ('env' in k) return same(ctx.env ? ctx.env[k.env] : undefined, k.equals);
  if ('path' in k) return same(ctx.page ? readPath(ctx.page, k.path) : undefined, k.equals);
  return false;
}

// a padding, margin or corner of several sides (api.d.ts §15 BoxSides); other lists (a placeholder's line widths) are values
export const isSides = v => Array.isArray(v) && v.length >= 1 && v.length <= 4 && v.every(x => x === 0 || (!!x && typeof x.token === 'string'));

// a design value → a plain value: tokens, surface roles, placement variants and conditions resolved (§15 VisualValue)
export function resolveValue(specs, comp, v, ctx = {}, depth = 0) {
  if (typeof v === 'string' && v.includes('{')) return v.replace(/\{([\w.]+)\}/g, (all, name) => specs.tokens[name] ?? all);   // a token inside a gradient
  if (depth > 8 || v === null || typeof v !== 'object') return v;
  const again = x => resolveValue(specs, comp, x, ctx, depth + 1);
  if (isSides(v)) return v.map(x => x === 0 ? '0' : specs.tokens[x.token] + 'px').join(' ');   // sides → the CSS string
  if ('token' in v) return specs.tokens[v.token];
  if ('role' in v) { const S = ctx.surface && specs.components[ctx.surface]; return S && S.provides && v.role in S.provides ? resolveValue(specs, ctx.surface, S.provides[v.role], {}, depth + 1) : undefined; }
  if ('variant' in v) { const C = specs.components[comp] || {}, ax = (C.variants || {})[v.variant]; const pick = (C.picks && C.picks[v.variant]) || (ctx.variant && ctx.variant[v.variant]) || (ax && ax.default); return again(v.cases[pick]); }   // a child's pick, else the hire's, else the default
  if ('if' in v) return again(holds(v.if, ctx) ? v.then : v.else);
  return v;
}

// a component's visuals for a state from the registry (§15)
export function resolveVisuals(specs, componentId, stateName, ctx = {}) {
  const C = componentId && specs.components[componentId]; if (!C || !C.visuals) return {};
  const out = {}, V = C.visuals;
  for (const v in V) {
    const row = V[v], st = (ctx.status || []).find(x => row[x] !== undefined);
    const val = row[stateName] !== undefined ? row[stateName] : st !== undefined ? row[st] : row.default;
    out[v] = resolveValue(specs, componentId, val, ctx);
    // text size (Prefs.textScale): font sizes, and the boxes that hold text grow with them
    if (specs.textScale > 1 && typeof out[v] === 'number' && (specs.textSizes.includes(v) || specs.textSizes.includes(componentId + '.' + v))) out[v] = Math.round(out[v] * specs.textScale);
  }
  if (specs.textScale > 1) out.enlarged = true;   // text that would be cut off may take another line
  return out;
}

// how far a page's front layer goes down now: its config's collapse, which may be a rule on the layout or the page
export const collapseOf = (page, look) => { let c = page.config.front.collapse; while (c && c.if) c = holds(c.if, { env: look.env, page }) ? c.then : c.else; return c; };
export function frontLayer(page, g, look, ctx = {}, peek = 0) {
  const ex = page.back.expanded, full = collapseOf(page, look) === 'full';
  const st = !ex ? 'expanded' : full ? 'full' : 'partial';
  const visual = look.visuals({ contract: 'frontLayer', page: pageId(page), within: ['backdropPage'] }, st, { page }) || {};
  const hh = +visual.headerHeight || 0, cap = g.contentHeight - hh;
  const raw = ex && full ? cap : backHeight(page, look, ctx.measured, ex) + (ex ? 0 : peek);
  return { top: Math.max(0, Math.min(raw, cap)), state: st, visual };
}

// every field a pattern gives must match the state change (to: an object matches by the fields the pattern names · grew: a
// stack or a list got longer · motion: default 'default'); a platform command matches none
const sizeOf = v => Array.isArray(v) ? v.length : +v;
const like = (want, got) => want && typeof want === 'object' ? !!got && Object.entries(want).every(([k, v]) => like(v, got[k])) : want === got;
const matches = (on, ev) => Object.entries(on).every(([k, v]) => k === 'changed' || k === 'id' ? v === ev[k]
  : k === 'to' ? like(v, ev.to)
  : k === 'grew' ? v === sizeOf(ev.to) > sizeOf(ev.from)
  : v === (k === 'motion' ? (ev.details || {}).motion || 'default' : (ev.details || {})[k]));
const ruleFor = (event, specs) => event.command ? null : specs.choreography.rules.find(r => matches(r.on, event));
// a field of the event, for a step's ByEvent: one of its details, else its own
const fieldOf = (event, name) => event.details && name in event.details ? event.details[name] : event[name];
// 17.0 steps: tokens, ByEvent and sequences resolved; measures stay for the platform
function resolveStepValue(specs, v, event, params) {
  if (typeof v === 'string' && v[0] === '$' && params && v.slice(1) in params) return resolveStepValue(specs, params[v.slice(1)], event, null);
  if (Array.isArray(v)) return v.map(x => resolveStepValue(specs, x, event, params));
  if (!v || typeof v !== 'object') return v;
  if ('token' in v && Object.keys(v).length === 1) return specs.tokens[v.token];
  if ('by' in v && 'cases' in v) { const k = event ? String(fieldOf(event, v.by)) : undefined; return k in v.cases ? resolveStepValue(specs, v.cases[k], event, params) : null; }
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, resolveStepValue(specs, x, event, params)]));
}
function resolveSteps(specs, steps, event, params) {
  return (steps || []).flatMap(s => {
    if (s.do !== 'use') return [resolveStepValue(specs, s, event, params)];
    const Q = ((specs.choreography.sequences || {})[s.sequence]); if (!Q) return [];
    return resolveSteps(specs, Q.steps, event, { ...(params || {}), ...resolveStepValue(specs, s.with || {}, event, params) });
  });
}
export function stepsFor(event, specs, prefs) {
  if (event.command) return [];
  if (prefs && prefs.reducedMotion) { const r = ruleFor(event, specs); return resolveSteps(specs, (r && r.reduced) || specs.choreography.reduced, event); }
  const r = ruleFor(event, specs); return r ? resolveSteps(specs, r.steps, event) : [];
}
// a sequence's steps on their own, for platform mechanics that time themselves by them (a dragged row)
export function sequenceSteps(specs, id, prefs) {
  const steps = ((specs.choreography.sequences || {})[id] || {}).steps || [];
  return resolveSteps(specs, prefs && prefs.reducedMotion ? steps.filter(s => s.reduced) : steps, null);
}
// under reduced motion only the steps marked reduced play
export function componentSteps(specs, componentId, key, prefs) {
  const C = specs.components[componentId], steps = C && C.motion && C.motion[key];
  if (!steps) return [];
  return resolveSteps(specs, prefs && prefs.reducedMotion ? steps.filter(s => s.reduced) : steps, null);
}

// floating peek (wide): left counts from the start side (the platform maps it); centred on content; sits on the front layer's edge when fully collapsed
export function peekPlacement(state, config, g, frontTop, page, look) {
  if (!sheetLayer(config)) return null;
  const h = look.size(PEEK, 'height'), margin = look.size(PEEK, 'margin'), w = Math.min(look.size(PEEK, 'maxWidth'), g.contentWidth - 2 * margin);
  if (!g.wide) return { top: g.height - g.navHeight - g.peekHeight, left: (g.width - w) / 2, w, h };   // above the bar, as tall as that is now
  const fully = page && page.back.expanded && collapseOf(page, look) === 'full';
  return { top: fully ? frontTop - h / 2 : g.contentHeight - margin - h, left: g.railWidth + (g.contentWidth - w) / 2, w, h };
}
