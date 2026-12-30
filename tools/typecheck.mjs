// node tools/typecheck.mjs [repoDir]: the TypeScript check of every data file against api/api.d.ts
// Each JSON file is read by TypeScript as if it were written in a .ts file, with its type from api.d.ts. Where that file says only
// `string` for a name (a component, a token, a text, a param of the page), the check puts the names there are, so a name that is gone
// or misspelt is an error too. A component and a hire are also held to what their own component has (its parts, events, settings).
// Each drawing file (<Name>.dc.html) is held to the component it draws: its script and its template may read only that component's
// props, slots, events, sizes and colours, and the drawing helpers in platforms/web/drawing.d.ts.
import { readFile, readdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const NAMES = 'names', ELSEWHERE = '(checked on its own)', LIB = dirname(fileURLToPath(import.meta.resolve('typescript')));
const union = names => { const l = [...new Set(names)]; return l.length ? l.map(n => JSON.stringify(n)).join(' | ') : 'never'; };
const uncommented = v => Array.isArray(v) ? v.map(uncommented) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([k]) => k !== '$description').map(([k, x]) => [k, uncommented(x)])) : v;

// api.d.ts with names in it: { TokenName: '"a" | "b"' } replaces what `export type TokenName = …;` says
function named(dts, types) {
  for (const [name, is] of Object.entries(types)) {
    const at = new RegExp(`export type ${name} = [^;]+;`);
    if (!at.test(dts)) throw new Error('typecheck: api.d.ts has no type ' + name);
    dts = dts.replace(at, () => `export type ${name} = ${is};`);
  }
  return dts;
}

// a drawing file as TypeScript reads it: its script, then a function that reads what its template reads, as support.js does
const PATH = /^[A-Za-z_$][\w$]*(?:\.[\w$]+)*$/;
function drawingAsJs(html, type) {
  const at = html.indexOf('<script type="text/x-dc"'), open = html.indexOf('>', at) + 1, script = html.slice(open, html.indexOf('</script>', open));
  const lineOf = i => html.slice(0, i).split('\n').length, lines = [], from = [];
  const put = (text, line) => text.split('\n').forEach((l, i) => { lines.push(l); from.push(line + i); });
  // `p.visuals || {}` is p.visuals to TypeScript only if what stands in for it has no type of its own ($0: never)
  put(script.replace(/\|\| \{\}/g, '|| $0').replace(/class Component extends DCLogic/, `/** @extends {DCLogic<import('/${type}').Props>} */ class Component extends DCLogic`), lineOf(open));
  put('const $c = new Component(/** @type {any} */ (null)), $all = $both($c.props, $c.renderVals());\n{', 1);
  const names = [new Set()], say = (src, line) => { const e = src.trim(); if (PATH.test(e) && !/^(true|false|null|undefined)$/.test(e)) { const root = e.split('.')[0]; if (root !== '$index') put(`(${names.some(n => n.has(root)) ? '' : '$all.'}${e.replace(/\.(\d+)/g, '[$1]')});`, line); } };
  const body = html.slice(html.indexOf('<x-dc>'), html.indexOf('</x-dc>')), start = html.indexOf('<x-dc>');
  for (const m of body.matchAll(/<sc-for\b([^>]*)>|<\/sc-for>|\{\{([\s\S]+?)\}\}/g)) {
    const line = lineOf(start + m.index);
    if (m[0] === '</sc-for>') { names.pop(); put('}', line); }
    else if (m[2] !== undefined) say(m[2], line);
    else {
      const list = (m[1].match(/list="\{\{\s*([^}]*?)\s*\}\}"/) || [])[1], as = (m[1].match(/\bas="([^"]*)"/) || [])[1] || 'item', root = list.split('.')[0];
      put(`for (const ${as} of ${names.some(n => n.has(root)) ? '' : '$all.'}${list}) {`, line); names.push(new Set([as]));
    }
  }
  put('}', 1);
  return { text: lines.join('\n'), from };
}

