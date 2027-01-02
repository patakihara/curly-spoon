// Type-checks the trees. Every node is checked on its own, as if written in TypeScript with the type it has where it stands, so an
// error names the node and not the whole page. Then: sizes core asks for, pieces animations name, and planted mistakes.
import { readFileSync, writeFileSync } from 'node:fs';
const R = '/home/user/curly-spoon/', here = f => new URL(f, import.meta.url).pathname, json = f => JSON.parse(readFileSync(here(f), 'utf8')), J = JSON.stringify;
const ts = (await import('/opt/node-tools/node_modules/typescript/lib/typescript.js')).default;
const STRICT = process.argv.includes('mandatory');
const KINDS = ['row', 'column', 'stack', 'grid'];

// ── what Library's config and the layers call things: name → thing
const app = JSON.parse(readFileSync(R + 'app/app-config.json', 'utf8')), names = {};
const put = (n, t) => { if (names[n] && names[n] !== t) throw new Error(`two things are called ${n}`); names[n] = t; };
const kindOf = { button: 'button', shared: 'button', text: 'text', logo: 'logo', switch: 'switch', find: 'find', detail: 'detailItem', seek: 'seek', paramControl: 'paramControlItem' };
const page = app.decks.find(d => d.id === 'library').page;
// the text called `tab` has to be called something else than the param `tab`
[...page.back.header.items, ...page.front.header.items].forEach(i => put(i.kind === 'text' && i.name === 'tab' ? 'tabName' : i.name, kindOf[i.kind]));
Object.keys(page.params).forEach(n => put(n, 'paramControl')); page.front.content.presentations.forEach(p => put(p.key, 'content'));
put('message', 'text'); put('gateAction', 'button');

