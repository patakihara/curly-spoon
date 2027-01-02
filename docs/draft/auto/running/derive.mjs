// entity → contract. node derive.mjs [R0|R1] [write]: prints the difference from today's hand-written contracts; write: makes repo/api/contracts.js from it
import { readFileSync, writeFileSync } from 'node:fs'; import { createRequire } from 'node:module'; import { fileURLToPath } from 'node:url';
import { ENTITIES, OWN_TYPES, OWN_FIELDS, APP_SHOWS } from './entities.mjs';
const here = f => fileURLToPath(new URL(f, import.meta.url)), ts = createRequire(here('repo/tools/x.js'))('typescript');
const src = ts.createSourceFile('a.ts', readFileSync(here('repo/api/api.d.ts'), 'utf8'), 99, true), D = {};
src.forEachChild(n => { if (n.name) D[n.name.text] = n; });
// a type's fields, each { name, type (as written), from: 'Type.field', optional }: what it extends, or is one of, included
export function fieldsOf(t) { t = t.replace(/<.*/, ''); const n = D[t]; if (!n) return []; const text = x => x.getText(src);
  if (ts.isInterfaceDeclaration(n)) { const own = n.members.filter(m => ts.isPropertySignature(m)).map(m => ({ name: text(m.name), type: text(m.type), from: t + '.' + text(m.name), optional: !!m.questionToken }));
    const up = (n.heritageClauses || []).flatMap(h => h.types).flatMap(x => fieldsOf(text(x))); return [...up.filter(u => !own.some(o => o.name === u.name)), ...own]; }
  if (ts.isUnionTypeNode(n.type)) { const parts = n.type.types.map(x => fieldsOf(text(x))), all = new Map(); parts.flat().forEach(f => all.set(f.name, f)); return [...all.values()].map(f => ({ ...f, optional: f.optional || !parts.every(p => p.some(g => g.name === f.name)) })); }
  return []; }
const THING = {}; for (const [id, e] of Object.entries(ENTITIES)) for (const t of [e.config, e.data]) if (t) THING[t] ??= id;
Object.assign(THING, { AnyPageConfig: 'page', AnyLayerConfig: 'layer', OverlayEntry: 'overlay', HeaderItemConfig: 'headerItem', BodyItemConfig: 'bodyItem' });
// what a type is to us: a thing (a child), something to do (an intent), core's own, or a value
const bare = t => t.replace(/\bSharedButtonConfig\b/, '').replace(/[()|\s]/g, ' ').replace(/\bnull\b|\bundefined\b/g, '').replace(/\[\]/g, '').trim();
export function kind(type, from, R = 'R1') { let b = bare(type.replace(/ = .*/, '')), list = /\[\]/.test(type), rec = /^Record<\w+, (\w+)>$/.exec(type.trim()); if (rec) { b = rec[1]; list = true; }
  const head = b.replace(/<.*/, '');
  if (R === 'R1' && (OWN_TYPES.includes(head) || OWN_FIELDS.includes(from) || / (LinkTarget|Condition)$/.test(b))) return { own: 'marked' };
  if (b === 'never') return { own: 'kind' };
  if (/Policy$|Policies$/.test(head)) return { own: 'policy' };
  if (/^'\w+'$/.test(b) && /\.kind$/.test(from) || /\.kind$/.test(from)) return { own: 'kind' };
  if (THING[b]) return { child: THING[b], list };
  if (/^(Actions|Action|IfActions)( |$)/.test(b)) return { does: true };
  // a type that only wraps one thing is looked through (PeekConfig { header })
  const f = D[head] && ts.isInterfaceDeclaration(D[head]) ? fieldsOf(head) : []; if (f.length === 1) { const k = kind(f[0].type, f[0].from, R); if (k.child) return { ...k, list: list || k.list, through: f[0].name }; }
  return { value: true }; }
