// The values a tree can say (api/trees.ts): plain, $ given · @ look · % status · # how many, and the forms made of them.
const dig = (o, path) => { for (const k of path.split('.')) { if (o == null) return undefined; o = o[k]; } return o; };
const there = v => v !== undefined && v !== null && v !== '' && v !== false;
export function value(v, c) {
  if (typeof v === 'string') {
    const k = v.slice(1);
    return v[0] === '$' ? (k === 'each' ? c.each : k.startsWith('each.') ? dig(c.each, k.slice(5)) : dig(c.props, k)) : v[0] === '@' ? dig(c.look, k) ?? dig(c.parts, k) : v[0] === '%' ? c.states.includes(k) : v[0] === '#' ? (c.places[k] || []).length : v;
  }
  if (!v || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map(x => value(x, c));
  if ('if' in v) return value(test(v.if, c) ? v.then : v.else, c);
  if ('sum' in v) return v.sum.reduce((n, x) => n + (+value(x, c) || 0), 0);
  if ('minus' in v) return -value(v.minus, c);
  if ('percent' in v) return value(v.percent, c) + '%';
  if ('share' in v) return value(v.share, c) * 100 + '%';
  if ('by' in v) return value(v.is[value(v.by, c)], c);
  if ('nth' in v) { const l = value(v.nth, c); return l[(c.props.nth || 0) % l.length]; }
  if ('at' in v) { const a = value(v.from, c), b = value(v.to, c); return a + (b - a) * (value(v.at, c) || 0); }
  if ('words' in v) return c.words(v.words);
  return v;
}
export function test(t, c) {
  if (typeof t === 'object') return t.all ? t.all.every(x => test(x, c)) : t.any ? t.any.some(x => test(x, c)) : c.env[t.env] === t.is;
  if (t[0] === '!') return !test(t.slice(1), c);
  const at = t.search(/[=>]/); if (at < 0) return there(value(t, c)) && !(t[0] === '#' && !value(t, c));
  const a = value(t.slice(0, at), c), b = t.slice(at + 1); return t[at] === '=' ? String(a) === b : +a > +value(b, c);
}
