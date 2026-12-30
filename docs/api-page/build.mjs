// Builds the API page from the code, and api.md beside this file from the page. node docs/api-page/build.mjs <out.html>
// What is read: api/contracts.js (the schemas), api/api.d.ts (the types), app/app-config.json (the examples), design/ (the animations). The words: words.mjs, and config-words.mjs for the app-config.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolvedSchemas, SCHEMAS, UNIONS, INTENT_TS } from '../../api/contracts.js';
import { GROUPS, OBJECTS, SHARED, FILES, ACTIONS, PLAYER_INTENTS } from './words.mjs';
import { loadDesign } from '../../design/load.js';
import { stepsFor } from '../../core/layout.js';
import { markdown } from './markdown.mjs';
import { draftSection } from '../draft/words.mjs';
import { configSection, dataFields, CONFIG_PARTS } from './config-words.mjs';

const at = p => new URL('../../' + p, import.meta.url), read = p => readFileSync(at(p), 'utf8');
const S = resolvedSchemas(), dts = read('api/api.d.ts'), app = JSON.parse(read('app/app-config.json')), style = readFileSync(new URL('./page.css', import.meta.url), 'utf8');
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const pascal = s => s[0].toUpperCase() + s.slice(1);

// ── types: a named interface's members, each { name, optional, type, note }
function bodyOf(name) {
  const m = new RegExp(`export interface ${name}(?:<[^>]*>)?(?: extends ([^{]+?))? \\{`).exec(dts); if (!m) return null;
  let d = 1, i = m.index + m[0].length; const a = i;
  while (d && i < dts.length) { if (dts[i] === '{') d++; if (dts[i] === '}') d--; i++; }
  return { ext: m[1], body: dts.slice(a, i - 1) };
}
function members(name, inherit = true) {
  const B = bodyOf(name); if (!B) return [];
  const out = []; let depth = 0, cur = '';
  const push = note => { const t = /^(\[?[\w: ]+\]?)(\?)?:\s*([\s\S]+)$/.exec(cur.trim()); if (t) out.push({ name: t[1], optional: !!t[2], type: t[3].trim(), note: note || '' }); cur = ''; };
  for (const line of B.body.split('\n')) {
    const c = line.indexOf('//'), code = c < 0 ? line : line.slice(0, c), note = c < 0 ? '' : line.slice(c + 2).trim();
    for (const ch of code) { if ('{[(<'.includes(ch)) depth++; if ('}])>'.includes(ch)) depth--; if (ch === ';' && !depth) push(note); else cur += ch; }
    if (!depth && cur.trim()) push(note);
  }
  if (!inherit) return out;
  const parent = B.ext && /^(\w+)/.exec(B.ext)[1];
  const base = parent && !/^(AsksToChange|ContractOf|Pick|Record)$/.test(parent) ? members(parent) : [];
  return [...base.filter(b => !out.some(o => o.name === b.name)), ...out];
}
const changesOf = intent => { const m = new RegExp(`export interface ${INTENT_TS[intent]} extends AsksToChange<([^{]+)> \\{`).exec(dts); return m ? [...m[1].matchAll(/'([^']+)'/g)].map(x => x[1]) : []; };

// ── code, coloured
const KW = /^(interface|type|extends|export|true|false|null|never)$/, PRIM = /^(string|number|boolean|unknown)$/;
function code(src, lang = 'ts') {
  const out = src.replace(/(\/\/[^\n]*)|('[^'\n]*'|"[^"\n]*")|([A-Za-z_$][\w$]*)|([^A-Za-z_$'"/]+|.)/g, (_, c, s, w, o) =>
    c ? `<i>${esc(c)}</i>` : s ? `<b class="s">${esc(s)}</b>` : w ? (KW.test(w) ? `<b class="k">${w}</b>` : PRIM.test(w) || (lang === 'ts' && /^[A-Z]/.test(w)) ? `<b class="t">${w}</b>` : esc(w)) : esc(o));
  return `<pre><code>${out}</code></pre>`;
}
const pad = (rows, ind = '  ') => { const w = Math.min(34, Math.max(...rows.map(r => r[0].length))); return rows.map(([l, n]) => ind + (n ? l.padEnd(w) + '  // ' + n : l)).join('\n'); };
const fieldRows = m => pad(m.map(x => [`${x.name}${x.optional ? '?' : ''}: ${x.type}`, x.note]));
const typeCode = name => { const u = unionOf(name); if (u) return familyCode(name, u); const m = members(name); return m.length ? `interface ${name} {\n${fieldRows(m)}\n}` : ''; };
// a union of interfaces: its names, what they share, then what each adds
const unionOf = t => { const u = new RegExp(`export type ${t} = ([\\w |]+);`).exec(dts); return u && u[1].split('|').map(x => x.trim()); };
function familyCode(name, parts) {
  const bases = [...new Set(parts.map(p => (bodyOf(p) || {}).ext).filter(Boolean))];
  const own = p => { const ext = (bodyOf(p) || {}).ext, base = ext ? members(ext) : []; return `interface ${p}${ext ? ' extends ' + ext : ''} {\n${fieldRows(members(p).filter(m => !base.some(b => b.name === m.name && b.type === m.type)))}\n}`; };
  return [`type ${name} = ${parts.join(' | ')}`, ...bases.map(typeCode), ...parts.map(own)].join('\n\n');
}
const json = (v, ind = 0) => {
  const p = '  '.repeat(ind), q = p + '  ';
  if (Array.isArray(v)) return v.length ? v.every(x => typeof x !== 'object' || x === null) ? '[' + v.map(x => json(x)).join(', ') + ']' : `[\n${v.map(x => q + json(x, ind + 1)).join(',\n')}\n${p}]` : '[]';
  if (v && typeof v === 'object') { const e = Object.entries(v), flat = `{ ${e.map(([k, x]) => k + ': ' + json(x)).join(', ')} }`; if (e.length && e.length < 4 && flat.length < 40 && !flat.includes('\n')) return flat; return e.length ? `{\n${e.map(([k, x]) => q + (/^[\w$]+$/.test(k) ? k : `'${k}'`) + ': ' + json(x, ind + 1)).join(',\n')}\n${p}}` : '{}'; }
  return typeof v === 'string' ? `'${v}'` : String(v);
};

// ── the schema of one object, as it is written in the API: its section of the generated block
function schemaCode(id) {
  const m = new RegExp(`\n// ── ${id}\\b[^\n]*\n([\\s\\S]*?)(?=\n\n)`).exec(dts);
  return m[0].trim();
}
// what a schema has from those it extends, nearest first: [who, the names it does not write itself]
function inherited(id) {
  const out = [], have = new Set(), names = X => {
    const { computed, ...parts } = X.entity || {}, C = X.contract;
    return [...Object.keys(parts), ...Object.keys(computed || {}), ...Object.keys(X.needs || {}).map(k => k.replace('?', '')), ...Object.keys(C.props || {}), ...Object.keys(C.slots || {}), ...(C.intents || []).map(t => t === 'action' ? 'its own action' : t)];
  };
  names(SCHEMAS[id]).forEach(n => have.add(n));
  for (let c = SCHEMAS[id].extends; c; c = SCHEMAS[c].extends) {
    const fresh = [...new Set(names(SCHEMAS[c]))].filter(n => !have.has(n)); fresh.forEach(n => have.add(n));
    if (fresh.length) out.push([c, fresh]);
  }
  return out;
}

// the interfaces a type name stands for: its own, or each of its union's
const named = t => { const u = unionOf(t); return u ? u.flatMap(named) : [t]; };

// ── the drawing of one object: what it is made of on the left, what crosses to its component on the right
const own = { backLayer: 'backLayer', frontLayer: 'frontLayer', pageSheet: 'pageSheet', appBarPage: 'appBarPage', playerPage: 'appBarPage', sheetLayer: 'layer', drawerLayer: 'layer', fullscreenLayer: 'layer' };
function drawing(id) {
  const X = S[id], E = X.entity, C = X.contract, R = 19, GAP = 13, L = [], pos = {};
  const typeFields = t => t.split('|').map(x => x.trim().replace(/\[\]$/, '')).flatMap(named).flatMap(members).map(m => m.name).filter((n, i, a) => a.indexOf(n) === i && !n.startsWith('['));
  const groups = [
    ['needs', 'given by what holds it', Object.keys(X.needs).map(k => k.replace('?', ''))],
    ...['config', 'data', 'state'].filter(k => E[k]).map(k => [k, { config: 'you write it', data: 'from the backend', state: 'core keeps it' }[k], typeFields(E[k]).filter(n => !['statePolicy', 'kind', 'id', 'name', 'config', 'opener', 'template'].includes(n) || C.props.deck === k + '.' + n)]),
    ['computed', 'core works it out', Object.keys(E.computed).map(k => k.replace('?', ''))],
  ].filter(g => g[2].length);
  const used = new Set();
  const src = p => { const [a, b] = p.split('.'); used.add(a + '.' + b); return a + '.' + b; };
  const lines = [], right = [];
  const props = Object.entries(C.props).map(([k, p]) => ({ k, from: [src(p)], cls: 'p' }));
  const slots = Object.entries(C.slots).map(([k, s]) => ({ k, from: [...new Set([...s.from, ...(s.while ? [s.while] : [])].map(src))], gives: Object.values(s.gives).flat().map(src), cls: 'q', opt: s.optional }));
  const intents = C.intents.map(t => ({ k: t === 'action' ? 'its own action' : t, cls: 'n', to: t === 'action' ? [] : changesOf(t).filter(f => own[id] && f.startsWith(own[id] + '.')).map(f => 'state.' + f.split('.')[1]) }));
  // the lines cross as little as they can: what becomes a prop comes first, then what fills a slot, then what only core reads;
  // props and slots follow the order of what they come from
  const role = p => props.some(r => r.from.includes(p)) ? 0 : slots.some(r => r.from.includes(p)) ? 1 : slots.some(r => r.gives.includes(p)) ? 2 : 3;
  const first = g => Math.min(...g[2].map(f => role(g[0] + '.' + f)));
  for (const g of groups) g[2].sort((a, b) => role(g[0] + '.' + a) - role(g[0] + '.' + b));
  groups.sort((a, b) => first(a) - first(b));
  const place = groups.flatMap(g => g[2].map(f => g[0] + '.' + f)), by = r => Math.min(...r.from.map(p => place.indexOf(p)));
  props.sort((a, b) => by(a) - by(b)); slots.sort((a, b) => by(a) - by(b));
  let y = 8;
  for (const [g, note, fields] of groups) {
    L.push(`<text class="h" x="4" y="${y + 11}">${g}</text><text class="m" x="${12 + g.length * 9.6}" y="${y + 11}">${note}</text>`); y += R;
    for (const f of fields) { pos[g + '.' + f] = y + 9; y += R; }
    y += GAP;
  }
  const left = y; y = 8;
  const col = 226;
  for (const [title, list] of [['props', props], ['slots', slots], ['intents', intents]]) {
    if (!list.length) continue;
    right.push(`<text class="h" x="${col}" y="${y + 11}">${title}</text>`); y += R;
    for (const r of list) { r.y = y + 9; right.push(`<circle class="${r.cls}" cx="${col + 3}" cy="${r.y}" r="3.2"/><text x="${col + 12}" y="${r.y + 4}">${esc(r.k)}</text>`); y += R; }
    y += GAP;
  }
  const H = Math.max(left, y) - 4;
  for (const [p, py] of Object.entries(pos)) L.push(`<text class="${used.has(p) || intents.some(i => i.to.includes(p)) ? '' : 'm'}" x="12" y="${py + 4}">${esc(p.split('.')[1])}</text>`);
  const curve = (p, r, cls, back) => { const a = pos[p]; if (a == null) return; const x0 = 18 + p.split('.')[1].length * 7.2, x1 = col - 3; lines.push(`<path class="${cls}" d="M${back ? x1 : x0} ${back ? r.y : a} C${back ? x1 - 60 : Math.max(x0 + 30, 150)} ${back ? r.y : a} ${back ? Math.max(x0 + 40, 140) : x1 - 50} ${back ? a : r.y} ${back ? x0 + 6 : x1} ${back ? a : r.y}"${back ? ' marker-end="url(#ar)"' : ''}/>`); };
  props.forEach(r => r.from.forEach(p => curve(p, r, 'lp')));
  slots.forEach(r => { r.from.forEach(p => curve(p, r, 'lq')); [...new Set(r.gives)].filter(p => !r.from.includes(p)).forEach(p => curve(p, r, 'lg')); });
  intents.forEach(r => r.to.forEach(p => curve(p, r, 'ln', true)));
  return `<svg class="flow" viewBox="0 0 360 ${H}" role="img" aria-label="${esc(OBJECTS[id].name)}: where each prop and slot comes from"><rect class="side" x="${col - 14}" y="0" width="${360 - col + 14}" height="${H}" rx="8"/>${lines.join('')}${L.join('')}<g class="out">${right.join('')}</g></svg>`;
}

// ── a small phone, with the object marked
const SCENES = {
  deck: '<rect class="bk" width="90" height="144"/><circle cx="12" cy="16" r="5" class="ln1"/><rect x="24" y="13" width="26" height="5" class="ln1"/><rect x="6" y="36" width="24" height="9" rx="4" class="ln1"/><rect x="33" y="36" width="24" height="9" rx="4" class="ln1"/><path class="fr" d="M0 68a8 8 0 0 1 8-8h74a8 8 0 0 1 8 8v76H0z"/><rect x="7" y="67" width="24" height="4" class="ln2"/>' + [84, 98, 112].map(y => `<rect x="7" y="${y}" width="10" height="10" rx="2" class="ln2"/><rect x="21" y="${y + 3}" width="44" height="4" class="ln2"/>`).join('') + '<rect class="fr2" y="128" width="90" height="16"/><rect class="nv" y="144" width="90" height="16"/><circle cx="18" cy="152" r="3" class="ln2"/><circle cx="45" cy="152" r="3" class="ln2"/><circle cx="72" cy="152" r="3" class="ln2"/>',
  open: '<rect class="bk" width="90" height="160"/><rect x="24" y="13" width="26" height="5" class="ln1"/>' + [30, 50, 70, 88].map(y => `<rect x="7" y="${y}" width="22" height="9" rx="4" class="ln1"/><rect x="32" y="${y}" width="18" height="9" rx="4" class="ln1"/><rect x="53" y="${y}" width="26" height="9" rx="4" class="ln1"/>`).join('') + '<path class="fr" d="M0 114a8 8 0 0 1 8-8h74a8 8 0 0 1 8 8v46H0z"/><rect x="7" y="114" width="24" height="4" class="ln2"/>',
  bar: '<rect class="fr" width="90" height="160"/><rect x="7" y="8" width="8" height="5" class="ln2"/><rect x="8" y="24" width="38" height="38" rx="4" class="ln2"/><rect x="50" y="28" width="30" height="5" class="ln2"/><rect x="50" y="38" width="22" height="4" class="ln2"/><circle cx="76" cy="62" r="8" class="bk"/><rect x="7" y="84" width="50" height="4" class="ln2"/>' + [100, 114, 128, 142].map(y => `<rect x="7" y="${y}" width="58" height="4" class="ln2"/>`).join(''),
  player: '<rect class="bk" width="90" height="160"/><rect x="18" y="16" width="54" height="54" rx="4" class="ln1"/><rect x="25" y="78" width="40" height="5" class="ln1"/><rect x="10" y="95" width="70" height="2" class="ln1"/><circle cx="45" cy="110" r="7" class="ln1"/><path class="fr" d="M0 130a8 8 0 0 1 8-8h74a8 8 0 0 1 8 8v30H0z"/><rect x="8" y="130" width="18" height="4" class="ln2"/><rect x="36" y="130" width="18" height="4" class="ln2"/><rect x="64" y="130" width="18" height="4" class="ln2"/>',
  splash: '<rect class="bk" width="90" height="160"/><circle cx="45" cy="76" r="14" class="ln1"/>',
};
SCENES.drawer = SCENES.deck + '<rect class="fr2" width="62" height="160"/>' + [22, 40, 58].map(y => `<circle cx="12" cy="${y}" r="4" class="ln2"/><rect x="22" y="${y - 2}" width="30" height="4" class="ln2"/>`).join('');
SCENES.dialog = SCENES.deck + '<rect class="fr2" x="12" y="52" width="66" height="50" rx="8"/><rect x="20" y="62" width="34" height="5" class="ln2"/><rect x="20" y="73" width="46" height="4" class="ln2"/><rect x="52" y="88" width="18" height="6" rx="3" class="ln2"/>';
const phone = id => { const [sc, x, y, w, h] = OBJECTS[id].where; return `<svg class="phone" viewBox="-3 -3 96 166" role="img" aria-label="Where it is on the screen"><g clip-path="url(#ph)">${SCENES[sc]}</g><rect class="rim" width="90" height="160" rx="10"/><rect class="mark" x="${x - 1}" y="${y - 1}" width="${w + 2}" height="${h + 2}" rx="4"/></svg>`; };

// ── one object
const who = id => SCHEMAS[id].base ? `<a href="#every-${id}">every ${id}</a>` : link(id);
const inherits = id => inherited(id).map(([from, names]) => `From ${who(from)}: ${list(names.map(n => `<code>${n}</code>`))}.`).join(' ');
// ── a base: what its children share
const shared = id => `<article id="every-${id}"><h3>${esc(SHARED[id].name)}</h3><p>${esc(SHARED[id].what)}</p>
<p class="meta">Shared by ${list(UNIONS[id].map(link))}.</p>
<details><summary>The schema they extend</summary>${code(schemaCode(id))}</details></article>`;
// each base once, above the first group that has a child of it
const sharedIn = ids => Object.keys(SHARED).filter(b => GROUPS.find(g => g[2].some(id => UNIONS[b].includes(id)))[2] === ids).map(shared).join('');
const holders = id => Object.entries(S).filter(([, X]) => Object.values(X.contract.slots).some(s => s.holds === id || (UNIONS[s.holds] || []).includes(id))).map(([k]) => k);
const link = id => `<a href="#${id}">${esc(OBJECTS[id].name.toLowerCase())}</a>`;
const list = xs => xs.length < 2 ? xs.join('') : xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1];
function intentsOf(id) {
  const rows = S[id].contract.intents.map(t => {
    if (t === 'action') return ['its own action', 'does whatever its config says'];
    if (t === 'openOverlay') return ['<code>openOverlay</code>', 'asks core to open a menu of its options'];
    if (t === 'editParam') return ['<code>editParam</code>', 'says that the text cursor came in or left: changes nothing itself, the page\'s reactions do'];
    const all = changesOf(t), mine = all.filter(f => own[id] && f.startsWith(own[id] + '.')), c = (mine.length ? mine : all).map(f => `<code>${f}</code>`);
    return [`<code>${t}</code>`, c.length ? 'asks core to change ' + (c.length > 1 ? c.slice(0, -1).join(', ') + ' or ' + c[c.length - 1] : c[0]) : 'changes no state: core asks the backend again'];
  });
  return rows.length ? `<h4>What it can ask for</h4><ul class="asks">${rows.map(([a, b]) => `<li>${a}<span>${b}</span></li>`).join('')}</ul>` : '';
}
const EX = EXAMPLES();
function object(id) {
  const O = OBJECTS[id], X = S[id], E = X.entity, h = holders(id);
  const types = [...new Set(['config', 'data', 'state', 'statePolicy'].filter(k => E[k]).flatMap(k => E[k].split('|').map(t => t.trim().replace(/\[\]$/, ''))))].map(typeCode).filter(Boolean);
  return `<article id="${id}"><div class="top"><div><h3>${esc(O.name)}</h3><p>${esc(O.what)}</p>
<p class="meta">${h.length ? 'Sits in ' + list(h.map(link)) + '.' : 'Core places it itself.'}</p>${X.extends ? `<p class="meta">${inherits(id)}</p>` : ''}</div>${phone(id)}</div>
<figure>${drawing(id)}</figure>
${intentsOf(id)}
<details${id === 'backLayer' ? ' open' : ''}><summary>The schema</summary>${code(schemaCode(id))}</details>
${types.length ? `<details><summary>The types in it</summary>${types.map(t => code(t)).join('')}</details>` : ''}
${EX[id] ? `<details><summary>${esc(EX[id][0])}</summary>${code(EX[id][1], 'js')}</details>` : ''}
</article>`;
}
function EXAMPLES() {
  const lib = app.decks.find(d => d.id.toLowerCase() === 'library') || app.decks[1], P = lib.page, items = P.front.header.items, sheet = app.layers.find(l => l.kind === 'sheet');
  const cfg = x => 'In app-config.json: ' + x, some = (l, k) => l.find(i => i.kind === k), J = v => json(v);
  const player = sheet.pages.set.find(p => p.sheet), all = []; JSON.stringify(app, (k, v) => { if (v && v.kind && v.name) all.push(v); return v; });
  const out = {
    backLayer: [cfg('Library\'s back layer, with its state policy'), `back: ${J(P.back)},\n\nstatePolicy: {\n  back: ${json(P.statePolicy.back, 1)}\n}`],
    frontHeader: [cfg('Library\'s front header'), J(P.front.header)],
    paramControl: [cfg('Library\'s params, which its controls point at'), J(P.params)],
    content: [cfg('what Library lists'), J(P.front.content)],
    button: [cfg('a button'), J(some(all, 'button'))], logo: [cfg('the logo'), J(some(all, 'logo'))], switch: [cfg('a switch'), J(some(all, 'switch'))],
    find: [cfg('a find'), J(some(all, 'find'))], detail: [cfg('a detail'), J(some(all, 'detail') || Object.values(app.pages).map(p => p.header && p.header.detail).find(Boolean))], seek: [cfg('the seek bar'), J(some(all, 'seek'))],
    pageSheet: player && [cfg('the sheet in Now playing'), J(player.sheet)], navigation: [cfg('the buttons beside the decks'), J(app.navigation)],
  };
  for (const k in out) if (!out[k] || out[k][1] === undefined) delete out[k];
  return out;
}

