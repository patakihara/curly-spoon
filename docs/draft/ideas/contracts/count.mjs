// what every hire takes of its contract, and what that loses in the 58 scenes. node count.mjs [contract…]
import { run } from '/home/user/curly-spoon/docs/draft/scenes.mjs';
import { resolvedSchemas } from '/home/user/curly-spoon/api/contracts.js';
const S = resolvedSchemas(), { out, mods } = await run(), free = id => mods.CP.freeComponent(mods.design.components, id);
const hires = Object.fromEntries(mods.comp.hires.map(h => [h.name, h]));
const inside = h => h.clauses.flatMap(c => (c.fill || []).flatMap(x => x.hire && hires[x.hire] ? [x.hire] : [])), within = new Set(Object.values(hires).flatMap(inside));
const all = c => { const K = S[c].contract; return [...Object.keys(K.props), ...Object.keys(K.slots).map(k => k + '[]'), ...K.intents.map(k => k + '()')]; };
// the same sum as tools/typecheck.mjs 'leaves out'
export const takes = id => { const h = hires[id], f = free(h.hires), K = all(h.contract), by = (k, v) => h.clauses.find(c => c[k] === v);
  const got = [...Object.keys(f.props).flatMap(k => { const c = by('prop', k); return c ? c.from || [] : k; }), ...f.slots.flatMap(k => { const c = by('slot', k); return (c ? c.fill.flatMap(x => x.from || []) : [k]).map(x => x + '[]'); }), ...h.clauses.flatMap(c => c.send ? c.send + '()' : []), ...inside(h).flatMap(takes)];
  return [...new Set(got)].filter(k => K.includes(k)); };
// what the scenes really hand over that the hire drops
const lost = {}, seen = {}, full = v => v != null && v !== false && v !== '' && !(Array.isArray(v) && !v.length);
for (const ns of Object.values(out)) for (const n of ns) { if (!hires[n.hire]) continue; const t = takes(n.hire); seen[n.hire] = (seen[n.hire] || 0) + 1;
  for (const [k, v] of [...Object.entries(n.given.props), ...Object.entries(n.given.slots).map(([k, v]) => [k + '[]', v])]) if (full(v) && !t.includes(k)) ((lost[n.hire] ||= {})[k] = (lost[n.hire][k] || 0) + 1); }
export const data = {}; for (const c of Object.keys(S)) { const hs = Object.values(hires).filter(h => h.contract === c && !within.has(h.name)).map(h => h.name); data[c] = { parts: all(c), hires: Object.fromEntries(hs.map(h => [h, { takes: takes(h), lost: lost[h] || {}, seen: seen[h] || 0 }])) }; }
if (process.argv[1].endsWith('count.mjs')) { const want = process.argv.slice(2); let F = 0, P = 0, N = 0, L = 0;
  for (const [c, { parts, hires: hs }] of Object.entries(data)) { const H = Object.entries(hs); const cnt = p => H.filter(([, x]) => x.takes.includes(p)).length;
    for (const [, x] of H) { const m = parts.filter(p => !x.takes.includes(p)).length; N++; if (m) F++; P += m; if (Object.keys(x.lost).length) L++; }
    const g = { every: [], some: [], one: [], none: [] }; for (const p of parts) { const n = cnt(p); g[n === H.length ? 'every' : n === 0 ? 'none' : n === 1 ? 'one' : 'some'].push(p + (n && n < H.length ? ':' + n : '')); }
    console.log(`${c} (${H.length})`, Object.entries(g).filter(([, v]) => v.length).map(([k, v]) => k + ' ' + v.join(' ')).join(' | '));
    if (want.includes(c)) for (const [h, x] of H) console.log('   ', h, x.seen, 'takes', x.takes.join(' '), '\n        loses', JSON.stringify(x.lost)); }
  console.log({ hires: N, leaveOut: F, partsLeftOut: P, hiresLosingSomethingReal: L }); }
