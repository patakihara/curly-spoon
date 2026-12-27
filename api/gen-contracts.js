// Writes the schemas of api/contracts.js as TypeScript into api/api.d.ts (section M2). Pure: text in, text out.
//   schemasDts()          → the generated block (between the markers)
//   applySchemasDts(dts)  → the file with the block replaced
//   schemasInSync(dts)    → true when the file matches contracts.js
// Run it: node api/gen-contracts.js   (writes api/api.d.ts)

import { SCHEMAS, UNIONS, INTENT_TS, SHARED_BUTTONS } from './contracts.js';

export const BEGIN = '// <schemas:generated> — from api/contracts.js by api/gen-contracts.js; do not edit';
export const END = '// </schemas:generated>';
const pascal = s => s[0].toUpperCase() + s.slice(1);
const iface = (name, parent, lines) => {
  const head = `export interface ${name}${parent ? ` extends ${parent}` : ''} {`;
  return lines.length ? [head, ...lines.map(l => '  ' + l), '}'] : [head + '}'];
};
const fields = (o, type = t => t) => Object.entries(o || {}).map(([k, t]) => `${k}: ${type(t, k)};`);

function slotTs(s) {
  const holds = `${pascal(s.holds)}Given${s.list ? '[]' : ''}${s.optional ? ' | null' : ''}`, from = s.from.map(p => `'${p}'`).join(' | ');
  const gives = Object.entries(s.gives).map(([k, p]) => `${k}: ${[].concat(p).map(x => `'${x}'`).join(' | ')}`);
  const when = s.while ? `, '${s.while}'` : '';
  if (gives.length < 2) return `Slot<${holds}, ${from}${gives.length ? `, { ${gives[0]} }` : when && ', {}'}${when}>`;
  return [`Slot<${holds}, ${from}, {`, ...gives.map(g => `  ${g};`), `}${when}>`].join('\n');
}
// the named parts of a schema: what each holds of its own, one line per field
const PARTS = {
  Needs: S => fields(S.needs),
  Computed: S => fields(S.entity.computed),
  Props: S => fields(S.contract.props, p => `From<'${p}'>`),
  Slots: S => fields(S.contract.slots, slotTs),
  Intents: S => (S.contract.intents || []).map(t => `${t}: ${INTENT_TS[t]};`),
};
// the nearest schema further up that has a part of its own: what that part extends here
const above = (id, part) => { for (let c = SCHEMAS[id].extends; c; c = SCHEMAS[c].extends) if (PARTS[part](SCHEMAS[c]).length) return pascal(c) + part; return ''; };

// One schema: its parts, its entity, its contract, the schema itself and what its component is given. Only what it adds or
// narrows is written; the rest comes through extends.
function schemaTs(id) {
  const X = SCHEMAS[id], P = pascal(id), Up = X.extends ? pascal(X.extends) : '';
  const own = Object.keys(PARTS).filter(part => PARTS[part](X).length);
  const part = name => own.includes(name) ? iface(P + name, above(id, name), PARTS[name](X).flatMap(l => l.split('\n'))) : [];
  const named = names => names.filter(n => own.includes(n)).map(n => `${n.toLowerCase()}: ${P}${n};`);
  const { computed, ...entity } = X.entity;
  const filled = Object.keys(SHARED_BUTTONS[id] || {}).map(f => `'${f}'`).join(' | ');   // the fields core has filled
  if (filled) entity.config = `Filled<${entity.config}, ${filled}>`;
  const kids = Object.keys(SCHEMAS).filter(k => SCHEMAS[k].extends === id);
  return [
    `// ── ${id}${X.extends ? ` extends ${X.extends}` : ''}${X.base ? ': a base, never drawn itself' : ''}`,
    ...(X.base ? [`// extended by ${kids.join(', ')}`] : []),
    ...(X.note ? X.note.split(' · ').map(n => '// ' + n) : []),
    ...part('Needs'),
    ...part('Computed'),
    ...iface(P + 'Entity', Up && Up + 'Entity', [...fields(entity), ...named(['Computed'])]),
    ...part('Props'),
    ...part('Slots'),
    ...part('Intents'),
    ...iface(P + 'Contract', Up && Up + 'Contract', named(['Props', 'Slots', 'Intents'])),
    ...iface(P + 'Schema', Up && Up + 'Schema', [...named(['Needs']), `entity: ${P}Entity;`, `contract: ${P}Contract;`]),
    ...(X.base ? [] : iface(P + 'Given', `GivenOf<${P}Schema>`, [])),
  ];
}
export function schemasDts() {
  const ids = Object.keys(SCHEMAS), L = [BEGIN];
  // a union stands right after the last of its members
  const after = Object.fromEntries(ids.map(id => [id, Object.entries(UNIONS).filter(([, ms]) => ids.filter(x => ms.includes(x)).pop() === id)]));
  for (const id of ids) {
    L.push('', ...schemaTs(id));
    for (const [u, ms] of after[id]) L.push('', `// ${SCHEMAS[u] ? `every child of ${u}` : `what a ${u} slot takes`}`, `export type ${pascal(u)}Given = ${ms.map(m => pascal(m) + 'Given').join(' | ')};`);
  }
  const map = (name, list) => [...iface(name, '', list.map(id => `${id}: ${pascal(id)}Schema;`))];
  L.push('', '// every drawn schema, by name', ...map('Schemas', ids.filter(id => !SCHEMAS[id].base)));
  L.push('', '// the bases: checked like the others, and no node has one', ...map('BaseSchemas', ids.filter(id => SCHEMAS[id].base)), '');
  L.push('export type ContractName = keyof Schemas;', END);
  return L.join('\n');
}
export function applySchemasDts(dts) {
  const a = dts.indexOf(BEGIN), b = dts.indexOf(END);
  if (a < 0 || b < a) throw new Error('api.d.ts has no schemas:generated markers');
  return dts.slice(0, a) + schemasDts() + dts.slice(b + END.length);
}
export const schemasInSync = dts => { try { return applySchemasDts(dts) === dts; } catch (e) { return false; } };

if (typeof process !== 'undefined' && process.argv[1] && import.meta.url === 'file://' + process.argv[1]) {
  const { readFileSync, writeFileSync } = await import('node:fs'), f = new URL('./api.d.ts', import.meta.url);
  writeFileSync(f, applySchemasDts(readFileSync(f, 'utf8')));
}