const isFill = v => Array.isArray(v) ? v.length > 0 && v.every(isFill) : !!v && typeof v === 'object' && 'use' in v;
function write(comp, trees) {
  const C = comp.components, lines = [], of = [], add = (where, type, value) => { lines.push(`export const n${lines.length}: ${type} = ${J(value)};`); of.push(where); };
  const piece = (id, t, where) => {
    const kind = KINDS.find(k => k in t); add(where, t.use ? `T.Inner<T.DesignScope<'${id}'>, '${t.use}'>` : t.slot ? `T.SlotNode<T.DesignScope<'${id}'>>` : t.each ? `T.EachNode<T.DesignScope<'${id}'>>` : `T.Piece<T.DesignScope<'${id}'>>`, kind ? { ...t, [kind]: [] } : t);
    if (kind) t[kind].forEach((x, i) => piece(id, x, where + '.' + kind + i));
  };
  for (const [id, t] of Object.entries(trees)) [].concat(t).forEach((x, i) => piece(id, x, 'design ' + id + (i || '')));
  const use = (u, T, where) => {
    const own = {}, later = [];
    const { with: W = {}, ...v0 } = u, given = Object.values(W).flatMap(m => Object.keys(m)), ofParent = given.filter(g => g in v0);
    for (const [k, m] of Object.entries(W)) {
      add(`${where}.with.${k}`, `T.Reach<${T}, '${k}'> extends { no: string } ? ['it has no child called', '${k}'] : 'there'`, 'there');
      add(`${where}.with.${k}`, `T.With<T.Reach<${T}, '${k}'>, '${u.use}'>`, m);
      if (STRICT) add(`${where}.with.${k}`, `[T.LeftOut<T.Reach<${T}, '${k}'>, ${Object.values(m).filter(x => typeof x === 'string').map(x => `'${x.replace('$', '')}'`).join(' | ') || 'never'}>] extends [never] ? 'all' : ['left out of ${k}', T.LeftOut<T.Reach<${T}, '${k}'>, ${Object.values(m).filter(x => typeof x === 'string').map(x => `'${x.replace('$', '')}'`).join(' | ') || 'never'}>]`, 'all');
    }
    if (ofParent.length) add(where, `['given twice', '${ofParent.join()}']`, 'once');
    for (const [k, v] of Object.entries(v0)) if (isFill(v) || typeof v === 'string' && C[v] && k !== 'use' && places.has(u.use + '.' + k)) { own[k] = []; later.push([k, v]); } else own[k] = v;
    add(where, `T.Use<${T}, '${u.use}'${given.length ? ', ' + given.map(g => `'${g}'`).join(' | ') : ''}>`, own);
    for (const [k, v] of later) [].concat(v).forEach((x, i) => fill(typeof x === 'string' ? { use: x, from: 'deck' } : x, T, where + '.' + k + (i || '')));
  };
  const fill = (x, T, where) => {
    const { from, each, only, left, but, ...u } = x, key = from || each, H = key ? `T.Reach<${T}, '${key}'>` : T;
    if (key) add(where, `${H} extends { no: string } ? ['nothing here is called', '${key}'] : 'there'`, 'there');
    for (const [n, y] of Object.entries(but || {})) fill({ ...y, each }, T, where + '.but.' + n);
    if (C[u.use]) add(where, `T.Suits<Held<'${C[u.use].for}'>, ${H}> extends true ? 'fits' : ['${u.use} is for another thing']`, 'fits');
    else use(u, H, where);
  };
  for (const [id, { for: thing, ...u }] of Object.entries(C)) {
    const T = `Held<'${thing}'>`;
    if (u.by) { add(id, `T.Ref<T.ThingScope<${T}>>`, u.by); Object.values(u.is).forEach(n => fill({ use: n }, T, id + '.is')); } else use(u, T, id);
  }
  return { text: `import type * as T from './trees';\nimport type { Things } from './schemas';\ntype Held<K extends keyof Things> = Things[K];\n` + lines.join('\n'), of, lines };
}
const places = new Set([...readFileSync(here('components.ts'), 'utf8').matchAll(/^  (\w+): .*?slots: (.*?); events/gm)].flatMap(m => m[2].split(' | ').map(s => m[1] + '.' + s.replace(/"/g, ''))));
const opts = { strict: true, noEmit: true, skipLibCheck: true, module: 99, moduleResolution: 100, target: 9, noErrorTruncation: true };
function check(comp, trees) {
  writeFileSync(here('app-components.ts'), `// written by check-trees.mjs: the app's components and the thing each is for (composition.json); what Library's config calls its things\nimport type { Things } from './schemas';\nexport interface AppComponents { ${Object.entries(comp.components).map(([k, v]) => `${k}: '${v.for}'`).join('; ')} }\nexport interface Names { ${Object.entries(names).map(([k, v]) => `${J(k)}: Things['${v}']`).join('; ')} }\n`);
  const W = write(comp, trees); writeFileSync(here('trees-as-ts.ts'), W.text);
  const prog = ts.createProgram([here('trees-as-ts.ts')], opts), file = prog.getSourceFile(here('trees-as-ts.ts'));
  const deep = m => typeof m === 'string' ? m : m.next ? deep(m.next[m.next.length - 1]) : m.messageText;
  return [...new Set([...prog.getGlobalDiagnostics(), ...prog.getSyntacticDiagnostics(file), ...prog.getSemanticDiagnostics(file), ...prog.getSemanticDiagnostics(prog.getSourceFile(here('trees.ts')))].map(d => {
    const line = d.file === file ? file.getLineAndCharacterOfPosition(d.start).line - 3 : -1;
    return `${W.of[line] || d.file?.fileName.split('/').pop()}: ${deep(d.messageText).slice(0, 210)}`;
  }))];
}
const comp = json('composition.json'), trees = json('component-trees.json'), t0 = Date.now(), errors = check(comp, trees);
console.log(Object.keys(comp.components).length, 'app components,', Object.keys(trees).length, 'design trees,', write(comp, trees).lines.length, 'checks,', errors.length, 'errors,', Date.now() - t0, 'ms');
errors.forEach(e => console.log('  ', e));

// ── core asks these for their height before anything is drawn: does each say it at its top?
for (const [, c] of Object.entries(comp.components).filter(([, c]) => c.use && ['header', 'frontHeader', 'peek', 'navigation'].includes(c.for))) { const t = trees[c.use]; console.log('   height of', c.for, '→', c.use, !t ? '(no tree yet)' : J(t.height) || 'NOT SAID'); }
// ── a press that asks for nothing
const unheard = []; (function look(u, where) { if (!u || typeof u !== 'object') return; if (trees[u.use]) for (const m of new Set([...J(trees[u.use]).matchAll(/"press":"(\w+)"/g)].map(m => m[1]))) if (!(m in u) && m !== 'go') unheard.push(where + ' (' + u.use + '.' + m + ')'); Object.entries(u).forEach(([k, v]) => [].concat(v).forEach(x => look(x, where + '.' + k))); })(comp.components, '');
console.log('   presses that ask for nothing:', unheard.join(' ') || 'none');
// ── pieces the animations name, in the components that have a tree here
const said = [...new Set([...readFileSync(R + 'design/choreography.json', 'utf8').matchAll(/"piece": "([a-zA-Z]+)\.([a-zA-Z]+)/g)].map(m => m[1] + '.' + m[2]))].filter(x => trees[x.split('.')[0]]);
const has = x => { const [c, p] = x.split('.'), s = J(trees[c]); return s.includes(`"name":"${p}"`) || s.includes(`"slot":"${p}"`); };
console.log('   pieces animations name:', said.length, '· there:', said.filter(has).length, '· not:', said.filter(x => !has(x)).join(' '));

if (!errors.length) {
  const copy = x => JSON.parse(J(x));
  const plant = [
    ['with: a prop the child lacks', c => { c.littlePlayer.with.detail.title = '$titel'; }],
    ['with: a child the thing lacks', c => { c.littlePlayer.with.detial = c.littlePlayer.with.detail; delete c.littlePlayer.with.detail; }],
    ['with: a prop the component lacks', c => { c.littlePlayer.with.detail.titel = '$title'; }],
    ['with: a value of the wrong sort', c => { c.littlePlayer.with.detail.title = '$progress'; }],
    ['with: an intent the child lacks', c => { c.littlePlayer.with.detail.open = 'action'; }],
    ['with: the same prop said twice', c => { c.littlePlayer.title = { words: 'nowPlaying.open' }; }],
    ['with taken out: nobody gives the title', c => { delete c.littlePlayer.with; }],
    ['an intent nothing around has', c => { c.littlePlayer.open = 'sheetLayer.openLayr'; }],
    ['a prop the contract lacks', c => { c.dialog.confirm.text = '$confrim'; }],
    ['an intent it may not ask for', c => { c.menu.close = 'setParams'; }],
    ['a place the component lacks', c => { c.deckHeader.bottom = { each: 'items', use: 'iconAction' }; }],
    ['a name nothing has', c => { c.deckHeader.start.from = 'menuu'; }],
    ['a component that is not there', c => { c.menu.items.use = 'menuRwo'; }],
    ['one for the wrong thing', c => { c.libraryBack.panelActions.use = 'chips'; }],
    ['an icon that is not there', c => { c.frontTitle.start.icon = 'expnad'; }],
    ['a setting it lacks', c => { c.tonalButton.emphasis = 'tonl'; }],
    ['something it must be given, left out', c => { delete c.deckHeader.middle.placeholder; }],
    ['plain words, not a text id', c => { c.dialog.cancel.text = 'Cancel'; }],
    ['something around it that is not', c => { c.list.groups.indexed = '$content.indx'; }],
    ['a size its look lacks', (c, t) => { t.navBar.padX = '@hieght'; }],
    ['a prop it is not given, deep down', (c, t) => { t.listRow.stack[0].row[0].row[1].column[0].text = '$titel'; }],
    ['a place it does not have', (c, t) => { t.panelRow.column[1].slot = 'contents'; }],
    ['a word no piece knows', (c, t) => { t.button.gpa = '@iconGap'; }]
  ];
  for (const [what, f] of plant) { const c = copy(comp), t = copy(trees); f(c.components, t); const e = check(c, t); console.log(e.length ? 'caught ' : 'MISSED ', what, e.length ? ' → ' + e[0].slice(0, 120) : ''); }
  check(comp, trees);
}
