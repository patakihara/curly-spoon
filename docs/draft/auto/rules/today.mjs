// The rules laid over TODAY's schemas (api/contracts.js, api/api.d.ts), as they are: what would come out, against what is written there.
// node today.mjs [words]   words: how a rule knows a config field is core's own: 'all' (it doesn't) | 'list' (a list of field names) | 'type' (PropValue = shown)
import { createRequire } from 'node:module';
const ts = createRequire('/opt/node-tools/node_modules/')('typescript'), R = '/home/user/curly-spoon/';
const { resolvedSchemas } = await import(R + 'api/contracts.js');
const S = resolvedSchemas(), file = R + 'api/api.d.ts', prog = ts.createProgram([file], { strict: true, skipLibCheck: true }), ck = prog.getTypeChecker(), src = prog.getSourceFile(file);
const decl = {}; src.forEachChild(n => { if (ts.isInterfaceDeclaration(n) || ts.isTypeAliasDeclaration(n)) decl[n.name.text] = n; });
const fields = name => { const d = decl[name.replace(/<.*/, '')]; if (!d) return {}; const t = ck.getTypeAtLocation(d), ps = t.isUnion() ? [...new Map(t.types.flatMap(x => ck.getPropertiesOfType(x)).map(p => [p.name, p])).values()] : ck.getPropertiesOfType(t);
  return Object.fromEntries(ps.filter(p => p.declarations).map(p => [p.name, p.declarations[0].type?.getText() || ''])); };
const THING = { ButtonConfig: 'button', SharedButtonConfig: 'button', HeaderItemConfig: 'headerItem', BodyItemConfig: 'bodyItem', HeaderConfig: 'header', PeekConfig: 'header', DetailConfig: 'detail', ParamControlConfig: 'paramControl', ParamControlRowConfig: 'paramControlRow', ParamControlMoreConfig: 'paramControlMore',
  ItemData: 'item', ContentConfig: 'content', ContentNotice: 'contentState', BackLayerConfig: 'backLayer', BackLayerState: 'backLayer', FrontLayerConfig: 'frontLayer', FrontLayerState: 'frontLayer', FrontHeaderConfig: 'frontHeader', PageSheetConfig: 'pageSheet', PageSheetState: 'pageSheet', NavigationConfig: 'navigation', NavigationState: 'navigation', DeckConfig: 'destination', AnyLayerConfig: 'layer', OverlayEntry: 'overlay', SplashConfig: 'splash' };
export const LIST = ['kind', 'id', 'name', 'bind', 'pref', 'param', 'options', 'dataSource', 'params', 'view', 'presentations', 'linkTarget', 'history', 'pages', 'compact', 'collapse', 'blocking', 'timeoutMs', 'item', 'page', 'minMs', 'contractVersion', 'startDeck', 'breakpoints', 'routes', 'persist', 'session', 'shortcuts', 'locales', 'prefs', 'texts', 'dataTypes', 'dataHandshakes', 'buttons', 'statePolicies', 'messages', 'config', 'track'];
const changes = {}; for (const [n, d] of Object.entries(decl)) { const m = /AsksToChange<([^{]+)>\s*\{/.exec(d.getText()), t = /type: ([^;}]+)/.exec(d.getText()); if (m && t) for (const i of t[1].matchAll(/'(\w+)'/g)) changes[i[1]] = [...m[1].matchAll(/'([\w.]+)'/g)].map(x => x[1]); }
const bases = n => [n, ...({ backdropPage: ['page'], appBarPage: ['page'], playerPage: ['page', 'appBarPage'], sheetLayer: ['layer'], drawerLayer: ['layer'], fullscreenLayer: ['layer'] }[n] || [])];
export function derive(n, words) { const s = S[n], out = { props: {}, slots: {}, intents: {} };
  for (const part of ['config', 'data', 'state', 'computed', 'needs']) {
    const fs = part === 'needs' ? s.needs : part === 'computed' ? s.entity.computed : s.entity[part] ? fields(s.entity[part]) : {};
    for (let [k, t] of Object.entries(fs)) { k = k.replace('?', ''); if (k === 'when' || k === 'statePolicy' || k === '__index') continue;
      const names = [...t.matchAll(/\b[A-Z]\w*/g)].map(x => x[0]), first = names.find(x => !['Source', 'Scoped', 'Record', 'Omit'].includes(x));
      if (THING[first] && !/PropValue/.test(t) && !/Record</.test(t)) out.slots[k] = part + '.' + k;
      else if (/^Actions?\b/.test(t)) out.intents.action = part + '.' + k;
      else if (part === 'config' && words === 'type' && !/^(PropValue|Title)\b/.test(t)) continue;
      else if (words !== 'all' && part !== 'needs' && LIST.includes(k) && !(words === 'type' && part === 'config')) continue;
      else out.props[k] = part + '.' + k; } }
  for (const [i, cs] of Object.entries(changes)) if (cs.some(c => bases(n).includes(c.split('.')[0]))) out.intents[i] = cs.join();
  return out; }
const cmp = words => { const T = { props: [0, 0, 0], slots: [0, 0, 0], intents: [0, 0, 0] }, rows = []; let exact = 0;
  for (const n of Object.keys(S)) { const d = derive(n, words), c = S[n].contract, w = { props: c.props, slots: c.slots, intents: Object.fromEntries(c.intents.map(i => [i, i])) }, r = []; 
    for (const k of Object.keys(T)) { const a = Object.keys(w[k]), b = Object.keys(d[k]), same = a.filter(x => b.includes(x)), ex = b.filter(x => !a.includes(x)), mi = a.filter(x => !b.includes(x)); T[k][0] += same.length; T[k][1] += ex.length; T[k][2] += mi.length; if (ex.length) r.push(`  ${k} extra: ${ex.join(' ')}`); if (mi.length) r.push(`  ${k} missing: ${mi.join(' ')}`); }
    if (!r.length) exact++; else rows.push(n, ...r); }
  return { T, rows, exact }; };
if (process.argv[1].endsWith('today.mjs')) { for (const w of ['all', 'list', 'type']) { const { T, exact } = cmp(w); console.log(w.padEnd(5), 'exact', exact, Object.entries(T).map(([k, v]) => `${k} same ${v[0]} extra ${v[1]} missing ${v[2]}`).join(' · ')); } if (process.argv[2]) console.log(cmp(process.argv[2]).rows.join('\n')); }
