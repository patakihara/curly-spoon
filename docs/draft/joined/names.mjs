// Rule 1: a name is looked up in the object, then in those around it, never in a sibling. Used by check.mjs and by today.mjs.
const keys = o => Object.keys(o || {});
const merge = (a, b) => { const o = { ...a, ...b }; for (const k of ['fields', 'links', 'actions']) if (a[k] && b[k]) o[k] = { ...a[k], ...b[k] }; delete o.like; return o; };
const likes = group => { const out = {}, one = n => out[n] ||= group[n].like ? merge(one(group[n].like), group[n]) : group[n]; keys(group).forEach(one); return out; };
export function whole(A) {   // `like` written out
  const page = p => ({ ...p, ...(p.tabs ? { tabs: map(likes(p.tabs), page) } : {}), ...(p.pages ? { pages: map(p.pages, page) } : {}) });
  return { ...A, places: map(A.places, page), over: map(A.over, page), gates: map(A.gates, page), player: { ...A.player, page: page(A.player.page) }, types: map(likes(A.types), t => t.page ? { ...t, page: page(t.page) } : t) };
}
export const map = (o, f) => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [k, f(v, k)]));
// scope: { names: name → what it is, up }
export const look = (s, n) => { for (let x = s; x; x = x.up) if (n in x.names) return x.names[n]; return null; };
const put = (o, l, is) => l.forEach(k => { o[k] = { is, name: k, ...(typeof is === 'string' ? {} : is) }; });
const has = (o, x) => {
  for (const [f, is] of [['lists', 'list'], ['actions', 'action'], ['pages', 'page'], ['data', 'item'], ['choices', 'choice']]) for (const k of keys(x[f])) o[k] = { is, name: k, it: x[f][k] };
  if (x.filters) o.filters = { is: 'filters', it: x.filters }; if (x.tabs) o.tab = { is: 'tab', it: x }; return o;
};
export function appScope(W) {
  const o = has({}, { choices: W.choices }); for (const k of ['places', 'over', 'gates']) for (const n of keys(W[k])) o[n] = { is: 'page', name: n, it: W[k][n] };
  put(o, ['navigation', 'player', 'places', 'place'], 'app'); return { names: o, up: null, of: 'app' };
}
export const playerScope = (W, up) => ({ up, of: 'player', names: has({ current: { is: 'current' }, playing: { is: 'player', name: 'playing' }, minutesLeft: { is: 'player', name: 'minutesLeft' } }, W.player) });
export const typeScope = (t, up) => ({ up, of: 'type', names: { ...has({}, t), ...map(t.fields, (v, k) => ({ is: 'field', name: k, maybe: v.endsWith('?') })), ...map(t.links, (v, k) => ({ is: 'link', name: k, to: v.to })), ...map(t.statePolicy, (v, k) => ({ is: 'kept', name: k })), item: { is: 'item' } } });
export const pageScope = (p, up) => ({ up, of: 'page', names: { ...has({}, p), ...(p.title ? { title: { is: 'title', it: p.title, in: up } } : {}), ...map(p.statePolicy, (v, k) => k === 'tab' ? { is: 'tab', it: p } : { is: 'state', name: k }) } });
