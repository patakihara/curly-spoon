// Builds the readable page of the API: one self-contained index.html made from api/api.d.ts (every type, field and comment,
// in the file's order) and the rule names of api/invariants.js. Nothing about a type is written here, only the look and one
// plain sentence per section.
//
//   TYPESCRIPT=<path to a typescript package> node api/gen-page.mjs <source folder> <output folder>
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';

const [srcArg, outArg] = process.argv.slice(2);
if (!srcArg || !outArg) throw new Error('usage: node api/gen-page.mjs <source folder> <output folder>');
const SRC = path.resolve(srcArg), OUT = path.resolve(outArg);
const ts = createRequire(import.meta.url)(path.resolve(process.env.TYPESCRIPT || 'typescript'));
const text = fs.readFileSync(path.join(SRC, 'api/api.d.ts'), 'utf8');
const { INVARIANTS } = await import(pathToFileURL(path.join(SRC, 'api/invariants.js')));

const PLAIN = {
  A: 'The names and small shapes everything else is written with.',
  B: 'How config points at something that changes: a value read from state, a condition, a translated text.',
  C: 'The settings a page keeps for its controls: tabs, filters, sort order, search text.',
  D: 'Small self-contained topics: preferences, sign-in, restarting, the player, overlays, items.',
  E: 'Everything that can be asked of the app. Nothing changes state any other way.',
  F: 'What a page is made of, as plain data. It never says what draws it or how it looks.',
  G: 'The three places a page can live, and what each remembers or forgets.',
  H: 'The whole app in one object.',
  I: 'What the running app remembers.',
  J: 'What the app announces after something changed, so motion and data can react.',
  K: 'What comes back from a server, and what a list shows while it waits, fails or is offline.',
  L: 'Answers worked out from state when asked. None of them is stored.',
  M: 'Where things sit and how far along they are, before anything is drawn.',
  M2: 'What each drawn thing gives the component that draws it: its config, its current values, what it may ask for.',
  N: 'How things look and move, and what each platform says it can draw.',
  O: 'Pressing, hovering, focusing, and what screen readers are told.',
  P: 'The running engine: what you call from outside.',
  Q: 'Which component draws which thing, and what it is fed.'
};

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const file = ts.createSourceFile('api.d.ts', text, ts.ScriptTarget.Latest, true);
const nameOf = s => s.name ? s.name.text : s.declarationList ? s.declarationList.declarations[0].name.text : null;
const names = new Set(file.statements.map(nameOf).filter(Boolean));

