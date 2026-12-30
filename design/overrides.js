// Edits made on the Components, Tokens and Specs editor pages: stored as a PATCH (only what the user changed), applied on top of the
// design system (design/, assembled by load.js). The browser keeps it (readPatch, savePatch); in the artifact the page also saves it
// in the artifact's own database, where Claude reads it to write it into the files (platforms/web/build-artifact.mjs syncEdits).
// Anything not in the patch always comes from the file, so file updates are never masked by old saves.
// Patches apply to the raw design (before extends is resolved), so a change to a parent reaches its children.
// patch = { tokens?: {name: value}, components?: {id: {visuals?: {visual: {state: value | '$unset'}}, placeholder?: (the same, for its look while loading)}},
//           choreography?: { rules?: {JSON(on): steps}, reduced?: steps, sequences?: {id: steps} } }

export const PATCH_KEY = 'backdrop-nav-specs-patch';
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const clone = v => JSON.parse(JSON.stringify(v));
const ruleKey = r => JSON.stringify(r.on);

export function readPatch() { try { return JSON.parse(localStorage.getItem(PATCH_KEY) || 'null') || {}; } catch (e) { return {}; } }
export function savePatch(p) {
  if (Object.keys(p).length) localStorage.setItem(PATCH_KEY, JSON.stringify(p)); else localStorage.removeItem(PATCH_KEY);
  window.dispatchEvent(new Event('design-edit'));
}

// a loading look has no states: its values as visuals, each the default, so that they are edited the same way
export const looks = placeholder => Object.fromEntries(Object.entries(placeholder || {}).map(([k, v]) => [k, { default: v }]));

// what changed between two sets of visuals, and a set of changes over visuals ('$unset' takes a value away)
function diffVisuals(a, b) {
  const vis = {};
  for (const v of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const av = a[v] || {}, bv = b[v] || {};
    for (const st of new Set([...Object.keys(av), ...Object.keys(bv)])) {
      if (!(st in av)) (vis[v] = vis[v] || {})[st] = '$unset';
      else if (!eq(av[st], bv[st])) (vis[v] = vis[v] || {})[st] = av[st];
    }
  }
  return vis;
}
function applyVisuals(visuals, changes) {
  const out = { ...visuals };
  for (const v in changes) {
    const row = out[v] = { ...(out[v] || {}) };
    for (const st in changes[v]) { if (changes[v][st] === '$unset') delete row[st]; else row[st] = changes[v][st]; }
    if (!Object.keys(row).length) delete out[v];
  }
  return out;
}

// A list of sides (core/layout.js isSides: a padding, a margin, corners) as text to edit, and back: each 0 or @ and a token,
// '0 @space.xl'. sidesText → null for any other value; sidesOf → null for text that is not such a list (or names no token).
export const sidesText = v => Array.isArray(v) && v.length > 0 && v.length <= 4 && v.every(x => x === 0 || (!!x && typeof x.token === 'string')) ? v.map(x => x === 0 ? '0' : '@' + x.token).join(' ') : null;
export function sidesOf(text, tokens) {
  const parts = text.trim().split(/\s+/);
  return parts.length <= 4 && parts.every(x => x === '0' || (x[0] === '@' && typeof tokens[x.slice(1)] === 'number')) ? parts.map(x => x === '0' ? 0 : { token: x.slice(1) }) : null;
}

// The single values inside a visual's value: one for a plain value; one per option of a setting and per branch of a condition.
// → [{ path: ['cases', 'filled'], value, when: ['filled'] }]; `when` says in words where it applies.
export function leavesOf(v, picks = {}, path = [], when = []) {
  if (v && typeof v === 'object' && 'cases' in v) {
    const pick = picks[v.variant], next = (o, w) => leavesOf(v.cases[o], picks, [...path, 'cases', o], w);
    return pick !== undefined ? next(pick, when) : Object.keys(v.cases).flatMap(o => next(o, [...when, o]));   // a setting the component fixes has one option
  }
  if (v && typeof v === 'object' && 'if' in v) {
    const c = v.if, [yes, no] = c.env === 'layout' && c.equals === 'wide' ? ['wide screens', 'phones'] : [(c.env || c.path || 'condition') + ' is ' + c.equals, 'otherwise'];
    return [...leavesOf(v.then, picks, [...path, 'then'], [...when, yes]), ...leavesOf(v.else, picks, [...path, 'else'], [...when, no])];
  }
  return [{ path, value: v, when }];
}
export function withLeaf(v, path, x) {
  if (!path.length) return x;
  const out = clone(v); let o = out;
  path.slice(0, -1).forEach(k => { o = o[k]; });
  o[path[path.length - 1]] = x;
  return out;
}

export function diffSpecs(file, s) {
  const p = {};
  const tokens = {};
  for (const k in s.tokens) if (!eq(s.tokens[k], file.tokens[k])) tokens[k] = s.tokens[k];
  if (Object.keys(tokens).length) p.tokens = tokens;

  const components = {};
  for (const id in s.components) {
    const C = s.components[id], F = file.components[id] || {}, out = {};
    const vis = diffVisuals(C.visuals || {}, F.visuals || {}), ph = diffVisuals(looks(C.placeholder), looks(F.placeholder));
    if (Object.keys(vis).length) out.visuals = vis;
    if (Object.keys(ph).length) out.placeholder = ph;
    if (Object.keys(out).length) components[id] = out;
  }
  if (Object.keys(components).length) p.components = components;

  const fr = Object.fromEntries(file.choreography.rules.map(r => [ruleKey(r), r.steps])), rules = {};
  s.choreography.rules.forEach(r => { if (!eq(r.steps, fr[ruleKey(r)])) rules[ruleKey(r)] = r.steps; });
  const ch = {};
  if (Object.keys(rules).length) ch.rules = rules;
  if (!eq(s.choreography.reduced, file.choreography.reduced)) ch.reduced = s.choreography.reduced;
  const sequences = {};
  for (const id in s.choreography.sequences || {}) if (!eq(s.choreography.sequences[id].steps, (file.choreography.sequences[id] || {}).steps)) sequences[id] = s.choreography.sequences[id].steps;
  if (Object.keys(sequences).length) ch.sequences = sequences;
  if (Object.keys(ch).length) p.choreography = ch;
  return p;
}

export function applySpecs(file, p) {
  const s = clone(file);
  if (!p) return s;
  Object.assign(s.tokens, p.tokens || {});
  for (const id in p.components || {}) {
    const C = s.components[id], P = p.components[id];
    if (!C) continue;
    if (P.visuals) C.visuals = applyVisuals(C.visuals || {}, P.visuals);
    if (P.placeholder && C.placeholder) C.placeholder = Object.fromEntries(Object.entries(applyVisuals(looks(C.placeholder), P.placeholder)).map(([k, row]) => [k, row.default]));
  }
  const ch = p.choreography || {};
  s.choreography.rules.forEach(r => { const t = (ch.rules || {})[ruleKey(r)]; if (Array.isArray(t)) r.steps = clone(t); });
  for (const id in ch.sequences || {}) if ((s.choreography.sequences || {})[id]) s.choreography.sequences[id].steps = clone(ch.sequences[id]);
  if (Array.isArray(ch.reduced)) s.choreography.reduced = clone(ch.reduced);
  return s;
}

