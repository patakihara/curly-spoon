// Checks hires.json against types.ts. Run: node check-types.mjs (BAD=1 … 6 plants a mistake)
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolvedSchemas, UNIONS } from '../../../../api/contracts.js';
import { freeComponent } from '../../../../core/compose.js';
import { run } from '../../scenes.mjs';
const ts = createRequire('/opt/node-tools/node_modules/')('typescript'), at = f => new URL(f, import.meta.url).pathname;
const J = JSON.parse(readFileSync(at('hires.json'))), named = JSON.parse(readFileSync(at('../../named-components.json'))), { mods } = await run();
const S = resolvedSchemas(), D = mods.design.components, all = Object.keys(S), { defaults, ...H } = J;
const q = a => [...new Set(a)].map(x => JSON.stringify(x)).join(' | ') || 'never';
const forOf = h => h.contract || forOf(J[h.like]);

// the contracts, the components and the hires' names, from the code
const contracts = all.map(k => {
  const c = S[k].contract, kids = Object.entries(c.slots).map(([n, s]) => `${n}: ${q(UNIONS[s.holds] || [s.holds])}`).join('; ');
  return `  ${k}: { props: ${q(Object.keys(c.props))}; children: { ${kids} }; intents: ${q(c.intents)} };`;
});
const comps = [...new Set([...Object.keys(D), ...Object.keys(named)])].map(c => {
  const f = freeComponent(D, (named[c] || [c])[0]);
  return f && `  ${c}: { props: ${q(Object.keys(f.props))}; slots: ${q(f.slots)}; events: ${q(f.events)} };`;
}).filter(Boolean);
const by = new Set(), walk = v => { if (v && typeof v === 'object') { if (v.by) by.add(v.by); Object.values(v).forEach(walk); } };
walk(H);
writeFileSync(at('types-made.ts'), `// made by check-types.mjs from api/contracts.js and design/components
export interface Contracts {\n${contracts.join('\n')}\n}
export interface BareComponents {\n${comps.join('\n')}\n}
export interface AppComponentNames {\n${all.map(k => `  ${k}: ${q(Object.keys(H).filter(h => forOf(H[h]) === k))};`).join('\n')}\n}
export type ItemName = string;
export type TextId = string;
export type Values = ${q([...by])};
`);

// planted mistakes
const BAD = [
  ['deckHeader', h => { h.bareComponent = 'backHeadr'; }], ['suggestions', h => { h.pick.send = 'play'; }], ['deckHeader', h => { h.strat = h.start; }],
  ['dialog', h => { h.confirm = 'gridCard'; }], ['dropdown', h => { h.text = '$sumary'; }], ['nav', h => { h.by = 'wdth'; }],
];
if (process.env.BAD) { const [n, f] = BAD[process.env.BAD - 1]; f(J[n]); }

const src = `import type { AppComponentsFile } from './types';\nexport const file: AppComponentsFile = ${JSON.stringify(J, null, 1)};`;
const f = at('probe.ts'), o = { strict: true, noEmit: true, skipLibCheck: true, target: 9, module: 99, moduleResolution: 100, types: [] };
const host = ts.createCompilerHost(o), get = host.getSourceFile, has = host.fileExists;
host.getSourceFile = (n, v) => n === f ? ts.createSourceFile(n, src, v) : get(n, v);
host.fileExists = n => n === f || has(n);
const errs = ts.getPreEmitDiagnostics(ts.createProgram([f], o, host));
console.log(Object.keys(H).length, 'app components,', errs.length, 'errors');
for (const x of errs.slice(0, 40)) {
  const line = x.file ? x.file.getLineAndCharacterOfPosition(x.start).line : 0;
  console.log((x.file ? x.file.fileName.split('/').pop() + ' ' + x.file.text.split('\n')[line].trim() : '') + ' | ' + ts.flattenDiagnosticMessageText(x.messageText, ' ').slice(0, 260));
}