export async function typecheck(dir, read = p => readFile(dir + '/' + p, 'utf8')) {
  const imp = p => import(pathToFileURL(dir + '/' + p).href), json = async p => uncommented(JSON.parse(await read(p)));
  const [{ flattenTokens, resolveExtends }, { freeComponent, propOf }, { DERIVED_IDS }, { SCHEMAS, resolvedSchemas }, { writtenOut }] = await Promise.all(['design/load.js', 'core/compose.js', 'core/navigation.js', 'api/contracts.js', 'core/config.js'].map(imp));
  const design = await json('design/design.json'), app = await json('app/app-config.json'), manifest = await json('app/composition.json');
  const loaded = writtenOut(app);   // with what the pages leave out
  const raw = Object.fromEntries(await Promise.all(design.components.map(async id => [id, await json(`design/components/${id}/${id}.json`)])));
  const hires = Object.fromEntries(await Promise.all(manifest.hires.map(async id => [id, await json(`app/hires/${id}/${id}.json`)])));
  const tokenFile = JSON.parse(await read('design/' + design.tokens)), tokens = flattenTokens(tokenFile), choreography = await json('design/' + design.choreography);
  const locales = app.locales.supported.map(l => l.id), texts = {}, designTexts = {};
  for (const l of locales) { designTexts[l] = await json(`design/texts/${l}.json`); texts[l] = { ...designTexts[l], ...await json(`app/texts/${l}.json`) }; }
  let C; try { C = resolveExtends({ components: raw }).components; } catch (e) { return [{ file: 'design/components', at: '', message: e.message }]; }
  const free = Object.fromEntries(Object.keys(raw).map(id => [id, freeComponent(raw, id)]));
  const interactive = id => !!raw[id] && (id === 'interactive' || interactive(raw[id].extends));

  // ── the names there are
  const pages = [];   // [where in app-config.json, the page, the page with what it leaves out]
  const typeOf = p => p.kind === 'backdrop' ? 'BackdropPageConfig' : p.sheet ? 'PlayerPageConfig' : 'AppBarPageConfig';
  app.decks.forEach((d, i) => { pages.push([`decks[${i}].page`, d.page, loaded.decks[i].page]); d.page = ELSEWHERE; });
  app.layers.forEach((l, i) => l.pages.set.forEach((p, k) => { pages.push([`layers[${i}].pages.set[${k}]`, p, loaded.layers[i].pages.set[k]]); l.pages.set[k] = ELSEWHERE; }));
  Object.entries(app.pages || {}).forEach(([k, p]) => { pages.push([`pages.${k}`, p, loaded.pages[k]]); app.pages[k] = ELSEWHERE; });
  ((app.session || {}).gates || []).forEach((g, i) => { pages.push([`session.gates[${i}].page`, g.page, loaded.session.gates[i].page]); g.page = ELSEWHERE; });
  const stepIds = [...JSON.stringify(choreography).matchAll(/"id":"([\w-]+)"/g), ...JSON.stringify(raw).matchAll(/"id":"([\w-]+)"/g)].map(m => m[1]);
  const slotsOf = id => Object.keys(C[id].props || {}).filter(k => propOf(C[id].props[k]).type === 'slot'), partsOf = id => Object.keys(C[id].parts || {});
  // the pieces steps may name: a contract or component, or a slot, prop or part of one. Longer names ('backLayer.header.start': a part
  // of what the slot holds) and endings ('[]', '@before') would be too many for TypeScript, so of those only the written ones that are right
  const contracts = resolvedSchemas(SCHEMAS), pieces = new Set([...Object.keys(C), ...Object.keys(contracts), ...stepIds, 'source', 'target', 'origin']);
  for (const id of Object.keys(C)) for (const p of [...slotsOf(id), ...partsOf(id)]) pieces.add(id + '.' + p);
  for (const [id, { contract }] of Object.entries(contracts)) for (const p of Object.keys({ ...contract.slots, ...contract.props })) pieces.add(id + '.' + p);
  const inner = new Set(Object.keys(C).flatMap(id => [id, ...slotsOf(id), ...partsOf(id), 'text']));
  for (const [, ref, base] of JSON.stringify([choreography, raw]).matchAll(/"((\w+(?:\.\w+)*)(?:\[(?:first|last|\d+)?\])?(?:@before|@after)?)"/g)) {
    const [h, x, ...rest] = base.split('.');
    if (/^(source|target|origin)$/.test(h) || (pieces.has(x ? h + '.' + x : h) && rest.every(r => inner.has(r)))) pieces.add(ref);
  }
  const common = {
    ComponentName: union(Object.keys(raw)), HireName: union(manifest.hires), TokenName: union(Object.keys(tokens)), TextId: union(Object.keys(texts[app.locales.default])), DesignTextId: union(Object.keys(designTexts[app.locales.default])),
    LocaleId: union(locales), DeckId: union(app.decks.map(d => d.id)), LayerId: union(app.layers.map(l => l.id)), PageTemplateId: union(Object.keys(app.pages || {})), PrefName: union(Object.keys(app.prefs)),
    SourceRef: union(Object.keys(app.dataHandshakes)), DataTypeName: union(Object.keys(app.dataTypes)), DerivedId: union(DERIVED_IDS),
    ParamMotion: union(['default', ...choreography.rules.filter(r => r.on.changed === 'page.params' && r.on.motion).map(r => r.on.motion)]), SequenceId: union(Object.keys(choreography.sequences || {})), StepId: union(stepIds),
    PieceRef: union(pieces), Params: 'Record<ParamName, CheckedParam>'
  };
  const source = (await read('api/api.d.ts')).replace('interface TokenRef { token: string }', 'interface TokenRef { token: TokenName }');
  const extra = `
type Keys<T, P extends string> = T extends { [K in P]: infer X } ? keyof X & string : never;
export type PropOf<K extends ContractName> = Keys<Schemas[K]['contract'], 'props'>;
export type SlotOf<K extends ContractName> = Keys<Schemas[K]['contract'], 'slots'>;
export type IntentOf<K extends ContractName> = Keys<Schemas[K]['contract'], 'intents'>;
export type CheckedParam = ParamSpec & (
  | { type: 'choice'; options: Source<ParamOption[]>; range?: never } | { type: 'choices'; options: Source<ParamOption[]>; axis?: never; range?: never }
  | { type: 'number' | 'date'; axis?: never } | { type: 'text' | 'flag'; axis?: never; range?: never });

// a component's own file, held to what that component has once it is resolved
export interface Has { props: string; slots: string; events: string; states: string; sources: string; interactive: boolean; settings: object; offered: object }
export type DefOf<H extends Has> = Omit<ComponentDef, 'picks' | 'events' | 'visuals'> & {
  picks?: H['settings'];
  visuals?: Record<string, Partial<Record<'default' | InteractionState | H['states'], VisualValue>>>;
  events?: { [E in H['events']]?: H['interactive'] extends true ? EventDef : E extends 'scroll' ? EventDef : EventDef & { from: H['sources'] | H['sources'][] } };
};
export type InteractiveName = ${union(Object.keys(raw).filter(interactive))};

// a hire, held to its component on one side and its contract on the other
export type HireOf<K extends ContractName> = { [H in keyof HireContracts]: HireContracts[H] extends K ? H : never }[keyof HireContracts];
export type ClauseOf<H extends Has, K extends ContractName> =
  | { prop: H['props']; from: PropOf<K>; orText?: DesignTextId } | { prop: H['props']; token: TokenName } | { prop: H['props']; text: DesignTextId }
  | { prop: H['props']; from: PropOf<K>; cases: TokenCase[] } | { event: H['events']; send: IntentOf<K> } | { event: H['events']; send: 'setParams' & IntentOf<K>; apply: true }
  | { slot: H['slots']; fill: ({ from: SlotOf<K>; pick?: ItemSelector[] } | { hire: HireOf<K> })[] };
export interface HireDefOf<H extends Has, K extends ContractName> { hires: ComponentName; contract: K; picks?: H['offered']; clauses: ClauseOf<H, K>[] }
export type PlacementOf = { [K in ContractName]: Omit<Placement, 'contract' | 'hire'> & { contract: K; hire: HireOf<K> | null } }[ContractName];
// all of a contract: every prop taken, every slot filled in, every intent sent, by the hire or one it fills a slot with
export interface AllOf<K extends ContractName> { props: Record<PropOf<K>, true>; slots: Record<SlotOf<K>, true>; intents: Record<IntentOf<K>, true> }
export interface HireContracts { ${Object.entries(hires).map(([k, h]) => `${JSON.stringify(k)}: ${JSON.stringify(h.contract)}`).join('; ')} }
export interface CheckedComposition { hires: HireName[]; placements: PlacementOf[]; pages: { page: PageId; placements: PlacementOf[] }[] }
export type States = Record<InteractionState, true>;
`;
  const settings = v => `{ ${Object.entries(v || {}).map(([k, a]) => `${JSON.stringify(k)}?: ${union(a.options || [])}`).join('; ')} }`;
  const has = id => `{ props: ${union(Object.keys(free[id].props))}; slots: ${union(free[id].slots)}; events: ${union(free[id].events)}; states: ${union(C[id].states || [])}; `
    + `sources: ${union(partsOf(id).filter(p => interactive(C[id].parts[p])))}; interactive: ${interactive(id)}; settings: ${settings(C[id].variants)}; offered: ${settings(free[id].variants)} }`;

  // ── the files TypeScript sees: one per data file, `const it: <type> = <the JSON>`
  const files = new Map([[`/${NAMES}.d.ts`, named(source, common) + extra]]), meant = new Map();
  const put = (file, at, type, value, from = NAMES) => { const f = `/check${files.size}.ts`; files.set(f, `import type * as A from '/${from}';\nexport const it: ${type} = ${JSON.stringify(value, null, 1).replaceAll(JSON.stringify(ELSEWHERE), 'null!')};\n`); meant.set(f, { file, at }); };
  for (const id of Object.keys(raw)) put(`design/components/${id}/${id}.json`, '', `A.DefOf<${has(id)}>`, raw[id]);
  put('design/components', '', 'Record<A.InteractiveName, A.States>', Object.fromEntries(Object.keys(raw).filter(interactive).map(id => [id, Object.fromEntries((C[id].states || []).filter(s => ['enabled', 'disabled', 'hover', 'pressed', 'focus', 'keyboardFocus'].includes(s)).map(s => [s, true]))])));
  for (const [id, h] of Object.entries(hires)) put(`app/hires/${id}/${id}.json`, '', free[h.hires] ? `A.HireDefOf<${has(h.hires)}, ${JSON.stringify(h.contract)}>` : 'A.HireDef', h);
  // what a hire takes of its contract, with what the hires inside it take; those are not held to it on their own
  const inside = h => h.clauses.flatMap(c => (c.fill || []).flatMap(x => x.hire && hires[x.hire] ? [x.hire] : [])), within = new Set(Object.values(hires).flatMap(inside));
  const takes = id => {
    const h = hires[id], f = free[h.hires], K = (contracts[h.contract] || {}).contract || {}, by = (key, k) => h.clauses.find(c => c[key] === k), more = inside(h).map(takes);
    const got = { props: Object.keys(f.props).flatMap(k => { const c = by('prop', k); return c ? c.from || [] : k; }), slots: f.slots.flatMap(k => { const c = by('slot', k); return c ? c.fill.flatMap(x => x.from || []) : k; }), intents: h.clauses.flatMap(c => c.send || []) };
    const has = { props: K.props, slots: K.slots, intents: Array.isArray(K.intents) ? Object.fromEntries(K.intents.map(k => [k, 1])) : K.intents };
    return Object.fromEntries(Object.entries(got).map(([part, l]) => [part, { ...Object.fromEntries(l.filter(k => k in (has[part] || {})).map(k => [k, true])), ...Object.assign({}, ...more.map(m => m[part])) }]));
  };
  for (const id of Object.keys(hires)) if (!within.has(id) && free[hires[id].hires]) put(`app/hires/${id}/${id}.json`, 'leaves out', `A.AllOf<${JSON.stringify(hires[id].contract)}>`, takes(id));
  put('app/composition.json', '', 'A.CheckedComposition', manifest);
  put('design/' + design.choreography, '', 'A.Choreography', choreography);
  put('design/' + design.tokens, '$themes', 'Partial<Record<A.Theme, Partial<Record<A.TokenName, string | number>>>>', tokenFile.$themes || {});
  for (const l of locales) put(`design/texts/${l}.json + app/texts/${l}.json`, '', 'Record<A.TextId, string>', texts[l]);
  put('app/app-config.json', '', `Omit<A.AppConfig, 'texts'>`, app);
  // each page again on its own, with the params and the state paths of that page; an intent may name another page's param
  const paths = (o, at = []) => !o || typeof o !== 'object' ? [] : 'reactions' in o ? [at.join('.')] : Object.entries(o).flatMap(([k, x]) => paths(x, [...at, k]));
  for (const [at, page, whole] of pages) {
    const from = 'page' + files.size, params = Object.keys(page.params || {}), own = [...paths(whole.statePolicy), ...params.map(p => 'pending.' + p)];
    const intents = source.replace(/^export interface \w+Intent extends .*$/gm, l => l.replace(/\bParamName\b/g, 'string'))
      .replaceAll('params?: ParamStatePolicies', params.length ? 'params: ParamStatePolicies' : 'params?: ParamStatePolicies');   // a page with params says how each behaves
    files.set(`/${from}.d.ts`, named(intents, { ...common, PieceRef: 'string', ParamName: union(params), StatePath: `\`$\${string}\` | ${own.map(p => `'${p}' | \`${p}.\${string}\``).join(' | ')}` }) + extra);
    put('app/app-config.json', at, 'A.' + typeOf(page), page, from);
  }

  // ── the drawing files, read as JavaScript: only what isn't there counts, the rest of what TypeScript says of plain JavaScript doesn't
  async function drawings() {
    const [{ buildDts }] = await Promise.all(['design/build.js'].map(imp)), web = await json('platforms/web.json');
    const pascal = x => x[0].toUpperCase() + x.slice(1), files = new Map([['/platforms/web/drawing.d.ts', await read('platforms/web/drawing.d.ts')]]), meant = new Map();
    // the page's own globals: React, the browser's
    files.set('/globals.d.ts', ['React', 'window', 'document', 'getComputedStyle', 'matchMedia', 'localStorage', 'requestAnimationFrame', 'cancelAnimationFrame', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'ResizeObserver', 'IntersectionObserver', 'MutationObserver', 'performance', 'console', 'navigator', 'CSS', 'Event', 'CustomEvent', 'KeyboardEvent', 'HTMLElement', 'Element', 'Node', 'location', 'addEventListener', 'removeEventListener', 'queueMicrotask', 'DOMMatrix', 'DOMMatrixReadOnly', 'Image'].map(n => `declare var ${n}: any;`).join('\n')
      + '\ndeclare const $0: never;\ntype $All<T> = { [K in T extends any ? keyof T : never]: T extends any ? K extends keyof T ? T[K] : never : never };\ndeclare function $both<P, V>(props: P, vals: V): $All<V> & Omit<P, keyof $All<V>>;\ndeclare class DCLogic<P> { constructor(props: P); props: P; state: any; setState(s?: any, then?: any): void; forceUpdate(then?: any): void; }\n');
    for (const id of Object.keys(raw)) files.set(`/design/components/${id}/${id}.d.ts`, buildDts(id, raw[id], C[id], '', C[raw[id].extends], tokens).replace(/^export type (ParamValue) = .*$/m, 'export type $1 = any;'));
    const own = new Map(); for (const id of web.implements) if (C[id]) try { own.set(id, await read(pascal(id) + '.dc.html')); } catch (e) {}   // without a file of its own its parent's draws it
    for (const id of web.implements) {
      if (!own.has(id)) continue;
      const name = pascal(id), file = name + '.dc.html', html = own.get(id);
      // it draws its component, and those without a file of their own that extend it or that web.json says it draws (alsoDraws)
      const drawnBy = c => own.has(c) ? c : (Object.entries(web.alsoDraws || {}).find(([, l]) => l.includes(c)) || [])[0] || (raw[c].extends ? drawnBy(raw[c].extends) : null), also = Object.keys(raw).filter(c => c !== id && drawnBy(c) === id);
      const ids = [id, ...also], more = (of, k) => also.length ? ' & Partial<' + also.map(c => `Omit<${pascal(c)}${of}, keyof ${name}${of}>`).join(' & ') + '>' : '';
      const slots = [...new Set(ids.flatMap(slotsOf))], events = [...new Set(ids.flatMap(c => free[c].events))], parts = [...new Set(ids.flatMap(c => partsOf(c).filter(p => C[c].parts[p])))];
      files.set(`/drawn/${id}.d.ts`, `import type { Drawn } from '../platforms/web/drawing';\n${ids.map(c => `import type { ${pascal(c)}Props, ${pascal(c)}Visuals } from '../design/components/${c}/${c}';`).join('\n')}\n`
        + `export type Props = Drawn<Omit<${name}Props${more('Props')}, ${union(slots)}>, ${name}Visuals${more('Visuals')}, ${union(slots)}, ${union(events)}, ${union(parts)}>;\n`);
      const { text, from } = drawingAsJs(html, 'drawn/' + id), f = `/${name}.js`; files.set(f, text + '\nexport {};\n'); meant.set(f, { file, from });
    }
    const program = programOf(files, { strict: false, noImplicitAny: false, allowJs: true, checkJs: true, maxNodeModuleJsDepth: 0 }), out = [];
    const flat = program.getSyntacticDiagnostics(); if (flat.length) throw new Error('typecheck: ' + flat[0].file.fileName + ': ' + ts.flattenDiagnosticMessageText(flat[0].messageText, ' '));
    for (const [f, { file, from }] of meant) for (const d of program.getSemanticDiagnostics(program.getSourceFile(f))) {
      if (!process.env.ALL && ![2304, 2339, 2551, 2552].includes(d.code)) continue;
      if (/on type 'unknown'/.test(ts.flattenDiagnosticMessageText(d.messageText, ' '))) continue;   // a list TypeScript lost track of
      const full = ts.flattenDiagnosticMessageText(d.messageText, '\n');
      const line = from[d.file.getLineAndCharacterOfPosition(d.start).line], message = full.split('\n')[0].replace(/ on type '[\s\S]*$/, m => (m.match(/ Did you mean .*$/) || [''])[0] && '.' + m.match(/ Did you mean .*$/)[0]).replace(/^Property '([^']*)' does not exist/, "reads '$1', which its component does not have"), same = out.find(e => e.file === file && e.message === message);
      if (!same) out.push({ file, at: 'line ' + line, lines: [line], message, full });
      else if (!same.lines.includes(line)) { same.lines.push(line); same.at = 'lines ' + same.lines.sort((a, b) => a - b).join(', '); }
    }
    return out;
  }

  // ── run it: nothing is written to disk
  const options = { strict: true, noEmit: true, target: ts.ScriptTarget.ES2022, lib: ['lib.es2022.d.ts'], types: [], skipLibCheck: true, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler };
  function programOf(files, more = {}) {
  const opts = { ...options, ...more }, base = ts.createCompilerHost(opts), known = f => files.has(f);
  const host = { ...base, getDefaultLibLocation: () => LIB, fileExists: f => known(f) || base.fileExists(f), readFile: f => files.get(f) ?? base.readFile(f), directoryExists: () => true, getDirectories: () => [], getCurrentDirectory: () => '/',
    getSourceFile: (f, v) => known(f) ? ts.createSourceFile(f, files.get(f), v, true) : base.getSourceFile(f, v) };
  return ts.createProgram([...files.keys()], opts, host);
  }
  const program = programOf(files);
  if (process.env.TIMES) console.log('set up', performance.now() | 0);
  const out = [];
  for (const [f, { file, at }] of meant) for (const d of program.getSemanticDiagnostics(program.getSourceFile(f))) {
    const path = pathAt(d.file, d.start), last = m => m.next && m.next.length ? last(m.next[m.next.length - 1]) : m.messageText;
    out.push({ file, at: [at, path].filter(Boolean).join('.').replace(/\.\[/g, '['), message: typeof d.messageText === 'string' ? d.messageText : last(d.messageText), full: ts.flattenDiagnosticMessageText(d.messageText, '\n') });
  }
  out.push(...await drawings());
  if (process.env.TIMES) console.log('checked', performance.now() | 0, files.size);
  const broken = program.getOptionsDiagnostics().concat(program.getSyntacticDiagnostics());
  if (broken.length) throw new Error('typecheck: ' + ts.flattenDiagnosticMessageText(broken[0].messageText, ' '));
  return out;
}
// where in the JSON a place in the .ts file is: 'visuals.width.default'
function pathAt(sf, pos) {
  let n = sf, path = ''; for (let c; (c = ts.forEachChild(n, x => pos >= x.getStart(sf) && pos < x.end ? x : undefined)); n = c) {
    if (ts.isPropertyAssignment(c)) path += (path ? '.' : '') + c.name.text;
    else if (ts.isArrayLiteralExpression(n)) path += '[' + n.elements.indexOf(c) + ']';
  }
  return path;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const t = Date.now(), errs = await typecheck(resolve(process.argv[2] || '.'));
  for (const e of errs) console.log(`${e.file}  ${e.at}\n    ${process.argv.includes('--full') ? e.full : e.message}`);
  console.log(`${errs.length} type errors · ${((Date.now() - t) / 1000).toFixed(1)} s`);
  if (errs.length) process.exitCode = 1;
}