// a type name → a link to where it is defined
const link = n => { if (!names.has(n)) throw new Error('no such type: ' + n); return `<a href="#${n}">${n}</a>`; };
// code → html: comments, strings and type names marked, type names linked
const code = s => {
  let out = '', at = 0;
  for (const m of s.matchAll(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|'(?:[^'\\\n]|\\.)*'|[A-Za-z_]\w*/g)) {
    out += esc(s.slice(at, m.index)); at = m.index + m[0].length;
    const t = m[0];
    out += /^\/[/*]/.test(t) ? `<i>${esc(t)}</i>` : t[0] === "'" ? `<q>${esc(t)}</q>` : names.has(t) ? link(t) : esc(t);
  }
  return out + esc(s.slice(at));
};
// a comment's words → html, type names linked, 'quoted' and $path words as code
const words = s => esc(s).replace(/&#39;/g, "'").replace(/'[^'\s][^']{0,60}'|\$[\w.<>&;]+|\b[A-Z]\w*\b/g, t => names.has(t) ? link(t) : t[0] === "'" || t[0] === '$' ? `<code>${t}</code>` : t);
const strip = l => l.replace(/^\s*\/\/ ?/, '');

// ── the file → sections of blocks (a declaration, a sub-heading or a note), in its own order
const sections = [];
let at = 0, header = '', pendingRule = false;
const cur = () => sections[sections.length - 1];
function gap(raw) {   // the comment lines between two declarations
  let note = [];
  const flush = () => { const n = note.filter(Boolean); if (n.length && cur()) cur().blocks.push({ note: n }); note = []; };
  for (const line of raw.split('\n')) {
    if (!/^\s*\/\//.test(line)) { flush(); continue; }
    const l = strip(line);
    if (/^[═]{5,}/.test(l)) { flush(); pendingRule = !pendingRule; if (!pendingRule) cur().start = cur().start ?? null; continue; }
    if (pendingRule) {
      const m = l.match(/^([A-Z]\d?)\. (.*)$/);
      if (m) { const [, full, rest] = m[2].match(/^((?:[^(—]|\([^)]*\))*?)(?: — (.*))?$/), asides = [...full.matchAll(/\(([^)]*)\)/g)].map(a => a[1]);   // a heading's (asides) read better under it
        sections.push({ id: m[1], title: full.replace(/ ?\([^)]*\)/g, '').trim(), about: [[...asides, rest].filter(Boolean).join(' · ')].filter(Boolean), blocks: [] }); }
      else cur().about.push(l.trim());
      continue;
    }
    const h = l.match(/^── (.*)$/);
    if (h) { flush(); const m = h[1].match(/^([^.:—(]+)(.*)$/); cur().blocks.push({ head: m[1].replace(/^D\d$/, '').trim() || h[1], full: h[1] }); continue; }
    if (/^recursive: /.test(l) || /^<\/?contracts:generated>/.test(l)) continue;
    note.push(l);
  }
  flush();
}
file.statements.forEach((s, i) => {
  const start = s.getStart(file), raw = text.slice(at, start), nl = raw.indexOf('\n');
  if (i === 0) { header = raw.match(/\/\*\*[\s\S]*?\*\//)?.[0] || ''; gap(raw.replace(header, '')); }
  else { const tail = raw.slice(0, nl < 0 ? 0 : nl).match(/\/\/ ?(.*)$/); if (tail) last.note = tail[1]; gap(nl < 0 ? '' : raw.slice(nl)); }
  const doc = raw.match(/\/\*\*([^*][\s\S]*?)\*\/\s*$/);
  var b = { name: nameOf(s), node: s, src: s.getText(file), doc: i && doc ? doc[1].trim() : '' };
  last = b; cur().blocks.push(b); at = s.end;
});
var last;
{ const tail = text.slice(at).split('\n')[0].match(/\/\/ ?(.*)$/); if (tail) last.note = tail[1]; gap(text.slice(at).split('\n').slice(1).join('\n')); }

// who mentions a type
const usedBy = {};
for (const s of file.statements) for (const n of new Set(s.getText(file).replace(/\/\/[^\n]*/g, '').match(/[A-Za-z_]\w*/g))) if (names.has(n) && n !== nameOf(s)) (usedBy[n] ||= new Set()).add(nameOf(s));

