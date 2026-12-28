// Design system loader: assembles design/ into the Specs object of api.d.ts §15.
// read(path) → Promise<string>, path relative to design/ (browser: fetch; tools: readFile).

export function flattenTokens(t, prefix = '', out = {}) {
  for (const k in t) {
    if (k[0] === '$') continue;
    const v = t[k], name = prefix ? prefix + '.' + k : k;
    if (v && typeof v === 'object' && '$value' in v) out[name] = v.$value;
    else if (v && typeof v === 'object') flattenTokens(v, name, out);
  }
  return out;
}

export async function loadDesignRaw(read) {
  const man = JSON.parse(await read('design.json'));
  const [tokens, choreography, ...comps] = await Promise.all([
    read(man.tokens).then(JSON.parse),
    read(man.choreography).then(JSON.parse),
    ...man.components.map(id => read('components/' + id + '/' + id + '.json').then(JSON.parse))
  ]);
  return { contractVersion: man.contractVersion, tokens: flattenTokens(tokens), themes: tokens.$themes || {}, textSizes: man.textSizes || [], components: Object.fromEntries(man.components.map((id, i) => [id, comps[i]])), choreography };
}

// extends: a child inherits its parent's optional props and statuses (union), props, variants and picks (merged), states (unless it lists its own)
// and visuals (merged per visual and state); the child's own values win. `extends` / `variant` stay on the result.
export function resolveExtends(raw) {
  const done = {}, J = v => JSON.parse(JSON.stringify(v));
  const res = (id, chain) => {
    if (done[id]) return done[id];
    const C = raw.components[id];
    if (!C) throw new Error('unknown component ' + id + (chain.length ? ' (extended by ' + chain[chain.length - 1] + ')' : ''));
    if (chain.includes(id)) throw new Error('extends cycle: ' + [...chain, id].join(' → '));
    if (!C.extends) return (done[id] = J(C));
    const P = res(C.extends, [...chain, id]), m = J(C);
    const props = { ...(P.props || {}), ...(C.props || {}) };
    if (Object.keys(props).length) m.props = props;
    if (!C.states && P.states) m.states = J(P.states);
    if (!C.stateFrom && P.stateFrom) m.stateFrom = P.stateFrom;
    const opt = [...new Set([...(P.optional || []), ...(C.optional || [])])];
    if (opt.length) m.optional = opt;
    const sts = [...new Set([...(P.statuses || []), ...(C.statuses || [])])];
    if (sts.length) m.statuses = sts;
    const vis = J(P.visuals || {});
    for (const v in C.visuals || {}) vis[v] = { ...(vis[v] || {}), ...C.visuals[v] };
    if (Object.keys(vis).length) m.visuals = vis;
    const mo = { ...J(P.motion || {}), ...J(C.motion || {}) };
    if (Object.keys(mo).length) m.motion = mo;
    if (!C.placeholder && P.placeholder) m.placeholder = J(P.placeholder);
    const parts = { ...(P.parts || {}), ...(C.parts || {}) };   // 17.0: inherited; 18.0: a map part → drawer
    if (Object.keys(parts).length) m.parts = parts;
    const va = { ...J(P.variants || {}), ...J(C.variants || {}) };
    if (Object.keys(va).length) m.variants = va;   // every axis (cases resolve by them); a picked one is not offered (core/compose.js freeComponent)
    const pk = { ...(P.picks || {}), ...(C.picks || {}) };
    if (Object.keys(pk).length) m.picks = pk;
    return (done[id] = m);
  };
  return { ...raw, components: Object.fromEntries(Object.keys(raw.components).map(id => [id, res(id, [])])) };
}

// the design as the preferences want it: the theme's colours over the tokens ('system': the device's, dark or light) and
// the text size, which the resolved sizes in textSizes are multiplied by (core/layout.js resolveVisuals)
const forms = new WeakMap();
export function forPrefs(specs, prefs, deviceDark) {
  const theme = prefs.theme === 'system' ? (deviceDark ? 'dark' : 'light') : prefs.theme, scale = prefs.textScale, key = theme + ' ' + scale;
  const made = forms.get(specs) || forms.set(specs, new Map()).get(specs);
  if (!made.has(key)) made.set(key, { ...specs, tokens: { ...specs.tokens, ...specs.themes[theme] }, textScale: scale });
  return made.get(key);
}

export async function loadDesign(read) { return resolveExtends(await loadDesignRaw(read)); }

// usage notes (component.md), for previews and docs
export async function loadNotes(read, ids) {
  const out = {};
  await Promise.all(ids.map(async id => { try { out[id] = (await read('components/' + id + '/' + id + '.md')).replace(/^#.*\n+/, '').trim(); } catch (e) { out[id] = ''; } }));
  return out;
}
