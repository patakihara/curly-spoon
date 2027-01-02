// app.json against schemas.ts, every name against what is around it, and what the contract rule gives (contract-test.ts). BAD=1…12 plants a mistake.
import { createRequire } from 'node:module'; import { readFileSync, writeFileSync } from 'node:fs';
import { whole, look, appScope, playerScope, typeScope, pageScope } from './names.mjs'; import { TEXTS } from './texts.mjs';
const ts = createRequire('/opt/node-tools/node_modules/')('typescript'), at = f => new URL(f, import.meta.url).pathname, json = f => JSON.parse(readFileSync(at(f)));
const A = json('app.json'), q = a => [...new Set(a)].map(x => JSON.stringify(x)).join(' | ') || 'never', keys = o => Object.keys(o || {});
const all = []; (function walk(v) { if (v && typeof v === 'object') { all.push(v); Object.values(v).forEach(walk); } })(A);
const named = k => all.flatMap(o => o[k] && !Array.isArray(o[k]) && typeof o[k] === 'object' ? keys(o[k]) : []);
writeFileSync(at('made.ts'), `// made by check.mjs from app.json and the texts
export type TextId = ${q(keys(TEXTS.en))};
export type SourceName = ${q(keys(A.sources))};
export type TypeName = ${q(keys(A.types))};
export type ListedName = ${q([...['choices', 'lists', 'actions', 'pages', 'places', 'over', 'data'].flatMap(named), 'filters', 'tab', 'item', 'navigation', 'places', 'notes', 'current', '$current.playing'])};
export type VerbName = 'toggle' | 'previous' | 'next' | 'skipBack' | 'skipForward' | 'clearNext' | 'undo' | 'jumpTo' | 'moveNext' | 'remove' | 'move' | 'playThese' | 'addNext' | 'addLast';
export type SendName = 'request' | 'removeRequest' | 'retryRequest' | 'restoreRequest' | 'keep' | 'move' | 'removeDownloads';
type Plain = 'text' | 'number' | 'flag' | 'image' | 'badge' | 'about' | TypeName;
export type FieldKind = Plain | \`\${Plain}?\` | \`[\${Plain}]\` | \`[\${Plain}]?\`;
`);
const L = A.places.library, M = L.tabs.music, BAD = [
  () => { M.choices.view.options.grid = 'view.gird'; }, () => { M.back.shows.push('genres'); }, () => { M.lists.entries.data.from = 'libary'; },
  () => { M.front.shows.push('category'); },                     // another page's
  () => { L.back.shows.push('view'); },                          // a tab's: inside, not around
  () => { M.front.title.args.count = '$results.total'; }, () => { L.kind = 'backdrop'; }, () => { A.types.song.press = 'playy'; },
  () => { A.types.collection.page.lists.entries.offers = 'subscribe'; },   // only a podcast's
  () => { delete A.choices.theme.statePolicy; }, () => { A.types.album.actions = { x: { label: 'menu.play', does: { do: 'playThese', with: { these: '$sogns' } } } }; }, () => { A.types.spoken.playing.push('lyrics'); }];
if (process.env.BAD) BAD[process.env.BAD - 1]();

const src = `import type { AppConfig } from './schemas';\nexport const app: AppConfig = ${JSON.stringify(A, null, 1)};`, f = at('probe.ts');
const o = { strict: true, noEmit: true, skipLibCheck: true, target: 9, module: 99, moduleResolution: 100, types: [] }, host = ts.createCompilerHost(o), get = host.getSourceFile, exists = host.fileExists;
host.getSourceFile = (n, v) => n === f ? ts.createSourceFile(n, src, v) : get(n, v); host.fileExists = n => n === f || exists(n);
const errs = ts.getPreEmitDiagnostics(ts.createProgram([f, at('contract-test.ts')], o, host)).map(x => { const l = x.file ? x.file.getLineAndCharacterOfPosition(x.start).line : 0; return 'type: ' + (x.file ? x.file.fileName.split('/').pop() + ' ' + x.file.text.split('\n')[l].trim().slice(0, 120) : '') + ' | ' + ts.flattenDiagnosticMessageText(x.messageText, ' ').slice(-260); });