// ── one declaration → html
const after = (end, stop) => { const m = text.slice(end, stop).split('\n')[0].match(/^[;,\s|]*\/\/ ?(.*)$/); return m ? m[1] : ''; };
function rows(members, stop) {
  return members.map((m, i) => {
    const nm = m.name ? m.name.getText(file) : '[' + m.parameters.map(p => p.getText(file)).join(', ') + ']';
    const next = i + 1 < members.length ? members[i + 1].getStart(file) : stop;
    let extra = after(m.end, next);
    const own = text.slice(m.getFullStart(), m.getStart(file)).split('\n').slice(1).filter(l => /^\s*\/\//.test(l)).map(strip).join(' ');
    const type = m.parameters && m.name ? '(' + m.parameters.map(p => p.getText(file)).join(', ') + ') → ' + (m.type ? m.type.getText(file) : 'void') : m.type ? m.type.getText(file) : '';
    return `<div class="f"><dt>${esc(nm)}${m.questionToken ? '<small>optional</small>' : ''}</dt><dd><span class="t">${code(type.replace(/\s+/g, ' '))}</span>${own || extra ? `<p>${words([own, extra].filter(Boolean).join(' '))}</p>` : ''}</dd></div>`;
  }).join('');
}
function body(b) {
  const s = b.node;
  if (ts.isInterfaceDeclaration(s)) {
    const open = s.members.length ? text.slice(s.name.end, s.members[0].getStart(file)).split('\n')[0].match(/\{\s*\/\/ ?(.*)$/) : null;   // a comment on the opening line
    return s.members.length ? `${open ? `<p>${words(open[1])}</p>` : ''}<dl>${rows([...s.members], s.end)}</dl>` : '';
  }
  if (ts.isTypeAliasDeclaration(s)) {
    if (ts.isUnionTypeNode(s.type)) {
      const parts = [...s.type.types], notes = parts.map((t, i) => after(t.end, i + 1 < parts.length ? parts[i + 1].getStart(file) : s.end + 200));
      if (notes.slice(0, -1).some(Boolean)) { b.note = ''; return `<dl>${parts.map((t, i) => `<div class="f"><dt class="t">${code(t.getText(file))}</dt><dd><p>${words(notes[i])}</p></dd></div>`).join('')}</dl>`; }
      return `<ul class="u">${parts.map(t => `<li>${code(t.getText(file))}</li>`).join('')}</ul>`;
    }
    return `<p class="t is">${code(s.type.getText(file).replace(/\s+/g, ' '))}</p>`;
  }
  return `<p class="t is">${code(s.declarationList ? s.declarationList.declarations[0].type.getText(file) : b.src)}</p>`;
}
const kindOf = s => ts.isInterfaceDeclaration(s) ? 'has' : ts.isTypeAliasDeclaration(s) ? (ts.isUnionTypeNode(s.type) ? 'is one of' : 'is') : 'fixed';
const seen = new Set();
function decl(b) {
  const s = b.node, inner = body(b), again = seen.has(b.name); seen.add(b.name);
  const params = s.typeParameters ? '&lt;' + s.typeParameters.map(t => esc(t.getText(file))).join(', ') + '&gt;' : '';
  const ext = s.heritageClauses ? ` <span class="x">adds to ${s.heritageClauses.flatMap(h => [...h.types]).map(t => code(t.getText(file))).join(', ')}</span>` : '';
  const users = [...(usedBy[b.name] || [])];
  return `<article${again ? '' : ` id="${b.name}"`} data-n="${esc((b.name + ' ' + b.src).toLowerCase())}">
<h4>${b.name}${params} <span class="k">${kindOf(s)}</span>${ext}</h4>
<div class="r">${b.doc ? `<p>${words(b.doc)}</p>` : ''}${b.note ? `<p>${words(b.note)}</p>` : ''}${inner}${users.length ? `<p class="by">Used by ${users.slice(0, 6).map(link).join(', ')}${users.length > 6 ? ` <details><summary>and ${users.length - 6} more</summary>${users.slice(6).map(link).join(', ')}</details>` : ''}</p>` : ''}</div>
<pre class="c">${code(b.src)}${b.note || after(s.end, s.end + 400) ? ' <i>// ' + esc(after(s.end, s.end + 400)) + '</i>' : ''}</pre>
</article>`;
}
const sentence = t => { const s = t.toLowerCase(); return s[0].toUpperCase() + s.slice(1); };
const block = b => b.name ? decl(b) : b.head ? `<h3>${words(b.full.replace(/^D\d\. /, '').replace(/^(.)/, c => c.toUpperCase()))}</h3>` : `<div class="n">${b.note.map(l => /^\s{2,}/.test(l) ? `<br>${words(l.trim())}` : ' ' + words(l)).join('').replace(/^(\s|<br>)+/, '')}</div>`;
const types = sections.flatMap(s => s.blocks).filter(b => b.name).length;
const main = sections.map(s => `<section id="part-${s.id.toLowerCase()}"><h2>${esc(sentence(s.title))}</h2><p class="lead">${esc(PLAIN[s.id] ?? '')}</p>${s.about.length ? `<p class="n">${words(s.about.join(' '))}</p>` : ''}
${s.blocks.map(block).join('\n')}</section>`).join('\n');
const missing = sections.filter(s => !PLAIN[s.id]).map(s => s.id); if (missing.length) throw new Error('no plain sentence for section ' + missing);
const rules = INVARIANTS.map(([n]) => `<li data-n="${esc(n.toLowerCase())}">${words(n)}</li>`).join('');
const version = text.match(/CONTRACT_VERSION: '([^']+)'/)[1];

const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Backdrop Nav API</title>
<meta name="claude:search" content="The Backdrop Nav API as a readable reference: every type and field with its explanation, linked to each other, plus the list of rules. A person searches it, follows links between types, and can switch to the exact source code. Dark header with a labelled phone, white sheet below. Also: API docs, contract, api.d.ts.">
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
:root{color-scheme:light dark;--back:#3a3a3a;--on:#fff;--dim:#c9c9c6;--bg:light-dark(#fafaf8,#1b1b1a);--ink:light-dark(#161616,#efeeea);--mute:light-dark(#5e5d58,#a9a7a0);--line:light-dark(#dddcd6,#3a3936);--link:light-dark(#00695c,#6fd3c3);--str:light-dark(#9a3d00,#f0a875);--soft:light-dark(#efeee9,#282725)}
:root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}
*{box-sizing:border-box;min-width:0}
html{scroll-padding-top:84px;background:var(--bg)}
body{margin:0;background:var(--back);color:var(--ink);font:16px/1.55 system-ui,-apple-system,Roboto,"Segoe UI",sans-serif;overflow-x:clip}
a{color:var(--link);text-decoration:none}a:hover{text-decoration:underline}
:focus-visible{outline:3px solid #2bb5a0;outline-offset:2px}
header{color:var(--on);padding:clamp(24px,4vw,48px) max(5vw,16px);display:grid;grid-template-columns:minmax(0,1.2fr) minmax(0,1fr);gap:32px;max-width:1240px;margin:auto;align-items:center}
h1{font-size:clamp(32px,5vw,48px);line-height:1.05;margin:0 0 12px;font-weight:500}
header p{color:var(--dim);max-width:56ch;margin:0 0 16px}header a{color:#8fe3d5}
ol{margin:0;padding-inline-start:1.3em;color:var(--dim);max-width:56ch}ol li{margin-block:6px}ol b{color:#fff;font-weight:600}
.phone{justify-self:center;width:min(100%,300px);background:#232323;border-radius:28px;overflow:hidden;font-size:14px;line-height:1.3;box-shadow:0 18px 0 -6px #2b2b2b}
.phone a{display:block;padding:11px 16px;min-height:44px}.phone small{display:block;color:var(--dim);font-size:13px}
.phone .sheet{background:#fafaf8;border-radius:16px 16px 0 0;margin-top:6px}.phone .sheet a{color:#00594e;border-bottom:1px solid #dddcd6}.phone .sheet small{color:#5e5d58}
.phone .peek{background:#fff;border-radius:12px 12px 0 0;box-shadow:0 -2px 8px #0002}.phone .nav{background:#3a3a3a}
.front{background:var(--bg);border-radius:20px 20px 0 0;padding:0 max(5vw,16px) 64px}
.in{max-width:1000px;margin:auto}
.bar{position:sticky;top:0;z-index:2;background:var(--bg);display:flex;gap:10px;padding:14px 0 10px;border-bottom:1px solid var(--line);border-radius:20px 20px 0 0}
input,button{font:inherit;color:inherit;background:var(--soft);border:1px solid var(--line);border-radius:22px;height:44px;padding:0 16px}
input{flex:1;font-size:16px}button{cursor:pointer;flex:none}
.parts{display:flex;gap:8px;overflow-x:auto;padding:14px 0 4px}.parts a{flex:none;border:1px solid var(--line);border-radius:18px;padding:6px 14px;color:var(--ink);font-size:14px}
h2{font-size:clamp(26px,4vw,34px);line-height:1.1;font-weight:500;margin:52px 0 6px}
.lead{font-size:18px;margin:0 0 8px;max-width:62ch}
h2,h3{overflow-wrap:anywhere}h3{font-size:18px;line-height:1.35;margin:34px 0 0;max-width:62ch}
.n{color:var(--mute);font-size:15px;max-width:72ch;margin:8px 0;overflow-wrap:anywhere}
article{padding:18px 0 14px;border-bottom:1px solid var(--line)}
h4,.t,dt,pre,code,.u{font-family:ui-monospace,"Roboto Mono",Menlo,Consolas,monospace}
h4{font-size:17px;margin:0 0 4px;overflow-wrap:anywhere}article:target h4{background:light-dark(#c9f2ea,#0d5a4e);border-radius:4px}
.k,.x{font:14px system-ui,sans-serif;color:var(--mute)}
.r>p{margin:4px 0;max-width:72ch;overflow-wrap:anywhere}
dl{margin:6px 0}.f{display:grid;grid-template-columns:minmax(0,210px) minmax(0,1fr);gap:2px 18px;padding:7px 0;border-top:1px dotted var(--line)}
dt{font-size:14.5px;font-weight:600;overflow-wrap:anywhere}dt small{font:13px system-ui,sans-serif;color:var(--mute);margin-inline-start:8px}
dd{margin:0;overflow-wrap:anywhere}dd p{margin:2px 0 0;font-size:15px;color:var(--mute)}
.t{font-size:14px}.is{overflow-wrap:anywhere}
.u{list-style:none;display:flex;flex-wrap:wrap;gap:6px;padding:0;margin:8px 0;font-size:14px}.u li{background:var(--soft);border-radius:6px;padding:3px 9px;overflow-wrap:anywhere}
q{quotes:none;color:var(--str)}q::before,q::after{content:none}
code{font-size:.92em;background:var(--soft);border-radius:4px;padding:0 4px}
.by{font-size:14px;color:var(--mute)}details{display:inline}summary{display:inline;cursor:pointer;text-decoration:underline}
pre{display:none;overflow-x:auto;font-size:13.5px;line-height:1.55;background:var(--soft);border-radius:8px;padding:12px;margin:8px 0}pre i{color:var(--mute)}
.code .c{display:block}.code .r{display:none}
.rules{padding-inline-start:1.4em}.rules li{margin-block:8px;max-width:76ch;overflow-wrap:anywhere}
.none{padding:32px 0}[hidden]{display:none!important}
@media(max-width:720px){header{grid-template-columns:minmax(0,1fr)}.f{grid-template-columns:minmax(0,1fr)}}
</style></head><body>
<header><div><h1>Backdrop Nav API</h1>
<p>Version ${version}, not yet released. ${types} types and ${INVARIANTS.length} rules, taken straight from the code. Tap any type name to jump to it.</p>
<ol><li><b>Config</b> says what exists: ${link('AppConfig')}</li>
<li><b>Intents</b> ask for a change: ${link('Intent')}</li>
<li><b>State</b> is what the app remembers: ${link('AppState')}</li>
<li><b>Contracts</b> hand each thing's current values to whatever draws it: ${link('Contract')}</li>
<li><b>Composition</b> picks the component that draws it: ${link('Composition')}</li></ol></div>
<nav class="phone" aria-label="The app's parts and their types">
<a href="#BackLayerConfig">BackLayerConfig<small>the dark back layer</small></a>
<a href="#HeaderConfig">HeaderConfig<small>menu, logo, title, account</small></a>
<a href="#ParamControlConfig">ParamControlConfig<small>tabs, chips, dropdowns</small></a>
<div class="sheet"><a href="#FrontHeaderConfig">FrontHeaderConfig<small>the front layer's title row</small></a>
<a href="#ContentConfig">ContentConfig<small>the list or grid</small></a>
<a href="#ItemData">ItemData<small>one album, book or show</small></a></div>
<div class="sheet peek"><a href="#PeekConfig">PeekConfig<small>the mini player</small></a></div>
<a class="nav" href="#DeckConfig">DeckConfig<small>Browse, Library, Search</small></a></nav></header>
<div class="front"><div class="in">
<div class="bar"><input id="find" type="search" placeholder="Find a type or field" aria-label="Find a type or field"><button id="view" type="button" aria-pressed="false">Show code</button></div>
<nav class="parts" aria-label="Sections">${sections.map(s => `<a href="#part-${s.id.toLowerCase()}">${esc(sentence(s.title))}</a>`).join('')}<a href="#part-rules">Rules</a></nav>
<p class="none" id="none" hidden>Nothing matches.</p>
<main id="all">${main}
<section id="part-rules"><h2>Rules</h2><p class="lead">What must always be true. The rules page in the mockup runs these.</p><ul class="rules">${rules}</ul></section></main>
</div></div>
<script>{
const $ = i => document.getElementById(i), all = [...document.querySelectorAll('[data-n]')], secs = [...document.querySelectorAll('main section')];
const filter = () => { const q = $('find').value.trim().toLowerCase(); let any = false;
  for (const e of all) { e.hidden = !!q && !e.dataset.n.includes(q); any ||= !e.hidden; }
  for (const e of document.querySelectorAll('main h3,main .n,main .lead')) e.hidden = !!q;
  for (const s of secs) s.hidden = !!q && !s.querySelector('[data-n]:not([hidden])');
  $('none').hidden = any; };
$('find').addEventListener('input', filter);
document.addEventListener('click', e => { const a = e.target.closest('a[href^="#"]'); if (a && $('find').value) { $('find').value = ''; filter(); } });
const view = on => { document.body.classList.toggle('code', on); $('view').textContent = on ? 'Show readable' : 'Show code'; $('view').setAttribute('aria-pressed', on); };
$('view').addEventListener('click', () => { const at = all.find(e => e.getBoundingClientRect().bottom > 90), y = at && at.getBoundingClientRect().top; view(!document.body.classList.contains('code')); if (at) scrollBy(0, at.getBoundingClientRect().top - y); });
}</script></body></html>
`;
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'index.html'), html);
console.log(`${path.join(OUT, 'index.html')}: ${Math.round(html.length / 1024)} KB, ${sections.length} sections, ${types} types (${file.statements.length} statements), ${INVARIANTS.length} rules`);
