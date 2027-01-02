// Three ways a rule could know that a field is core's own, counted over things.ts. What `inner` says is taken as right.
import { createRequire } from 'node:module';
const ts = createRequire('/opt/node-tools/node_modules/')('typescript'), f = new URL('things.ts', import.meta.url).pathname;
const prog = ts.createProgram([f], { strict: true, skipLibCheck: true, target: 9, module: 99, moduleResolution: 100, types: [], lib: ['lib.es2022.d.ts'] }), ck = prog.getTypeChecker(), sf = prog.getSourceFile(f);
const T = ck.getTypeAtLocation(sf.statements.find(n => ts.isInterfaceDeclaration(n) && n.name.text === 'Things')), ty = s => ck.getTypeOfSymbolAtLocation(s, sf), ps = t => ck.getPropertiesOfType(t);
const txt = s => (s.declarations?.[0].type?.getText() || ck.typeToString(ty(s))), isThing = t => { t = ck.getNonNullableType(t); const e = ck.isArrayType(t) ? ck.getTypeArguments(t)[0] : t; return !!(e.isUnion() ? e.types[0] : e).getProperty?.('thing'); };
const scalar = t => { t = ck.getNonNullableType(t); const u = t.isUnion() ? t.types : [t]; return u.every(x => x.flags & (ts.TypeFlags.BooleanLike | ts.TypeFlags.NumberLike | ts.TypeFlags.StringLiteral)); }, isBy = t => !!ck.getNonNullableType(t).getProperty?.('by');
const seen = new Map(); for (const t of ps(T)) { const X = ty(t), I = X.getProperty('inner'); for (const [own, P] of [[false, X], [true, I && ty(I)]]) for (const part of ['config', 'data', 'state']) { const s = P && P.getProperty?.(part); if (s) for (const p of ps(ty(s))) { if (p.name === 'when' || p.name === 'statePolicy') continue; seen.set(`${t.name}.${part}.${p.name}`, { own, part, t: ty(p), txt: txt(p) }); } } }
const sayShown = x => isThing(x.t) || /Actions|Action\b/.test(x.txt) || (x.part === 'config' ? /PropValue|Words|Flag|Title/.test(x.txt) : isBy(x.t) || scalar(x.t) || (x.part === 'data' && /ItemText|ImageRef|BadgeView|string|number/.test(x.txt)));
const all = [...seen], own = all.filter(([, x]) => x.own), wrong = all.filter(([, x]) => sayShown(x) === x.own);
for (const part of ['config', 'data', 'state']) console.log(part, 'fields', all.filter(([, x]) => x.part === part).length, 'core\'s own', own.filter(([, x]) => x.part === part).length, 'told wrong by their type', wrong.filter(([, x]) => x.part === part).length);
console.log('\nwrong by type:', wrong.map(([k, x]) => k + (x.own ? ' (would show)' : ' (would hide)') ).join(', '));