// names. `more`: what is there only in this place
const W = whole(A), bad = (w, n) => errs.push(`${w}: nothing here or around it is called “${n}”`), app = appScope(W), player = playerScope(W, app);
const CURRENT = { ...typeScope(W.types.song).names, ...typeScope(W.types.spoken).names, playing: {} };
function path(p, s, w, more = []) {
  const [a, b] = p.split('.'); if (more.includes(a)) return; const x = look(s, a); if (!x) return bad(w, p);
  if (a === 'current' && b && !(b in CURRENT)) bad(w, p);
  if (b && x.is === 'choice' && !['typed', 'label'].includes(b)) bad(w, p); if (b && x.is === 'field') bad(w, p);
}
function values(v, s, w, more) { if (typeof v === 'string') { if (v[0] === '$') path(v.slice(1), s, w, more); } else if (Array.isArray(v)) v.forEach(x => values(x, s, w, more)); else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) k !== 'set' || typeof x !== 'object' || v.open ? values(x, s, w, more) : keys(x).forEach(n => { path(n, s, w); values(x[n], s, w, more); }); }
const shows = (l, s, w) => (l || []).forEach(n => path(n.replace('$', ''), s, w + ' shows'));
function parts(x, s, w) {
  for (const [n, c] of Object.entries(x.choices || {})) { values({ ...c, data: 0 }, s, w + '.' + n, ['option']); (c.data?.with || []).forEach(k => path(k, s, w + '.' + n)); }
  (x.filters?.data.with || []).forEach(k => path(k, s, w + '.filters'));
  for (const [n, l] of Object.entries(x.lists || {})) { const t = w + '.' + n; (l.data.with || []).forEach(k => path(k, s, t)); values([l.title, l.empty], s, t); if (l.offers) path(l.offers, s, t + ' offers'); values(l.move, s, t, ['moved', 'over', 'index']); values(l.each, s, t, ['index']); if (l.each?.press && !(l.each.press in l.each.actions)) bad(t, l.each.press); values(l.groupActions, s, t, ['more']); }
  values(x.actions, s, w);
}
function page(p, up, w) {
  const s = pageScope(p, up); parts(p, s, w); values([p.title, p.summary], up, w); values([p.back?.title, p.front?.title], s, w); shows(p.back?.shows, s, w + '.back'); shows(p.front?.shows, s, w + '.front');
  for (const [v, pol] of Object.entries(p.statePolicy || {})) { values(pol.default, s, w); for (const r of pol.reactions || []) if (typeof r.on === 'object') path(Object.values(r.on)[0], s, `${w}.${v} waits for`); }
  for (const [n, t] of Object.entries(p.tabs || {})) page(t, s, w + '.' + n); for (const [n, t] of Object.entries(p.pages || {})) page(t, s, w + '.' + n);
}
parts({ choices: W.choices }, app, 'app'); shows(W.navigation.shows, app, 'navigation');
for (const k of ['places', 'over', 'gates']) for (const [n, p] of Object.entries(W[k])) page(p, app, n);
parts(W.player, player, 'player'); page(W.player.page, player, 'player.page');
for (const [n, t] of Object.entries(W.types)) {
  const s = typeScope(t, t.fields?.at ? player : app); parts(t, s, n); if (t.press && !(t.press in t.actions)) bad(n + ' press', t.press); (t.playing || []).forEach(k => path(k, player, n + '.playing')); if (t.page) page(t.page, s, n + '.page');
}
const counts = { pages: named('places').length + named('over').length + named('gates').length + named('pages').length + named('tabs').length + all.filter(x => x.page).length, choices: named('choices').length, lists: named('lists').length, actions: named('actions').length, types: keys(A.types).length };
console.log(`${errs.length} errors · ${Object.entries(counts).map(([k, n]) => n + ' ' + k).join(', ')} · ${all.filter(x => 'if' in x || 'when' in x || 'equals' in x || 'kind' in x && x.kind !== '$filters.kind').length} conditions or kinds · ${(JSON.stringify(A).length / 1000).toFixed(1)} KB without spaces`);
[...new Set(errs)].slice(0, 40).forEach(e => console.log(' ', e));