// ── the big drawings
const box = (x, y, w, h, t, sub, cls = '') => `<rect class="box ${cls}" x="${x}" y="${y}" width="${w}" height="${h}" rx="9"/><text class="bt" x="${x + w / 2}" y="${y + (sub ? h / 2 - 3 - (Array.isArray(sub) ? 8 : 0) : h / 2 + 5)}">${t}</text>${sub ? [].concat(sub).map((l, i) => `<text class="bs" x="${x + w / 2}" y="${y + h / 2 + 13 - (Array.isArray(sub) ? 8 : 0) + i * 15}">${l}</text>`).join('') : ''}`;
const arrow = (d, t, x, y, cls = '') => `<path class="ar ${cls}" d="${d}" marker-end="url(#ar)"/>${t ? `<text class="al ${cls}" x="${x}" y="${y}">${t}</text>` : ''}`;
const connect = `<svg class="big" viewBox="0 0 360 506" role="img" aria-label="The app-config and the backend feed core; core and a component meet at the contract; a component is its JSON and the code that draws it">
${box(10, 10, 150, 56, 'app-config', 'app/app-config.json')}${box(200, 10, 150, 56, 'the backend', 'songs, albums, options')}
${arrow('M85 66V136', 'pages, state policies', 93, 92)}${arrow('M275 66V136', 'a data handshake', 268, 108, 'e')}
${box(10, 140, 340, 62, 'core', 'keeps the state, decides what an intent does', 'dark')}
${arrow('M110 202V262', 'props and slots', 104, 236, 'e')}${arrow('M250 262V206', 'intents', 257, 236)}
${box(10, 266, 340, 50, 'the contract', 'the only thing that crosses', 'clay')}
${arrow('M50 316V392', '', 0, 0)}${arrow('M310 392V320', '', 0, 0)}
<text class="al c" x="180" y="346">a hire: which name is which</text><text class="al c" x="180" y="376">composition: which hire goes where</text>
<rect class="box" x="10" y="396" width="340" height="100" rx="9"/><text class="bt" x="180" y="417">a component</text>
${box(20, 428, 155, 58, 'its JSON', 'look and pieces', 'in')}${box(185, 428, 155, 58, 'its drawing code', ['arrangement,', 'own behaviour'], 'in')}</svg>`;
const shape = `<svg class="big" viewBox="0 0 360 386" role="img" aria-label="A schema holds needs, an entity and a contract">
<rect class="box" x="4" y="4" width="352" height="378" rx="12"/><text class="bt l" x="18" y="28">schema</text>
<rect class="box in" x="16" y="40" width="328" height="46" rx="8"/><text class="bt l" x="28" y="60">needs</text><text class="bs l" x="28" y="77">what whoever holds it must give it</text>
<rect class="box in" x="16" y="96" width="328" height="166" rx="8"/><text class="bt l" x="28" y="117">entity</text><text class="bs l" x="82" y="117">the thing itself</text>
${[['config', 'you write it, in the app-config'], ['data', 'it comes from the backend'], ['state', 'core keeps it while the app runs'], ['statePolicy', 'how the state behaves; yours too'], ['computed', 'core works it out']].map(([a, b], i) => `<text class="mono" x="28" y="${142 + i * 25}">${a}</text><text class="bs l" x="122" y="${142 + i * 25}">${b}</text>`).join('')}
<rect class="box clay" x="16" y="272" width="328" height="100" rx="8"/><text class="bt l" x="28" y="293">contract</text><text class="bs l" x="98" y="293">what crosses to the component</text>
${[['props', 'what it is given'], ['slots', 'holes other objects go in'], ['intents', 'what it may ask core for']].map(([a, b], i) => `<text class="mono" x="28" y="${316 + i * 22}">${a}</text><text class="bs l" x="122" y="${316 + i * 22}">${b}</text>`).join('')}</svg>`;
const loop = `<svg class="big" viewBox="0 0 360 400" role="img" aria-label="A tap becomes an intent, core changes the state, reactions follow, the change starts an animation and the component gets new props">
${box(70, 8, 220, 46, 'you tap the back layer', '')}
${arrow('M180 54V88', 'an intent', 188, 76)}
${box(70, 92, 220, 50, "{ type: 'toggleExpanded' }", 'sentBy: this back layer', 'code')}
${arrow('M180 142V176', 'core looks at the state policy', 188, 164)}
${box(70, 180, 220, 50, 'state.expanded', 'false → true', 'dark')}
${arrow('M120 230V276', '', 0, 0)}${arrow('M240 230V276', '', 0, 0)}
${box(10, 280, 165, 62, 'new props', ['the component is told', 'expanded: true'])}${box(185, 280, 165, 62, 'the animation', ['choreography\'s rule', 'for backLayer.expanded'])}
<text class="bs" x="180" y="368">The component never changes the state itself.</text><text class="bs" x="180" y="384">It asks, and is told what came of it.</text></svg>`;
const hand = `<svg class="big" viewBox="0 0 360 250" role="img" aria-label="The backend's own shape is turned into a data type by a handshake">
${box(10, 10, 340, 44, 'the backend', '')}
${arrow('M180 54V88', 'in its own words', 188, 76)}
${box(10, 92, 340, 56, 'data handshake', 'where it is, what it asks for, what it gives', 'clay')}
${arrow('M180 148V182', 'in ours', 188, 170)}
${box(10, 186, 340, 52, 'data type', 'song: title, image, …')}</svg>`;
// what a component's file holds: every field of ComponentDef, by what it is for
const COMPONENT_FIELDS = [
  ['it starts from', [['extends', 'another component, copied'], ['picks', 'settings of that one, fixed']]],
  ['it is given', [['props', 'values, and slots for other components']]],
  ['it looks like', [['visuals', 'sizes and colours, by state'], ['variants', 'its settings, such as size'], ['states', 'hover, pressed, selected, busy, …'], ['placeholder', 'its look while loading'], ['provides', 'colours for what lies on it']]],
  ['it is made of', [['parts', 'its pieces, and who draws each']]],
  ['it moves by', [['motion', 'its own small animations']]],
  ['it reports', [['events', 'a tap, a scroll, …']]],
];
const anatomy = (() => {
  const drawn = COMPONENT_FIELDS.flatMap(g => g[1].map(f => f[0])), real = members('ComponentDef').map(m => m.name);
  for (const f of new Set([...drawn, ...real])) if (!drawn.includes(f) || !real.includes(f)) throw new Error('COMPONENT_FIELDS and ComponentDef differ on ' + f);
  let y = 42; const out = [];
  for (const [title, fs] of COMPONENT_FIELDS) {
    const h = 30 + fs.length * 21, cls = /given|reports/.test(title) ? 'clay' : 'in';
    out.push(`<rect class="box ${cls}" x="16" y="${y}" width="328" height="${h}" rx="8"/><text class="bt l" x="28" y="${y + 19}">${title}</text>` + fs.map(([a, b], i) => `<text class="mono" x="28" y="${y + 40 + i * 21}">${a}</text><text class="bs l" x="122" y="${y + 40 + i * 21}">${b}</text>`).join(''));
    y += h + 10;
  }
  return `<svg class="big" viewBox="0 0 360 ${y + 8}" role="img" aria-label="What a component's file holds; what it is given and what it reports is where a hire connects it"><rect class="box" x="4" y="4" width="352" height="${y}" rx="12"/><text class="bt l" x="18" y="28">component</text>${out.join('')}</svg>`;
})();
// one hired component, drawn as the objects are: the contract on the left, the component on the right, a line for each thing the hire connects
function hired(hireName) {
  const hire = JSON.parse(read(`app/hires/${hireName}/${hireName}.json`)), D = specs.components[hire.hires], C = SCHEMAS[hire.contract].contract;
  if (hire.clauses.some(c => !c.event)) throw new Error('hired() draws only props of the same name and events: ' + hireName);
  const R = 19, GAP = 13, col = 226, L = [], G = [], lines = [], at = {};
  const isSlot = t => /^slot/.test(t), props = Object.keys(D.props).filter(k => !isSlot(D.props[k])), cp = Object.keys(C.props), cs = Object.keys(C.slots || {});
  const gets = props.filter(k => cp.includes(k)), sends = hire.clauses.map(c => [c.event, c.send]);
  let y = 8;
  const left = (h, note, rows) => { L.push(`<text class="h" x="4" y="${y + 11}">${h}</text><text class="m" x="${12 + h.length * 9.6}" y="${y + 11}">${note}</text>`); y += R; for (const [k, on] of rows) { at[h + '.' + k] = y + 9; L.push(`<text class="${on ? '' : 'm'}" x="12" y="${y + 13}">${esc(k === 'action' ? 'its own action' : k)}</text>`); y += R; } y += GAP; };
  left('props', 'of the item', [...gets, ...cp.filter(k => !gets.includes(k))].map(k => [k, gets.includes(k)]));
  left('slots', '', cs.map(k => [k, false]));
  left('intents', '', (C.intents || []).map(k => [k, sends.some(s => s[1] === k)]));
  const end = y; y = 8;
  const right = (h, rows, cls) => { if (!rows.length) return; G.push(`<text class="h" x="${col}" y="${y + 11}">${h}</text>`); y += R; for (const [k, sub] of rows) { at['>' + h + '.' + k] = y + 9; G.push((cls ? `<circle class="${cls}" cx="${col + 3}" cy="${y + 9}" r="3.2"/>` : '') + `<text x="${col + 12}" y="${y + 13}">${esc(k)}</text>` + (sub ? `<text class="m" x="${col + 12}" y="${y + 13 + 15}">${esc(sub)}</text>` : '')); y += R + (sub ? 15 : 0); } y += GAP; };
  right('props', gets.map(k => [k]), 'p');
  right('events', sends.map(s => [s[0]]), 'n');
  right('settings', Object.entries(D.variants || {}).map(([k, v]) => [k, v.options.join(' or ')]));
  right('parts', Object.keys(D.parts || {}).map(k => [k]));
  right('motion', Object.keys(D.motion || {}).map(k => [k]));
  const H = Math.max(end, y) - 4, x1 = col - 3, from = k => 18 + (k === 'action' ? 14 : k.length) * 7.2;
  gets.forEach(k => { const a = at['props.' + k], b = at['>props.' + k]; lines.push(`<path class="lp" d="M${from(k)} ${a} C150 ${a} ${x1 - 50} ${b} ${x1} ${b}"/>`); });
  sends.forEach(([e, s]) => { const a = at['intents.' + s], b = at['>events.' + e]; lines.push(`<path class="ln" d="M${x1} ${b} C${x1 - 50} ${b} 170 ${a} ${from(s) + 6} ${a}" marker-end="url(#ar)"/>`); });
  return `<svg class="flow" viewBox="0 0 360 ${H}" role="img" aria-label="${hire.hires}: which of the item's props it takes, and what its tap sends"><rect class="side" x="${col - 14}" y="0" width="${360 - col + 14}" height="${H}" rx="8"/>${lines.join('')}${L.join('')}<g class="out">${G.join('')}</g></svg>`;
}
// one choreography rule as a timeline: a row per piece named in `rows`, its times read from the rule
const specs = await loadDesign(async f => read('design/' + f));
const albumSteps = stepsFor({ changed: 'deck.stack', from: 1, to: 2, details: { page: 'backdrop' } }, specs, {});
const timeline = (() => {
  const pick = (block, piece) => { const s = albumSteps.find(x => x.do === block && [x.piece, ...(x.in || [])].includes(piece)); if (!s) throw new Error('no ' + block + ' of ' + piece + ' in the album rule'); return s; };
  const rows = [
    ['the page’s content', 'swap', pick('swap', 'frontLayer.content'), 'old fades out', 'new fades in'],
    ['the front layer', 'tween', pick('tween', 'frontLayer'), 'slides to its new height'],
    ['the cover', 'travel', pick('travel', 'source.image'), 'flies to its new place']];
  const time = s => s.do === 'swap' ? s.ms : s.clock.ms, end = Math.max(...rows.map(r => time(r[2]))), X = ms => Math.round(10 + 340 * ms / end);
  const bar = (a, b, y, t, cls) => `<rect class="box ${cls}" x="${X(a)}" y="${y}" width="${X(b) - X(a)}" height="30" rx="7"/><text class="bs in" x="${(X(a) + X(b)) / 2}" y="${y + 19}">${t}</text>`;
  const row = ([name, block, s, t, t2], i) => { const y = 14 + i * 66, ms = time(s), mid = s.do === 'swap' ? ms * s.split : ms;
    return `<text class="bt l" x="10" y="${y + 8}">${name}</text><text class="bs e" x="350" y="${y + 8}">${block}, ${ms} ms</text>` + (t2 ? bar(0, mid, y + 16, X(mid) - X(0) < 90 ? 'out' : t, 'in') + bar(mid, ms, y + 16, t2, 'clay') : bar(0, ms, y + 16, t, 'clay')); };
  return `<svg class="big" viewBox="0 0 360 214" role="img" aria-label="Opening an album: the content swaps, the front layer tweens and the cover travels, all starting together">${rows.map(row).join('')}<text class="bs l" x="10" y="208">the tap</text><text class="bs e" x="350" y="208">${end} ms later</text></svg>`;
})();
const frontStep = specs.choreography.sequences.frame.steps.find(x => x.piece === 'frontLayer');
// what a button can do, and what the player can be asked: names from the types, what they do from words.mjs
const playerIntents = (() => {
  const types = unionOf('PlayerIntent').filter(t => t !== 'Reported').flatMap(t => [...(members(t).find(m => m.name === 'type') || { type: '' }).type.matchAll(/'(\w+)'/g)].map(x => x[1]));
  const said = PLAYER_INTENTS.flatMap(x => x[0]);
  for (const t of types) if (!said.includes(t)) throw new Error('words.mjs has nothing on the player intent ' + t);
  for (const t of said) if (!types.includes(t)) throw new Error('words.mjs has a player intent that is gone: ' + t);
  return PLAYER_INTENTS;
})();
const tree = `<div class="tree">${FILES.map(([d, t, w, fs]) => `<section><h3><code>${d}/</code> ${esc(t)}</h3><p>${esc(w)}</p><ul>${fs.map(([f, n]) => `<li><code>${f}</code><span>${esc(n)}</span></li>`).join('')}</ul></section>`).join('')}</div>`;

