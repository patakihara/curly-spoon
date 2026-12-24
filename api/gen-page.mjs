// Builds the readable page of the API: one self-contained index.html. It holds one real album followed through every file
// (computed by running the app's own code), what each file is for, where to change what, every type, field and comment of
// api/api.d.ts in the file's order, and the rule names of api/invariants.js.
// Written by hand here: the plain sentences (PLAIN, FILES, CHANGE, the steps). A file FILES doesn't explain, or one it
// explains that is gone, stops the build, so the page can't fall behind the folders.
//
// It takes the look of Sofia's html-doc skill: base.css for the shape, page-tokens.css for the colours, light and dark.
//
//   TYPESCRIPT=<a typescript package> HTML_DOC=<the html-doc skill's folder> node api/gen-page.mjs <source folder> <output folder>
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';

const [srcArg, outArg] = process.argv.slice(2);
if (!srcArg || !outArg) throw new Error('usage: node api/gen-page.mjs <source folder> <output folder>');
const SRC = path.resolve(srcArg), OUT = path.resolve(outArg);
const ts = createRequire(import.meta.url)(path.resolve(process.env.TYPESCRIPT || 'typescript'));
if (!process.env.HTML_DOC) throw new Error('set HTML_DOC to the folder of the html-doc skill');
const sheet = f => fs.readFileSync(path.join(process.env.HTML_DOC, f), 'utf8').trimEnd();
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

