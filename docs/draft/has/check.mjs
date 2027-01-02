// Checks app.json: against types.ts with this app's names (made.ts), and that every name is found in its object or in one around it, never in a sibling.
// node check.mjs · BAD=1…9 plants a mistake · WORDS=1 lists the words of today's config that left it
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
const ts = createRequire('/opt/node-tools/node_modules/')('typescript');
const at = f => new URL(f, import.meta.url).pathname, json = f => JSON.parse(readFileSync(at(f)));
const A = json('app.json'), T = { ...json('../../../design/texts/en.json'), ...json('../../../app/texts/en.json'), ...json('texts.json') }, { texts, ...OLD } = json('../../../app/app-config.json');
const q = a => [...new Set(a)].map(x => JSON.stringify(x)).join(' | ') || 'never', keys = o => Object.keys(o || {});
const objects = [A, A.player, ...Object.values(A.pages), ...Object.values(A.types)], all = k => objects.flatMap(o => keys(o[k]));
const options = o => Object.entries(o.choices || {}).flatMap(([c, x]) => keys(x.options).map(v => `${c}.${v}`));
const fixed = ['about', 'filters', 'player', 'current'];
writeFileSync(at('made.ts'), `// made by check.mjs from app.json and the texts
export type TextId = ${q(keys(T))};
export type ChoiceName = ${q(all('choices'))};
export type FieldName = ${q(all('fields'))};
export type ListName = ${q(all('lists'))};
export type ActionName = ${q(all('actions'))};
export type PageName = ${q(keys(A.pages))};
export type TypeName = ${q(keys(A.types))};
export type SourceName = ${q(keys(A.sources))};
export type ShownName = ${q([...all('choices'), ...all('fields'), ...all('lists'), ...all('actions'), ...keys(A.pages), ...fixed, ...options(A)])};
export type VerbName = 'play' | 'pause' | 'previous' | 'next' | 'skipBack' | 'skipForward' | 'move' | 'clearNext' | 'undo' | 'playThese' | 'add' | 'jumpTo' | 'moveNext' | 'remove' | 'copyLink';
type Plain = 'text' | 'number' | 'flag' | 'image' | 'badge' | 'any' | TypeName;
export type FieldType = Plain | \`\${Plain}?\` | \`[\${Plain}]\` | \`[\${Plain}]?\`;
`);
const L = A.pages.library, BAD = [
  () => { L.choices.view.options.grid = 'view.gird'; }, () => { L.back.shows.push('genres'); }, () => { L.lists.entries.data.from = 'libary'; },
  () => { A.pages.search.front.shows.push('tab'); },          // another page's
  () => { L.front.title.args.count = '$results.total'; },     // another page's
  () => { L.kind = 'backdrop'; }, () => { A.types.song.press = 'playy'; }, () => { A.pages.collection.lists.entries.offers = 'about.retry'; }, () => { delete L.choices.tab.statePolicy; },
];
if (process.env.BAD) BAD[process.env.BAD - 1]();

const src = `import type { AppConfig } from './types';\nexport const app: AppConfig = ${JSON.stringify(A, null, 1)};`, f = at('probe.ts');
const o = { strict: true, noEmit: true, skipLibCheck: true, target: 9, module: 99, moduleResolution: 100, types: [] }, host = ts.createCompilerHost(o), get = host.getSourceFile, has = host.fileExists;
host.getSourceFile = (n, v) => n === f ? ts.createSourceFile(n, src, v) : get(n, v); host.fileExists = n => n === f || has(n);
const errs = ts.getPreEmitDiagnostics(ts.createProgram([f], o, host)).map(x => {
  const line = x.file ? x.file.getLineAndCharacterOfPosition(x.start).line : 0;
  return 'type: ' + (x.file ? x.file.fileName.split('/').pop() + ' ' + x.file.text.split('\n')[line].trim() : '') + ' | ' + ts.flattenDiagnosticMessageText(x.messageText, ' ').slice(-240);
});

const type = t => { const x = A.types[t], b = x.like ? type(x.like) : { fields: [], actions: [] }; return { fields: [...b.fields, ...keys(x.fields), ...keys(x.links), ...keys(x.statePolicy)], actions: [...b.actions, ...keys(x.actions)] }; };
const own = o => [...keys(o.choices), ...keys(o.fields), ...keys(o.lists), ...keys(o.actions), ...(o.filters ? ['filters'] : [])], app = [...own(A), ...keys(A.pages), 'player'];
function look(v, known, where, abouts = []) {
  const miss = (p, how) => { const [a, b] = p.split('.'); if (!known.includes(a)) errs.push(`${where} ${how} “${p}”: nothing it is in has “${a}”`); else if (a === 'about' && b && !abouts.some(t => type(t).fields.includes(b) || type(t).actions.includes(b))) errs.push(`${where} ${how} “${p}”: nothing it is about has that`); };
  const walk = (x, more) => {
    if (typeof x === 'string') { if (x[0] === '$' && !more.includes(x.slice(1).split('.')[0])) miss(x.slice(1), 'reads'); return; }
    if (Array.isArray(x)) return x.forEach(y => walk(y, more)); if (!x || typeof x !== 'object') return;
    for (const [k, y] of Object.entries(x)) { if (k === 'shows') y.forEach(s => miss(s, 'shows')); else if (k === 'offers' && typeof y === 'string') miss(y, 'offers'); else if (k === 'again' || k === 'enter') miss(y, 'waits for'); else if (k === 'scope') miss(y, 'keeps a value for each'); else walk(y, k === 'move' ? ['moved', 'over'] : more); }
  };
  walk(v, []);
}
for (const [n, p] of Object.entries(A.pages)) { look(p, [...own(p), ...app, ...(p.about ? ['about'] : [])], 'page ' + n, p.about); for (const t of p.about || []) if (A.types[t].opens !== n) errs.push(`page ${n} is about ${t}, which opens ${A.types[t].opens}`); }
for (const [n, t] of Object.entries(A.types)) look(t, [...type(n).fields, ...type(n).actions, ...app], 'type ' + n);
look(A.player, [...own(A.player), 'current', 'minutesLeft', ...app], 'player'); look({ ...A, pages: 0, types: 0, player: 0 }, app, 'app');

const strs = (v, s = new Set()) => { if (typeof v === 'string') s.add(v); else if (v && typeof v === 'object') Object.values(v).forEach(x => strs(x, s)); return s; }, now = strs(A);
console.log(`${errs.length} errors · ${keys(A.pages).length} pages, ${all('choices').length} choices, ${all('fields').length} fields, ${all('lists').length} lists, ${all('actions').length} actions, ${keys(A.types).length} types · ${Math.round(JSON.stringify(A).length / 1000)} KB, today ${Math.round(JSON.stringify(OLD).length / 1000)} (both without spaces)`);
errs.slice(0, 40).forEach(e => console.log(' ', e));
if (process.env.WORDS) console.log('left the config:', [...strs(OLD)].filter(x => x in T && !now.has(x)).map(x => `${x} (${T[x]})`).join(' · '));
