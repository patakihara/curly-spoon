// Writes the schemas of api/contracts.js as TypeScript into api/api.d.ts (section M2). Pure: text in, text out.
//   schemasDts()          → the generated block (between the markers)
//   applySchemasDts(dts)  → the file with the block replaced
//   schemasInSync(dts)    → true when the file matches contracts.js
// Run it: node api/gen-contracts.js   (writes api/api.d.ts)

import { UNIONS, INTENT_TS, resolvedSchemas } from './contracts.js';

export const BEGIN = '// <schemas:generated> — from api/contracts.js by api/gen-contracts.js; do not edit';
export const END = '// </schemas:generated>';
const pascal = s => s[0].toUpperCase() + s.slice(1);
const block = (indent, name, lines) => lines.length ? [`${indent}${name}: {`, ...lines.map(l => indent + '  ' + l), `${indent}}`] : [];
const typed = o => Object.entries(o).map(([k, t]) => `${k}: ${t}`);

function slotTs(s) {
  const from = s.from.map(p => `'${p}'`).join(' | '), gives = Object.entries(s.gives).map(([k, p]) => `${k}: '${p}'`).join('; ');
  return `Slot<${pascal(s.holds)}Contract${s.list ? '[]' : ''}${s.optional ? ' | null' : ''}, ${from}${gives ? `, { ${gives} }` : ''}>`;
}
export function schemasDts() {
  const S = resolvedSchemas(), L = [BEGIN];
  for (const [id, X] of Object.entries(S)) {
    const { computed, ...parts } = X.entity, P = pascal(id);
    L.push('', `// ${id}${X.extends ? ` (${X.extends}, and more)` : ''}${X.note ? ': ' + X.note : ''}`, `export interface ${P}Schema {`);
    L.push(...block('  ', 'needs', typed(X.needs)));
    L.push('  entity: {', ...typed(parts).map(l => '    ' + l), ...block('    ', 'computed', typed(computed)), '  }');
    L.push('  contract: {');
    L.push(...block('    ', 'props', Object.entries(X.contract.props).map(([k, p]) => `${k}: From<'${p}'>`)));
    L.push(...block('    ', 'slots', Object.entries(X.contract.slots).map(([k, s]) => `${k}: ${slotTs(s)}`)));
    L.push(`    intents: ${X.contract.intents.map(t => INTENT_TS[t]).join(' | ') || 'never'}`, '  }', '}');
    L.push(`export interface ${P}Contract extends ContractOf<${P}Schema> {}`);
  }
  L.push('');
  for (const [u, ms] of Object.entries(UNIONS)) L.push(`export type ${pascal(u)}Contract = ${ms.map(m => pascal(m) + 'Contract').join(' | ')};`);
  L.push('', 'export interface Schemas {', ...Object.keys(S).map(id => `  ${id}: ${pascal(id)}Schema`), '}', 'export type ContractName = keyof Schemas;', END);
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
