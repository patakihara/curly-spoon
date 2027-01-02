// app.json against schemas.ts, and every '$path' against what is around it (that part is today.mjs: it stops at a name nobody has). BAD=1 … 6 plants a mistake.
import { createRequire } from 'node:module'; import { readFileSync } from 'node:fs';
const ts = createRequire('/opt/node-tools/node_modules/')('typescript'), at = f => new URL(f, import.meta.url).pathname, A = JSON.parse(readFileSync(at('app.json'))), L = A.decks.library.page;
const BAD = [() => L.back.controls.sort.then.opts = [], () => L.front.actions.filter.then.does = { tog: '$backOpen' }, () => L.statePolicy.sort = { per: '$tab' }, () => L.front.list.on = '$entries', () => L.back.controls.tab.value = 'tab', () => A.bar.kind = 'bar'];
if (process.env.BAD) BAD[process.env.BAD - 1]();
const f = at('probe.ts'), src = `import type { AppConfig } from './schemas';\nexport const app: AppConfig = ${JSON.stringify(A, null, 1)};`, o = { strict: true, noEmit: true, skipLibCheck: true, target: 9, module: 99, moduleResolution: 100, types: [] };
const host = ts.createCompilerHost(o), get = host.getSourceFile, has = host.fileExists; host.getSourceFile = (n, v) => n === f ? ts.createSourceFile(n, src, v) : get(n, v); host.fileExists = n => n === f || has(n);
const errs = ts.getPreEmitDiagnostics(ts.createProgram([f], o, host)); console.log(errs.length, 'errors');
for (const x of errs.slice(0, 12)) { const l = x.file ? x.file.getLineAndCharacterOfPosition(x.start).line : 0; console.log(x.file?.fileName.split('/').pop(), l, x.file?.text.split('\n')[l].trim().slice(0, 120), '|', ts.flattenDiagnosticMessageText(x.messageText, ' ').slice(-300)); }