// the components: their type, each field's note on a line of its own above it, and one of them whole
const notesAbove = name => `interface ${name} {\n${members(name).map(m => (m.note ? wrap(m.note).map(l => '  // ' + l + '\n').join('') : '') + `  ${m.name}${m.optional ? '?' : ''}: ${m.type}`).join('\n')}\n}`;
const wrap = t => t.split(' ').reduce((L, w) => { const last = L[L.length - 1]; if (last && (last + ' ' + w).length <= 68) L[L.length - 1] = last + ' ' + w; else L.push(w); return L; }, []);
const typeLine = name => { const m = new RegExp(`export (type ${name} = [^;]+);`).exec(dts); if (!m) throw new Error('no type ' + name); return m[1]; };
const EXAMPLE = 'gridCard';

// ── any type of api.d.ts by its name, written out, with its note above it
function declared(name) {
  const m = new RegExp(`^export (interface|type) ${name}\\b`, 'm').exec(dts); if (!m) throw new Error('no type ' + name);
  let i = m.index, depth = 0;
  for (; i < dts.length; i++) {
    const two = dts.slice(i, i + 2), ch = dts[i];
    if (two === '//') { i = dts.indexOf('\n', i); continue; }
    if (two === '=>') { i++; continue; }
    if (ch === "'") { i = dts.indexOf("'", i + 1); continue; }
    if ('{[(<'.includes(ch)) depth++;
    if ('}])>'.includes(ch) && !--depth && ch === '}' && m[1] === 'interface') { i++; break; }
    if (ch === ';' && !depth) break;
  }
  const after = /^;?[ \t]*\/\/([^\n]*)/.exec(dts.slice(i));
  return { interface: m[1] === 'interface', text: dts.slice(m.index + 7, i), note: after ? after[1].trim() : '' };
}
const plain = t => t.replace(/ ?\(§[^)]*\)/g, '').replace(/^OPEN: /, '');
function typeText(name) {
  const D = declared(name), above = (t, ind = '') => t ? wrap(plain(t)).map(l => ind + '// ' + l + '\n').join('') : '';
  if (D.text.includes('\n') && (!D.interface || /:\s*\n/.test(D.text))) return D.text + (D.note ? '   // ' + plain(D.note) : '');
  if (!D.interface) return above(D.note) + (D.text.length > 90 ? wrap(D.text).join('\n    ') : D.text);
  const ms = members(name, false), head = /^interface [^{]+/.exec(D.text)[0].replace(/ extends AsksToChange<[\s\S]*$/, '').trim();
  if (!ms.length) return above(D.note) + head + ' {}';
  const row = m => `${m.name}${m.optional ? '?' : ''}: ${m.type}`, short = ms.filter(m => m.note && plain(m.note).length <= 44), w = Math.min(30, Math.max(0, ...short.map(m => row(m).length)));
  return above(D.note) + `${head} {\n${ms.map(m => short.includes(m) ? '  ' + row(m).padEnd(w) + '  // ' + plain(m.note) : above(m.note, '  ') + '  ' + row(m)).join('\n')}\n}`;
}
const types = (title, names, open) => `<details${open ? ' open' : ''}><summary>${esc(title)}</summary>${code(names.map(typeText).join('\n\n'))}</details>`;
// the values of `type` in a union of messages, or in one interface; with asTypes, the union's interfaces instead
const namesOf = (name, asTypes) => { const text = declared(name).text, parts = declared(name).interface ? [name] : text.slice(text.indexOf('=') + 1).split('|').map(x => x.trim()).filter(Boolean); return asTypes ? parts : parts.flatMap(p => [...declared(p).text.replace(/\/\/[^\n]*/g, '').matchAll(/'(\w+)'/g)].map(x => x[1]).slice(0, declared(name).interface ? undefined : 0).concat(declared(name).interface ? [] : [...members(p, false).find(m => m.name === 'type').type.matchAll(/'(\w+)'/g)].map(x => x[1]))); };
const silent = (what, names) => names.length && console.log(`config-words.mjs says nothing on, in ${what}: ${names.join(', ')}`);
const HELP = { app, code, json, types, esc, link, members, namesOf, silent };
// every type the app-config can lead to that the page doesn't show, so that none is missing
function otherTypes(html) {
  const all = new Set([...dts.matchAll(/^export (?:interface|type) (\w+)/gm)].map(m => m[1])), found = [], next = ['AppConfig'];
  while (next.length) { const t = next.shift(); if (found.includes(t)) continue; found.push(t); const text = declared(t).text.replace(/\/\/[^\n]*/g, '').replace(/'[^'\n]*'/g, ''); for (const [w] of text.matchAll(/\b[A-Z]\w+/g)) if (all.has(w)) next.push(w); }
  const shown = html.replace(/<pre>/g, '\n').replace(/<[^>]+>/g, ''), left = found.filter(t => !new RegExp(`^(?:export )?(?:interface|type) ${t}\\b`, 'm').test(shown)).sort((a, b) => dts.search(new RegExp(`^export (?:interface|type) ${a}\\b`, 'm')) - dts.search(new RegExp(`^export (?:interface|type) ${b}\\b`, 'm')));
  const names = left.filter(t => /^type \w+ = string$/.test(declared(t).text)), rest = left.filter(t => !names.includes(t));
  console.log(found.length + ' types from the app-config, ' + left.length + ' of them under Other types');
  return `<section id="types"><h2>Other types</h2><p>The types above mention these too. Most are core\u2019s own: what it keeps while the app runs.</p>
<p>These are plain text, a name or an id: ${list(names.map(t => `<code>${t}</code>`))}.</p>
${types('The rest of them', rest)}</section>`;
}

const n = Object.keys(S).length;
const intentsAll = [...new Set(Object.values(SCHEMAS).flatMap(X => X.contract.intents || []))].filter(t => t !== 'action');
const fields = {}; intentsAll.forEach(t => changesOf(t).forEach(f => (fields[f] = fields[f] || []).push(t)));
const [hsName, hs] = Object.entries(app.dataHandshakes).find(([k]) => k === 'collection') || Object.entries(app.dataHandshakes)[0], dt = [].concat(hs.gives)[0];
for (const id of Object.keys(SCHEMAS)) if (SCHEMAS[id].base && !SHARED[id]) throw new Error('words.mjs has nothing on ' + id);
for (const id of Object.keys(S)) if (!OBJECTS[id] || !GROUPS.some(g => g[2].includes(id))) throw new Error('words.mjs has nothing on ' + id);

const nav = [['draft', 'Draft: a simpler shape'], ['files', 'The files'], ['connect', 'How they connect'], ['shape', 'The shape of a thing'], ['change', 'How something changes'], ['config', 'The app-config'], ['objects', 'The objects'], ['components', 'The components'], ['data', 'Data'], ['player', 'The player'], ['motion', 'Animations'], ['types', 'Other types'], ['judge', 'To judge']];
let page = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Backdrop Nav: the API</title>
<meta name="claude:search" content="A drawn guide to the Backdrop Nav API: what each folder does, how core, the app-config, design and the web connect, and every object's schema with a diagram of where its props and slots come from.">
<style>${style}</style></head><body>
<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs><marker id="ar" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L8 4L0 8z" fill="context-stroke"/></marker><clipPath id="ph"><rect width="90" height="160" rx="10"/></clipPath></defs></svg>
<div class="page"><header><h1>Backdrop Nav: the API</h1>
<p class="lead">This repo holds a music app, written down once and completely: what it has, how it behaves, how it looks and how it moves. Each has its own place, so one can change without touching the others.</p>
<p>The finished app is meant to run directly on these files. The app and its look both matter, though either could in principle be swapped. For another device, such as Android, almost the only new code is the code that draws. The rest is what only the device can do, such as making the sound.</p>
<p>The <code>.dc.html</code> files are sketches, to be replaced one day. Each is the half of a component that draws it on the web.</p>
<p>This page says how things should be. <code>docs/not-yet.md</code> lists where the repo isn't there yet.</p>
<p>Every thing on screen has a schema. It says what the thing is made of, and the one part of it that a component gets to see: its contract. Core fills the contracts, components draw them, and neither knows anything else about the other.</p></header>
<nav class="toc">${nav.map(([i, t]) => `<a href="#${i}">${t}</a>${i === 'objects' ? `<div>${GROUPS.map(g => g[2].map(id => `<a href="#${id}">${esc(OBJECTS[id].name)}</a>`).join('')).join('')}</div>` : i === 'config' ? `<div>${CONFIG_PARTS.map(([id, w]) => `<a href="#${id}">${esc(w)}</a>`).join('')}</div>` : ''}`).join('')}</nav>
<main>
${draftSection(code)}
<section id="files"><h2>The files</h2><p>Five folders, each with one job.</p>${tree}</section>
<section id="connect"><h2>How they connect</h2><p>Core sits in the middle. The app-config and the backend tell it what there is, and the contract is where it meets the components. So the app or the look can be swapped without the other noticing.</p><figure>${connect}</figure>
<p>A <b>hire</b> is the app's choice of component for a contract. It says which prop of the component takes which prop of the contract, where the names differ. That is how one contract, such as the button's, can be drawn as an icon in one place and a menu row in another. A hire has no look of its own: every size and colour is in the component.</p></section>
<section id="shape"><h2>The shape of a thing</h2><p>All ${n} objects have this shape. A thing only has the parts it uses. Things that share parts extend one schema: each then writes only what it adds or narrows.</p><figure>${shape}</figure>
<p>Every prop and slot in a contract says where it comes from, as a path into the same schema: <code>From&lt;'state.expanded'&gt;</code>. A path that doesn't exist is an error when the types are checked. So is a slot that forgets something its object needs.</p>
<p>A slot's button is a field of the same name in the config, such as <code>disclosure</code> or <code>retry</code>. One that is the same everywhere may be left out there: core then puts in app-config.json's one from <code>buttons</code> when it reads the config, so the slot always has its button. Anywhere else, <code>{ kind: 'shared', name: 'back' }</code> stands for the one of that name. Where a button is offered only sometimes, its slot says while what.</p>
<p>What a slot passes on may depend on what is in it. A path ending in <code>$bind</code> reads the entry that the held thing's own <code>bind</code> names: a control bound to <code>genre</code> is handed <code>needs.params.specs.genre</code>. Where a slot offers two such paths, the one whose key the held thing has is read.</p>
<p>A value in the app-config may be a rule, such as one label while playing and another while paused. A path to it, such as <code>From&lt;'config.label'&gt;</code> or <code>From&lt;'needs.param.label'&gt;</code>, hands the component the rule's answer. <b>computed</b> is only for what is written nowhere.</p></section>
<section id="change"><h2>How something changes</h2><p>A component can't change anything. It sends an <b>intent</b>, and core decides.</p><figure>${loop}</figure>
<p>What a state field does is written in its <b>state policy</b>, in the app-config: a default, and a list of <b>reactions</b>. Each one says <code>on</code> what, <code>set</code> to what.</p>
${code(`expanded: {
  default: false,
  reactions: [
    // an intent: you tapped it
    { on: { type: 'toggleExpanded' }, set: 'toggle' },
    // something happened: you picked another tab
    { on: { type: 'paramChange', name: 'tab' }, set: true },
    // something happened: you went to another deck
    { on: { type: 'deckSwitch' }, set: 'default' }
  ]
}`, 'js')}
<p>Most pages behave alike, so the policies they share stand once in the app-config, under <code>statePolicies</code>. A page writes only what is its own: Library says that pressing the open tab reveals its back layer, and leaves out the rest. Core puts the rest there when the app loads.</p>
<h3>Which intents change which state</h3><ul class="asks two">${Object.entries(fields).sort().map(([f, ts]) => `<li><code>${f}</code><span>${ts.map(t => `<code>${t}</code>`).join(', ')}</span></li>`).join('')}</ul>
<h3>What a button can do</h3><p>A button's <code>action</code> is one of these, or a list of them that runs in order. <code>Written</code> means that any value in the intent may be a bind, such as <code>{ bind: '$item.index' }</code>, which is read when the button is pressed.</p>
${code(ACTIONS.map(([t, w]) => '// ' + w + '\n' + typeCode(t)).join('\n\n'))}
${types('The types around them', ['Actions', 'Action', 'Written', 'WrittenFields', 'WrittenValue'])}
<p><code>DataAction</code> is how the app asks the backend for something. This is \u201cRemove\u201d on a failed request: it asks, and then shows a message with Undo.</p>
${code(`{
  data: 'removeRequest',
  params: { id: { bind: '$item.id' } },
  // "Request removed", with Undo
  done: { message: { text: 'menu.requestRemoved' }, button: { … } },
  // "That did not work"
  failed: { message: { text: 'common.actionFailed' } }
}`, 'js')}</section>
${configSection(HELP)}
<section id="objects"><h2>The objects</h2><p>In each drawing, what the thing is made of is on the left and its contract is on the right.</p>
<ul class="key"><li><svg viewBox="0 0 34 8"><path class="lp" d="M0 4H34"/></svg>becomes a prop</li><li><svg viewBox="0 0 34 8"><path class="lq" d="M0 4H34"/></svg>fills a slot</li><li><svg viewBox="0 0 34 8"><path class="lg" d="M0 4H34"/></svg>is passed on to what is in the slot</li><li><svg viewBox="0 0 34 8"><path class="ln" d="M0 4H34"/></svg>an intent asks to change it</li><li><span class="grey">grey</span>only core reads it</li></ul>
${GROUPS.map(([t, w, ids]) => `<div class="group"><h2>${esc(t)}</h2><p>${esc(w)}</p></div>${sharedIn(ids)}${ids.map(object).join('')}`).join('')}</section>
<section id="components"><h2>The components</h2><p>A contract says what a component is given and what it may ask for. The component itself has two halves. One is a JSON file in <code>design/components/</code>: what it looks like, what it is made of and how it moves. The other is the code that draws it. It knows no page, no song and no intent. A hire connects it to a contract.</p>
<p>There are ${Object.keys(specs.components).length} of them, named in <code>design/design.json</code>: one that isn't named there isn't loaded. This is all a component's JSON can hold, and each has only what it uses. The coloured boxes are where a hire connects it.</p><figure>${anatomy}</figure>
<p>One that <code>extends</code> another starts as a copy of it. What its own file says is added to the copy, or replaces what has the same name.</p>
<h3>One of them, connected</h3><p>The hire <code>${EXAMPLE}</code> connects the item's contract, on the left, to the component <code>${EXAMPLE}</code>, on the right. Names that match connect by themselves. What is grey, this card doesn't use.</p><figure>${hired(EXAMPLE)}</figure>
<details><summary>The type, <code>ComponentDef</code></summary>
${code(notesAbove('ComponentDef'))}
<p>A value of its look is a token, a plain number or word, or a choice between values: by a setting (<code>variant</code> and <code>cases</code>), by a condition (<code>if</code>), or by the surface it lies on (<code>role</code>).</p>
${code(['VisualValue', 'Visuals', 'BoxSides'].map(typeLine).join('\n') + '\n\n' + ['TokenRef', 'SurfaceRole', 'VariantCases', 'IfVisual', 'VariantAxis', 'PartMap', 'EventDef'].map(typeCode).join('\n\n'))}</details>
<h3>The code that draws it</h3><p>This half is the platform's own. On the web it is <code>GridCard.dc.html</code> for now. It takes every size and colour from the JSON, and holds two things itself:</p>
<ul class="asks two"><li><b>Arrangement</b><span>where the pieces go, such as a card's title under its image</span></li><li><b>Own behaviour</b><span>what it does without the app having to know, such as a menu that opens upwards when there is no room below</span></li></ul>
<p>Whatever changes something in the app is an intent, and <code>app/</code> says what sets it off.</p></section>
<section id="data"><h2>Data</h2><p>The API doesn't know what a song is. The app-config says so, and says how to get one.</p><figure>${hand}</figure>
${code(`dataTypes: {\n  ${dt}: ${json(app.dataTypes[dt], 1)}\n},\n\ndataHandshakes: {\n  ${/^\w+$/.test(hsName) ? hsName : `'${hsName}'`}: ${json(hs, 1)}\n}`, 'js')}
${dataFields(HELP)}
${types('What an item\u2019s own fields can hold', ['ItemText', 'ImageRef', 'ItemShape', 'ItemLayout', 'ItemBadge', 'BadgeTone'])}
<p>A list or a filter then names the handshake as its <code>dataSource</code>. There is no server yet: the mockup makes its data up. Browse’s has the shape of Auralis’s own API; the other pages’ still have to be matched to it.</p>
<p>Whatever stands behind the app, a server or made-up data, is one object with these methods:</p>
${code(`interface DataSource {${bodyOf('DataSource').body}}`)}</section>
<section id="player"><h2>The player</h2><p>Core decides what plays and keeps the queue. The platform makes the sound, and tells core how far it is. This is its state:</p>
${code(typeCode('PlayerState'))}
<p>It has its own intents. A button sends one through a <code>PlayerAction</code>.</p>
<ul class="asks two">${playerIntents.map(([ns, w]) => `<li><div>${ns.map(t => `<code>${t}</code>`).join('<br>')}</div><span>${esc(w)}</span></li>`).join('')}</ul>
${types('What each of them holds', ['PlayerIntent', ...namesOf('PlayerIntent', true), 'PlayerFact', 'PositionFact', 'ErrorFact', 'SimpleFact', 'Track', 'PlayerStatus', 'RepeatMode', 'SleepMode'])}</section>
<section id="motion"><h2>Animations</h2><p>Animations are in no contract. When the state changes, core says which field changed, from what to what, and which intent did it. <code>design/choreography.json</code> has a rule for the changes that move something.</p>
<ul class="blocks"><li><b>Tween</b>a value goes from one to another</li><li><b>Travel</b>a piece moves to another place</li><li><b>Swap</b>one thing goes, another comes</li><li><b>Reveal</b>a shape opens over something</li><li><b>Keep</b>a thing looks as it did until another step gets somewhere</li></ul>
<p>Every animation is made of these five. A rule is a list of them, called steps. These are the main steps of the rule for opening an album:</p><figure>${timeline}</figure>
<p>A step names a <b>piece</b>: a contract's slot, or a part that a component says it draws. This is the front layer's step in the drawing. <code>$ms</code> is filled in by the rule that uses it.</p>
${code(json(frontStep, 0), 'js')}
<p><code>top</code> is empty on purpose. With no start given, a piece moves from where it is on screen. With no end, it goes to where the change puts it. So one step works both ways, and a move that gets cut short carries on from there.</p>
<p>A component's own small animations, such as a button's ripple or the line under a tab, are steps too. They sit in the component's file in <code>design/components/</code>.</p>
<p>The web has one player for all of this, <code>platforms/web/steps.js</code>. Another platform needs its own player, and can use the same rules.</p></section>
OTHER_TYPES
<section id="judge"><h2>To judge</h2><p>Places where the shape works but could be wrong.</p><ul class="judge">
<li><b>Needs get passed on.</b> A header hands its items the page's params even when none of them uses any. It is honest about where things come from, but it adds lines.</li>
<li><b>Two ways to change a list.</b> Tapping the back layer goes through a reaction you can read in the app-config. Opening a More doesn't: core adds it to <code>openMore</code> itself.</li></ul></section>
</main></div></body></html>`;
page = page.replace('OTHER_TYPES', () => otherTypes(page));
writeFileSync(process.argv[2], page);
writeFileSync(at('docs/api-page/api.md'), markdown(page));   // the same page as Markdown, for a Claude's context
console.log(process.argv[2], Math.round(page.length / 1024) + ' KB', n + ' objects');