// what each file is for, by layer · a name ending in / is a folder of many, matched by its pattern
const FILES = [
  ['The agreement', 'The words every other file uses. It holds no logic.', [
    ['api/api.d.ts', 'Every type: what config, state, requests and events look like. All of them are listed further down.'],
    ['api/contracts.js', 'For each thing on screen: which values its component gets, what it may ask for, what sits inside it.'],
    ['api/invariants.js', 'The rules that must always hold, as checks that run against the real code.'],
    ['api/composition-rules.js', 'Checks that every thing on screen has a component, and that the component gets all it needs.'],
    ['api/gen-contracts.js', 'Tool: writes the types for contracts.js into api.d.ts.'],
    ['api/gen-page.mjs', 'Tool: builds this page.']]],
  ['The app', 'What this one app contains. Another app would swap these files and keep the rest.', [
    ['app/app.json', 'Pages, tabs, filters, buttons and what they do. It never says how anything looks.'],
    ['app/composition.json', 'Picks who draws what: this kind of thing, in this place, gets that hire.'],
    ['app/hires/', 'One hire per folder: a component plus how it is wired here, meaning what fills it and what a tap sends.', /^app\/hires\/(\w+)\/\1\.json$/],
    ['app/texts/', 'The words on screen, one file per language.', /^app\/texts\/\w+\.json$/],
    ['app/fake-backend.js', 'Made-up albums, books and podcasts, standing in for a real server.'],
    ['app/load-app.js', 'Reads the files above and joins them into one config.']]],
  ['The engine', 'All the thinking. It never draws and knows no sizes or colours.', [
    ['core/navigation.js', 'Takes a request, works out the new state, and answers questions about it. The heart of it all.'],
    ['core/contracts.js', 'Turns the current state into a tree of things to draw, each with its component and values.'],
    ['core/compose.js', 'Finds the hire for a given thing in a given place.'],
    ['core/layout.js', 'Works out where the layers sit and which motion a change gets.'],
    ['core/interaction.js', 'Works out whether something is enabled, selected or pressed, and what a screen reader says.'],
    ['core/player.js', 'The play queue: what plays now and next. Making sound is the platform\'s job.']]],
  ['The design', 'How everything looks and moves. It never says what the app contains.', [
    ['design/tokens.json', 'Named colours, sizes, fonts and timings.'],
    ['design/components/', 'One component per folder: the values it takes and its look in each state.', /^design\/components\/(\w+)\/\1\.json$/],
    ['design/choreography.json', 'Which motion plays when something changes.'],
    ['design/motions/', 'The kinds of motion the choreography can name.', /^design\/motions\/\w+\.json$/],
    ['design/texts/', 'Words that belong to components, such as "Retry", one file per language.', /^design\/texts\/\w+\.json$/],
    ['design/assets/', 'The icon font and the logo.', /^design\/assets\//],
    ['design/design.json', 'The list of all components and motions.'],
    ['design/load.js', 'Reads the design files and lets a component build on another.'],
    ['design/overrides.js', 'Applies the changes made in the Specs editor on top.'],
    ['design/checks.js', 'Checks the design files on their own.'],
    ['design/build.js', 'Turns tokens into code for each platform.'],
    ['design/write-generated.mjs', 'Tool: runs build.js and writes its files.'],
    ['generated/', 'What that tool wrote, for web and Android. Never edited by hand.', /^generated\//]]],
  ['The web version', 'Puts it on screen. An Android version would replace only this layer.', [
    ['platforms/web.json', 'Which components the web version can draw.'],
    ['platforms/web/draw.js', 'Hands each thing in the tree to the file that draws it.'],
    ['*.dc.html', 'One file per component: the actual markup. A few are whole pages, such as Tokens and Components.', /^[^/]+\.dc\.html$/, /^Backdrop Nav Skeleton/],
    ['Backdrop Nav Skeleton.dc.html', 'The shell: starts the engine and passes taps to it. It should draw nothing itself, but still does in places; moving that out is the work going on now.'],
    ['platforms/web/motions.js', 'Plays the motions.'],
    ['platforms/web/scroll.js', 'Makes scrolling collapse the header first.'],
    ['interactive.js', 'Hover, press, focus and ripples, shared by every component you can tap.'],
    ['support.js', 'Runs the .dc.html files.'],
    ['platforms/lint-web.js', 'Flags look values written into the shell.'],
    ['platforms/web/build-artifact.mjs', 'Tool: packs the mockup into one file.'],
    ['Backdrop Nav.html', 'The front page that lists the mockup\'s pages.']]],
  ['Notes', 'For people and for Claude. The app never reads them.', [
    ['CLAUDE.md', 'The working rules for this project.'],
    ['docs/', 'The API explained, every change, every decision and why, and the plan for a Rust engine.', /^docs\//]]]
];
const UNLISTED = /^(uploads|screenshots|\.)|\/\.|Skeleton v1|^(app\/hires|design\/components)\/\w+\/\w+\.(md|d\.ts)$|^design\/motions\/\w+\.md$/;   // pictures, tool folders, the old mockup, generated types, each file's short notes
const CHANGE = [
  ['Add a filter to Library', 'app/app.json'],
  ['Reword a button', 'app/texts/'],
  ['Draw albums with a different component', 'app/composition.json'],
  ['Change what a tap on a row does', 'app/hires/'],
  ['Make album corners rounder', 'design/components/'],
  ['Change the dark grey', 'design/tokens.json'],
  ['Slow down the opening motion', 'design/choreography.json'],
  ['Change what Back does', 'core/navigation.js'],
  ['Let a page hold something new', 'api/api.d.ts']
];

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
    out += /^\/[/*]/.test(t) ? `<span class="cm">${esc(t)}</span>` : t[0] === "'" ? `<span class="str">${esc(t)}</span>` : names.has(t) ? link(t) : esc(t);
  }
  return out + esc(s.slice(at));
};
// a comment's words → html, type names linked, 'quoted' and $path words as code
const words = s => esc(s).replace(/&#39;/g, "'").replace(/(?<!\w)'[^'\s][^']{0,60}'(?!\w)|\$[\w.<>&;]+|\b[A-Z]\w*\b/g, t => names.has(t) ? link(t) : t[0] === "'" || t[0] === '$' ? `<code>${t}</code>` : t);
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
<h4>${b.name}${params} <span class="kind">${kindOf(s)}</span>${ext}</h4><button class="flip" type="button" aria-label="${b.name}: switch between code and explanation">Code</button>
<div class="r">${b.doc ? `<p>${words(b.doc)}</p>` : ''}${b.note ? `<p>${words(b.note)}</p>` : ''}${inner}${users.length ? `<p class="by">Used by ${users.slice(0, 6).map(link).join(', ')}${users.length > 6 ? ` <details class="more"><summary>and ${users.length - 6} more</summary>${users.slice(6).map(link).join(', ')}</details>` : ''}</p>` : ''}</div>
<div class="code c"><pre>${code(b.src)}${b.note || after(s.end, s.end + 400) ? ' <span class="cm">// ' + esc(after(s.end, s.end + 400)) + '</span>' : ''}</pre></div>
</article>`;
}
const sentence = t => { const s = t.toLowerCase(); return s[0].toUpperCase() + s.slice(1); };
const block = b => b.name ? decl(b) : b.head ? `<h4 class="sub">${words(b.full.replace(/^D\d\. /, '').replace(/^(.)/, c => c.toUpperCase()))}</h4>` : `<div class="n">${b.note.map(l => /^\s{2,}/.test(l) ? `<br>${words(l.trim())}` : ' ' + words(l)).join('').replace(/^(\s|<br>)+/, '')}</div>`;
const types = sections.flatMap(s => s.blocks).filter(b => b.name).length;
const count = x => x.blocks.filter(b => b.name).length;
const boxes = sections.map(s => `<details class="part" id="part-${s.id.toLowerCase()}"><summary>${esc(sentence(s.title))} <span class="where">${count(s)} types</span></summary><div class="body"><p class="lead">${esc(PLAIN[s.id] ?? '')}</p>${s.about.length ? `<p class="n">${words(s.about.join(' '))}</p>` : ''}
${s.blocks.map(block).join('\n')}</div></details>`).join('\n');
// ── one real album through every file, computed by the app's own code
const load = f => import(pathToFileURL(path.join(SRC, f))), rd = async f => fs.readFileSync(path.join(SRC, f), 'utf8'), json = f => JSON.parse(fs.readFileSync(path.join(SRC, f), 'utf8'));
const { loadApp, loadComposition } = await load('app/load-app.js'), { loadDesign } = await load('design/load.js'), { bind } = await load('app/fake-backend.js');
const { createModel } = await load('core/navigation.js'), { contractTree } = await load('core/contracts.js'), { lookAt } = await load('core/compose.js');
const specs = await loadDesign(f => rd('design/' + f)), composition = await loadComposition(rd), app = bind(await loadApp(rd));
const model = createModel(app.config, { width: 390, height: 780, touch: true }, app.data);
model.dispatch({ type: 'switchDeck', deck: 'library' });
const node = contractTree(model, specs, composition, { look: lookAt(specs, composition, { layout: 'compact' }), data: app.data }).deck.children.front.children.content;
const album = node.children.items[0], item = album.config.item, intent = album.events.press(null), before = model.query.currentPage(model.getState()).config.id;
model.dispatch(intent);
const opened = model.query.currentPage(model.getState());
const front = json('app/app.json').decks.find(d => d.id === 'library').page.front.content, pres = front.presentations.find(p => p.key === node.values.presentation);
const placed = json('app/composition.json').placements.find(p => p.contract === 'item' && p.presentation === pres.key && p.hire === album.hire);
if (!placed) throw new Error('the album step: no placement of ' + album.hire + ' for presentation ' + pres.key);
const dcOf = c => c[0].toUpperCase() + c.slice(1) + '.dc.html', own = specs.components[album.component];
const looks = Object.entries(json(`design/components/${album.component}/${album.component}.json`).visuals || {}).slice(0, 5);
const js = (o, keys) => JSON.stringify(keys ? Object.fromEntries(keys.map(k => [k, o[k]])) : o, null, 2);
const lineOf = (f, re) => { const l = fs.readFileSync(path.join(SRC, f), 'utf8').split('\n').find(x => re.test(x)); if (!l) throw new Error(f + ' has no ' + re); return l.trim(); };
if (!fs.existsSync(path.join(SRC, dcOf(album.component)))) throw new Error('no file draws ' + album.component);
const motion = json('design/choreography.json').rules.find(x => x.on.event === 'pushed' && x.on.kind === opened.config.kind);
if (!motion) throw new Error('no motion for opening a page of kind ' + opened.config.kind);
const { CONTRACTS } = await load('api/contracts.js');
const SHOW = [
  ['The server sends the album', 'app/fake-backend.js', '', js(item, ['id', 'title', 'subtitle', 'image', 'shape', 'opens'])],
  ['The agreement says what an album is', 'api/api.d.ts', `Here it is an ${link('ItemData')}. The engine reads only its id and what it opens, and passes the rest along.`, lineOf('api/api.d.ts', /^export interface ItemData /)],
  ['The app asks for albums on this page', 'app/app.json', `Library's front layer shows this source, as a ${esc(pres.key)} unless you pick the other view.`, js({ dataSource: front.dataSource, view: front.view, presentations: front.presentations.map(p => ({ key: p.key })) })],
  ['The agreement lists what an item offers', 'api/contracts.js', `Whatever draws an item gets these values: ${link('ItemValues')}.`, js(CONTRACTS.item.values)],
  ['The engine fills those values in', 'core/contracts.js', 'For this album, at this moment.', js(album.values)],
  ['Composition picks who draws it', 'app/composition.json', `An item shown as a ${esc(pres.key)} goes to the hire "${esc(album.hire)}".`, js(placed)],
  ['The hire says how the component is used', `app/hires/${album.hire}/${album.hire}.json`, 'It names the component, and says a tap sends the item\'s own action.', js(json(`app/hires/${album.hire}/${album.hire}.json`))],
  ['The design says how it looks', `design/components/${album.component}/${album.component}.json`, 'Its first few look values.', js(Object.fromEntries(looks))],
  ['The component draws it', dcOf(album.component), 'A sketch of the result, with the real title and subtitle.', null]
], TAP = [
  ['The engine opens a page', 'core/navigation.js', `The component sends an ${link('OpenIntent')}, and the engine puts the album's page on top of Library.`, js({ type: intent.type, item: intent.item.id, origin: intent.origin }) + '\n\n' + js({ page: { from: before, to: opened.config.id } })],
  ['The design picks the motion', 'design/choreography.json', `The engine announces a ${link('PushedEvent')}, and this rule answers it.`, js({ on: motion.on, steps: motion.steps.map(x => ({ do: x.do, kind: x.kind, shared: x.shared })) })]
];
const card = `<div class="card" role="img" aria-label="${esc(album.values.title)}, as a card"><span></span><b>${esc(album.values.title)}</b><small>${esc(album.values.subtitle)}</small></div>`;
const steps = (list, from, open) => list.map(([t, f, say, src], i) => `<details${open && !i ? ' open' : ''}><summary>${from + i} · ${esc(t)}</summary><div class="body"><p class="n"><code>${esc(f)}</code></p>${say ? `<p>${say}</p>` : ''}${src ? `<div class="code"><pre>${code(src)}</pre></div>` : card}</div></details>`).join('\n');

// ── every file, explained
const walk = d => fs.readdirSync(path.join(SRC, d), { withFileTypes: true }).flatMap(e => { const f = d ? d + '/' + e.name : e.name; return e.name[0] === '.' ? [] : e.isDirectory() ? walk(f) : [f]; });
const left = new Set(walk('').filter(f => !UNLISTED.test(f)));
const take = ([f, , re, not]) => { const hit = [...left].filter(x => re ? re.test(x) && !(not && not.test(x)) : x === f); if (!hit.length) throw new Error('this page explains a file that is gone: ' + f); hit.forEach(x => left.delete(x)); return hit.length; };
const idOf = n => n.toLowerCase().replace(/ /g, '-');
const table = (head, rows) => `<div class="table-wrap"><table class="grid"><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map(c => `<tr>${c.map(x => `<td>${x}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
const layers = FILES.map(([name, about, files]) => `<h3 id="${idOf(name)}">${esc(name)}</h3><p>${esc(about)}</p>${table(['File', 'What it is for'], files.map(x => { const n = take(x); return [`<code>${esc(x[0])}</code>${x[2] ? ` <small>${n} files</small>` : ''}`, esc(x[1])]; }))}`).join('');
if (left.size) throw new Error('files this page does not explain (add them to FILES): ' + [...left].join(', '));
const known = new Set(FILES.flatMap(l => l[2].map(x => x[0]))), change = CHANGE.map(([want, f]) => { if (!known.has(f)) throw new Error('not in FILES: ' + f); return [esc(want), `<code>${esc(f)}</code>`]; });
const missing = sections.filter(s => !PLAIN[s.id]).map(s => s.id); if (missing.length) throw new Error('no plain sentence for section ' + missing);
const rules = INVARIANTS.map(([n]) => `<li>${words(n)}</li>`).join('');
const version = text.match(/CONTRACT_VERSION: '([^']+)'/)[1];

const START = [['AppConfig', 'What exists: the whole app as data.'], ['Intent', 'Everything you can ask the app to do.'], ['AppState', 'What the running app remembers.'], ['Contract', 'What a drawn thing gives whatever draws it.'], ['Composition', 'Which component draws what.']];
const SCREEN = [['The dark back layer', 'BackLayerConfig'], ['Its top row: menu, logo, title, account', 'HeaderConfig'], ['Tabs, chips and dropdowns', 'ParamControlConfig'], ['The title row of the light front layer', 'FrontHeaderConfig'], ['The list or grid', 'ContentConfig'], ['One album, book or show', 'ItemData'], ['The mini player', 'PeekConfig'], ['Browse, Library and Search', 'DeckConfig']];
const TOC = [['parts', 'The parts and how they fit', FILES.map(l => [idOf(l[0]), l[0]])], ['album', 'One album through all of them', [['to-screen', 'From the server to the screen'], ['on-tap', 'From a tap to its page']]], ['change', 'Where to change things', []], ['types', 'Every type in the API', [['start', 'Five to start from'], ['screen', 'By place on the screen'], ['all-types', 'All, in the file\'s order']]], ['rules', 'The rules', []]];
const toc = TOC.map(([id, t, subs]) => `<a href="#${id}">${esc(t)}</a>${subs.map(([i, x]) => `<a class="l2" href="#${i}">${esc(x)}</a>`).join('')}`).join('');
const box = (x, y, w, name, sub, cls = '') => `<rect class="box ${cls}" x="${x}" y="${y}" width="${w}" height="62"/><text x="${x + w / 2}" y="${y + 27}" text-anchor="middle">${name}</text><text class="sub" x="${x + w / 2}" y="${y + 47}" text-anchor="middle">${sub}</text>`;
const diagram = `<figure class="diagram"><svg class="flow" viewBox="0 0 460 392" role="img" aria-label="The app and the server feed the engine. The engine tells the web version what to draw, the design tells it how it looks, and taps go back to the engine. All of them sit inside the agreement.">
<defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#87867F"/></marker><marker id="arrow-clay" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#D97757"/></marker></defs>
<rect class="frame" x="4" y="4" width="452" height="384"/><text x="22" y="33">The agreement</text><text class="sub" x="438" y="33" text-anchor="end">the words they all share</text>
${box(22, 54, 196, 'The app', 'what exists')}
${box(22, 176, 196, 'The engine', 'what happens', 'hot')}${box(262, 176, 176, 'The server', 'sends the albums')}
${box(22, 306, 196, 'The web version', 'puts it on screen')}${box(262, 306, 176, 'The design', 'looks and motion')}
<path class="edge" d="M120,116 L120,176"/><path class="edge" d="M262,207 L218,207"/><path class="edge" d="M262,337 L218,337"/>
<path class="edge" d="M52,238 L52,306"/><text class="lbl" x="60" y="276">what to draw</text>
<path class="edge async" d="M172,306 L172,238"/><text class="lbl" x="180" y="276">a tap</text></svg>
<figcaption>Solid: what each part gives the next. Dashed: your taps going back. The engine also asks the design for sizes and motions.</figcaption></figure>`;

const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Backdrop Nav API</title>
<meta name="claude:search" content="How Backdrop Nav's code is put together: a diagram of its parts, what each file is for, one album followed through every file, where to change things, then every API type and field, linked to each other, and the rules. A person reads it, searches the types and can switch to the exact source. Cream page with serif headings. Also: architecture note, API docs, api.d.ts.">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
${sheet('base.css')}
${sheet('page-tokens.css')}
/* this page: base.css's names on page-tokens' colours, so that both themes work */
:root{--ivory:var(--ground);--white:var(--surface);--slate:var(--ink);--clay:var(--accent);--olive:var(--done);--gray-300:var(--line);--gray-500:var(--muted);--gray-150:color-mix(in srgb,var(--ink) 6%,var(--ground));--gray-700:color-mix(in srgb,var(--ink) 85%,var(--ground))}
*{min-width:0}body{overflow-x:clip}h4{color:var(--slate)}
.code{background:#141413;border:1px solid var(--line)}.code a{color:#E8E6DE}.code .str{color:#9DB07F}.code .cm{color:#A8A69D}
.pill.accent{color:#141413}
figure.diagram svg{max-width:560px;margin:auto}.flow text{font-size:15px}.flow .sub,.flow .lbl{font-size:12.5px}.flow .frame{fill:none;stroke:var(--slate);stroke-width:2;rx:14}
table.grid small{color:var(--muted);white-space:nowrap}table.grid td:first-child{width:42%}code{overflow-wrap:anywhere}
.contents{display:none}.contents nav{display:block;padding:0 16px 14px}.contents a{display:block;padding:9px 0;text-decoration:none;color:var(--gray-700)}.contents a.l2{padding-left:18px;color:var(--muted)}
nav.toc{max-height:calc(100vh - 48px);overflow:auto}
.bar{position:sticky;top:0;z-index:2;background:var(--ivory);display:flex;gap:10px;padding:10px 0}
.bar input{font:16px var(--sans);color:var(--slate);background:var(--white);border:var(--border);border-radius:8px;height:44px;padding:0 14px}.bar input{flex:1}article{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:0 10px;align-items:start}article>.r,article>.c{grid-column:1/-1}.flip{font:13px var(--sans);color:var(--slate);background:var(--gray-150);border:var(--border);border-radius:8px;padding:0 12px;min-height:36px;cursor:pointer}
:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
.part .body{padding-top:2px}.n{color:var(--muted);font-size:14px;overflow-wrap:anywhere}
h4.sub{font-family:var(--serif);font-weight:500;font-size:17px;line-height:1.35;margin:30px 0 4px;max-width:680px}
article{padding:16px 0 12px;border-top:1px solid var(--line);scroll-margin-top:70px}article h4,.t,article dt,.u{font-family:var(--mono)}article h4{font-size:15.5px;overflow-wrap:anywhere}
article.on h4{background:color-mix(in srgb,var(--accent) 28%,transparent);border-radius:4px}
.f dt small{margin-left:8px}.kind,.x,article dt small{font:13px var(--sans);color:var(--muted)}article p{margin:3px 0;overflow-wrap:anywhere}
.f{display:grid;grid-template-columns:minmax(0,190px) minmax(0,1fr);gap:2px 16px;padding:6px 0}.f dt{font-size:13.5px;font-weight:600;color:var(--slate);overflow-wrap:anywhere}.f dd{overflow-wrap:anywhere}.f dd p{font-size:14px;color:var(--muted)}
.t{font-size:13.5px}.str{color:var(--olive)}
.u{list-style:none;display:flex;flex-wrap:wrap;gap:6px;padding:0;margin:8px 0;font-size:13.5px}.u li{background:var(--gray-150);border-radius:6px;padding:3px 9px;margin:0;overflow-wrap:anywhere}
.by{font-size:13.5px;color:var(--muted)}details.more{display:inline;border:0;background:none;margin:0;border-radius:0}details.more summary{display:inline;padding:0;font:inherit;color:inherit;text-decoration:underline}details.more summary::before{content:none}
.c{display:none}.src .c{display:block}.src .r{display:none}
.card{width:150px;padding-bottom:8px}.card span{display:block;aspect-ratio:1;border-radius:4px;background:linear-gradient(135deg,#009fb7,#5a3d80)}.card b{display:block;font-weight:400;padding:8px 12px 0}.card small{display:block;font:12px var(--mono);color:var(--muted);padding:0 12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rules li{overflow-wrap:anywhere}[hidden]{display:none!important}
@media(max-width:920px){.contents{display:block}}
@media(max-width:600px){body{padding:32px 16px 80px}.f{grid-template-columns:minmax(0,1fr)}figure.diagram{padding:12px}table.grid thead{display:none}table.grid tr{display:block;padding:10px 14px;border-bottom:1px solid var(--line)}table.grid tr:last-child{border:0}table.grid td,table.grid td:first-child{display:block;width:auto;padding:1px 0;border:0}h1{font-size:31px}}
@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}summary::before{transition:none}}
</style></head><body><div class="page cols">
<header><div class="eyebrow">Architecture note: Backdrop Nav</div><h1>How Backdrop Nav is put together</h1>
<div class="meta-row"><span class="pill accent">API ${version}, unreleased</span><span class="pill"><span class="v">${types}</span> <span class="k">types</span></span><span class="pill"><span class="v">${INVARIANTS.length}</span> <span class="k">rules</span></span></div></header>
<main><div class="tldr" id="tldr"><div class="k">In short</div><p>The app says what exists, the engine works out what happens, the design says how it looks, and the web version puts it on screen. They fit together because they all use the same agreed words: the API. To change something, find the part whose job it is.</p></div>
<details class="contents"><summary>On this page</summary><nav aria-label="On this page">${toc}</nav></details>
<section id="parts"><h2>The parts and how they fit</h2><hr class="rule">${diagram}${layers}</section>
<section id="album"><h2>One album through all of them</h2><hr class="rule"><p>This follows "${esc(item.title)}" in Library. The values are real: building this page ran the app's own code to get them.</p>
<h3 id="to-screen">From the server to the screen</h3>${steps(SHOW, 1, true)}
<h3 id="on-tap">From a tap to its page</h3>${steps(TAP, SHOW.length + 1)}</section>
<section id="change"><h2>Where to change things</h2><hr class="rule">${table(['To do this', 'Edit this'], change)}</section>
<section id="types"><h2>Every type in the API</h2><hr class="rule"><p>A type says what fields a thing has. These come straight from <code>api/api.d.ts</code>, with the comments written there. Tap a type's name to jump to it.</p>
<h3 id="start">Five to start from</h3>${table(['Type', 'What it is'], START.map(([n, t]) => [link(n), t]))}
<h3 id="screen">By place on the screen</h3>${table(['On the screen', 'Its type'], SCREEN.map(([t, n]) => [t, link(n)]))}
<h3 id="all-types">All, in the file's order</h3>
<div class="bar"><input id="find" type="search" placeholder="Find a type or field" aria-label="Find a type or field"></div>
<p id="none" hidden>Nothing matches.</p><div id="boxes">${boxes}</div></section>
<section id="rules"><h2>The rules</h2><hr class="rule"><p>What must always be true. The mockup's Rules page runs them as checks, along with those of <code>api/composition-rules.js</code>.</p><details><summary>All ${INVARIANTS.length} rules <span class="where">api/invariants.js</span></summary><div class="body"><ul class="rules">${rules}</ul></div></details></section>
<footer>Built by api/gen-page.mjs from the project's own files.</footer></main>
<nav class="toc" aria-label="Contents"><div class="label">On this page</div>${toc}</nav></div>
<script>{
const $ = i => document.getElementById(i), types = [...document.querySelectorAll('#boxes article')], parts = [...document.querySelectorAll('.part')];
const reveal = () => { const e = $(location.hash.slice(1)); if (!e) return;
  if ($('find').value && e.closest('#boxes')) { $('find').value = ''; filter(); }
  for (let d = e.closest('details'); d; d = d.parentElement.closest('details')) d.open = true;
  document.querySelector('article.on')?.classList.remove('on'); if (e.matches('article')) e.classList.add('on');
  e.scrollIntoView(); };
const filter = () => { const q = $('find').value.trim().toLowerCase();
  for (const a of types) a.hidden = !!q && !a.dataset.n.includes(q);
  for (const p of parts) { p.hidden = !!q && !p.querySelector('article:not([hidden])'); p.open = !!q && !p.hidden; for (const x of p.querySelectorAll('.lead,.n,.sub')) x.hidden = !!q; }
  $('none').hidden = !parts.every(p => p.hidden); };
$('find').addEventListener('input', filter);
addEventListener('hashchange', reveal);
document.addEventListener('click', e => { const a = e.target.closest('a[href^="#"]'); if (a && a.hash === location.hash) reveal(); });
$('boxes').addEventListener('click', e => { const b = e.target.closest('.flip'); if (!b) return; const on = b.closest('article').classList.toggle('src'); b.textContent = on ? 'Explained' : 'Code'; });
if (location.hash) reveal();
}</script></body></html>
`;
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'index.html'), html);
console.log(`${path.join(OUT, 'index.html')}: ${Math.round(html.length / 1024)} KB, ${sections.length} sections, ${types} types (${file.statements.length} statements), ${INVARIANTS.length} rules`);
