// components.ts: what each component of design/ takes, as types (read from its JSON), and the names of icons and texts
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
const R = '/home/user/curly-spoon/', J = JSON.stringify, union = l => l.map(x => J(x)).join(' | ') || 'never';
const { loadDesign } = await import(pathToFileURL(R + 'design/load.js').href), { freeComponent } = await import(pathToFileURL(R + 'core/compose.js').href);
const text = p => readFileSync(R + p, 'utf8'), d = await loadDesign(async p => text('design/' + p));
const types = { string: 'string', number: 'number', boolean: 'boolean', 'string[]': 'string[]' };
let out = '// written by gen-components.mjs from design/components: do not edit\nexport interface DesignComponents {\n';
// what design's JSON would gain for the trees (design-changes.json), laid over what it says today
const changes = JSON.parse(readFileSync(new URL('design-changes.json', import.meta.url), 'utf8')), ids = [...new Set([...Object.keys(d.components), ...Object.keys(changes)])], read = {};
for (const id of ids) {
  const X = changes[id] || {}, C = d.components[id], f = C ? freeComponent(d.components, id) : { props: {}, slots: [], events: [], variants: {}, optional: [] };
  let props = Object.fromEntries(Object.entries(f.props).map(([k, v]) => [k, String(v.type || v).replace('?', '') + (f.optional.includes(k) ? '?' : '')]));
  if (X.props) props = { ...(Object.keys(X.props).length && !['tab', 'chip', 'badge', 'nowPlaying', 'coverMarks'].includes(id) ? props : {}), ...X.props };
  if (id === 'backLayer') delete props.palette;   // read by no drawing code (docs/not-yet.md)
  for (const k of X.drop || []) delete props[k];
  read[id] = { props, slots: X.slots || f.slots, events: [...new Set([...f.events, ...(X.events || [])])].map(e => (X.rename || {})[e] || e), variants: f.variants, parts: { ...((C || {}).parts || {}), ...(X.parts || {}) },
    own: ['enlarged', ...Object.keys((C || {}).visuals || {}), ...Object.keys((C || {}).placeholder || {}).map(k => 'placeholder.' + k), ...(X.look || [])] };
}
for (const [id, c] of Object.entries(read)) for (const k of new Set([...Object.keys(c.props), ...c.slots, ...c.events, ...Object.keys(c.variants)])) if (Object.keys(c.props).includes(k) + c.slots.includes(k) + c.events.includes(k) + (k in c.variants) > 1) console.log('two things called', k, 'in', id);
for (const [id, c] of Object.entries(read)) {
  const look = [...c.own, ...Object.entries(c.parts).filter(([, of]) => of && read[of]).flatMap(([p, of]) => read[of].own.map(k => p + '.' + k))];
  const ofProp = v => types[v.replace('?', '')] || 'unknown';
  out += `  ${id}: { props: { ${Object.entries(c.props).map(([k, v]) => `${J(k)}${v.endsWith('?') ? '?' : ''}: ${ofProp(v)}`).join('; ')} }; slots: ${union(c.slots)}; events: ${union(c.events)}; settings: { ${Object.entries(c.variants).map(([k, v]) => `${J(k)}?: ${union(v.options)}`).join('; ')} }; parts: ${union(Object.keys(c.parts))}; look: ${union([...new Set(look)])} };\n`;
}
const icons = Object.keys(d.tokens).filter(k => k.startsWith('icon.')).map(k => k.slice(5));
const texts = Object.keys({ ...JSON.parse(text('app/texts/en.json')), ...JSON.parse(text('design/texts/en.json')) });
writeFileSync(new URL('components.ts', import.meta.url), `${out}}\nexport type IconName = ${union(icons)};\nexport type TextId = ${union(texts)};\n`);
console.log(ids.length, 'components', icons.length, 'icons', texts.length, 'texts');