// intents by the state field they change; those that can change anything (back, restore) belong to no thing
const CHANGES = {}; for (const [n, d] of Object.entries(D)) { const m = ts.isInterfaceDeclaration(d) && /AsksToChange<([^>]*)>/.exec(d.getText(src)); if (!m) continue; const ty = /type: '(\w+)'/.exec(d.getText(src)); if (!ty) continue; for (const x of m[1].matchAll(/'([^']+)'/g)) (CHANGES[x[1]] ||= []).push(ty[1]); }
const chain = id => id ? [...chain(ENTITIES[id].extends), ENTITIES[id]] : [];
export function derive(R = 'R1') { const out = {}, leftOut = {};
  for (const [id, e] of Object.entries(ENTITIES)) { const props = {}, slots = {}, intents = new Set(), offered = new Set(Object.values(e.offers || {})), ups = chain(e.extends), up = Object.assign({}, ...ups, { computed: Object.assign({}, ...ups.map(x => x.computed)), offers: Object.assign({}, ...ups.map(x => x.offers)) }), own = leftOut[id] = [];
    Object.values(up.offers || {}).forEach(x => offered.add(x));
    const put = (part, name, type, from, optional) => { const path = part + '.' + name, k = kind(type, from, R); delete props[name]; delete slots[name];   // a later part says it again: that one counts (computed last)
      if (offered.has(path)) return own.push(path + ' offered'); if (k.own) return own.push(path + ' ' + k.own);
      if (id === 'app' && R === 'R1' && part !== 'computed' && !APP_SHOWS.includes(name)) return own.push(path + ' root');
      if (k.does) return intents.add('action');
      if (k.child) slots[name] = { holds: k.child, from: [path + (k.through && !k.list ? '.' + k.through : '')], gives: {}, ...(k.list ? { list: true } : {}), ...(optional || /null/.test(type) ? { optional: true } : {}) };
      else props[name] = path; };
    for (const part of ['config', 'data', 'spec', 'state']) if (e[part] || up[part]) for (const f of fieldsOf(e[part] || up[part])) { // a child's own state lies in its holder's state, under the child's name
      if (part === 'state' && (slots[f.name] || fieldsOf(e.config || '').some(c => c.name === f.name && !['params'].includes(c.name)) && id !== 'overlay')) { continue; } put(part, f.name, f.type, f.from, f.optional); }
    for (const [n, t] of Object.entries(e.needs || {})) put('needs', n, t, 'need.' + n);
    for (const [n, t] of Object.entries({ ...up.computed, ...e.computed })) put('computed', n, t, 'computed.' + n);
    const names = [[id, e.state]]; for (let x = e.extends; x; x = ENTITIES[x].extends) names.push([x, ENTITIES[x].state]);
    for (const [n, t] of names) if (t) for (const f of fieldsOf(t)) (CHANGES[n + '.' + f.name] || []).forEach(i => intents.add(i));
    for (const r of e.reads || []) (CHANGES[r] || []).forEach(i => intents.add(i));
    out[id] = { ...(e.base ? { base: true } : {}), ...(e.extends ? { extends: e.extends } : {}), needs: Object.fromEntries(Object.entries(e.needs || {}).map(([k, t]) => [k, t])), offers: e.offers || {}, entity: { ...(e.config ? { config: e.config } : {}), ...(e.data ? { data: e.data } : {}), ...(e.state ? { state: e.state } : {}), ...(e.spec ? { spec: e.spec } : {}), computed: e.computed || {} }, contract: { props, slots, intents: [...intents] } }; }
  return { out, leftOut }; }
if (process.argv[1].endsWith('derive.mjs')) { const R = process.argv[2] || 'R1', { out, leftOut } = derive(R), T = await import('./contracts-before.js'), S = T.resolvedSchemas(); const n = { same: 0, otherName: 0, more: 0, less: 0 };
  for (const [id, s] of Object.entries(S)) { const o = out[id].contract, line = [];
    for (const [w, a, b] of [['props', Object.keys(s.contract.props), Object.keys(o.props)], ['children', Object.keys(s.contract.slots), Object.keys(o.slots)], ['intents', s.contract.intents, o.intents]]) { const less = a.filter(x => !b.includes(x)), more = b.filter(x => !a.includes(x)); n.same += a.length - less.length; n[w] = [(n[w]?.[0] || 0) + a.length - less.length, (n[w]?.[1] || 0) + more.length, (n[w]?.[2] || 0) + less.length]; if (less.length || more.length) line.push(w + (less.length ? ' −' + less.join(' −') : '') + (more.length ? ' +' + more.join(' +') : '')); }
    console.log(id.padEnd(17), line.join(' | ') || 'the same'); }
  console.log('[same, more, less]', { props: n.props, children: n.children, intents: n.intents }); if (process.argv.includes('own')) console.log(leftOut); }
// the file core reads: made, never written by hand
if (process.argv.includes('write')) { const { out } = derive(process.argv[2]), T = await import('./contracts-before.js'), before = readFileSync(here('contracts-before.js'), 'utf8');
  const line = ([k, v]) => `  ${k}: ${JSON.stringify(v)},`;
  // what a thing inherits is merged in by derive already; resolvedSchemas merges again, harmlessly
  writeFileSync(here('repo/api/contracts.js'), `// Made by derive.mjs from entities.mjs and the types of api.d.ts. Not written by hand.\nexport const SHARED_BUTTONS = ${JSON.stringify(T.SHARED_BUTTONS)};\nexport const UNIONS = { headerItem: ${JSON.stringify(T.UNIONS.headerItem)}, bodyItem: ${JSON.stringify(T.UNIONS.bodyItem)} };\nexport const SCHEMAS = {\n${Object.entries(out).map(line).join('\n')}\n};\n` + before.slice(before.indexOf('// id is base, or extends')) .replace("const B = S.extends", "const B = S.extends")); }
