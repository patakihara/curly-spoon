// Builds the whole site into one self-contained index.html, for hosts that show a page in an isolated frame (no fetch of
// its own files, no usable localStorage).
//
//   node build-artifact.mjs <source folder> <output folder>
//
// Needs the esbuild binary (env ESBUILD, default "esbuild" on PATH) and a Python with fonttools and brotli (env PYTHON,
// default "python3") to cut the icon font down to the icons in use, and a folder (env REACT_UMD) holding the two React
// files support.js names (react.production.min.js, react-dom.production.min.js); their hashes are checked against it.
//
// What goes in:  the components (*.dc.html) and the data files as inlined text; the ES modules as one bundle, each module
// reachable by its path (so every page shares one instance); support.js, interactive.js; the icon font and images as data:
// URIs; React and ReactDOM. The pages' own file loading is rewritten to read from that, and the page loads nothing from
// outside. Every rewrite must match the number of times it says, so a changed source fails the build.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { PATCH_KEY } from '../../design/overrides.js';

const [srcArg, outArg] = process.argv.slice(2);
if (!srcArg || !outArg) throw new Error('usage: node build-artifact.mjs <source folder> <output folder>');
const SRC = path.resolve(srcArg), OUT = path.resolve(outArg);
const read = p => fs.readFileSync(path.join(SRC, p), 'utf8');
const list = (dir, keep) => fs.readdirSync(path.join(SRC, dir), { recursive: true }).map(f => path.posix.join(dir, f.split(path.sep).join('/'))).filter(keep).sort();

const TITLE = 'Backdrop Nav';
const DESCRIPTION = 'Backdrop Nav is an interactive design prototype of a media app built on a backdrop navigation pattern, with a clickable phone mockup. It also shows the component previews, the design tokens, a specs editor and the contract rules checks.';
const ROOT = 'BackdropNav'; // the name of the small root component that shows the chosen page
const PAGES = [
  { id: 'mockup', label: 'Mockup', dc: 'Backdrop Nav Skeleton' },
  { id: 'components', label: 'Components', dc: 'Components' },
  { id: 'tokens', label: 'Tokens', dc: 'Tokens' },
  { id: 'specs', label: 'Specs editor', dc: 'Specs Editor' },
  { id: 'invariants', label: 'Rules', dc: 'Invariants' }
];
const SKIPPED_DCS = ['Backdrop Nav Skeleton v1'];            // the old shell; no page shows it
const NODE_ONLY_MODULES = ['api/gen-contracts.js'];          // a command-line tool, not loaded by any page

// ── rewriting ────────────────────────────────────────────────────────────────
// A rule replaces `from` and must match exactly `n` times in that file.
function rewrite(file, text, rules) {
  for (const { from, to, n } of rules) {
    let found = 0;
    text = text.replace(from, (...m) => { found++; return typeof to === 'function' ? to(...m) : to; });
    if (found !== n) throw new Error(`${file}: rewrite ${from} matched ${found} times, expected ${n}`);
  }
  return text;
}

// The pages' ways of loading files.
const BLOB_LOADER = /^[ \t]*const blobs = \{\}, blobOf = url => .*\n/m;                       // the module-by-blob loader
const LOAD_VIA_BLOB = /import\(await blobOf\(new URL\(p, location\.href\)\.href\)\)/g;
const IMPORT_GET = /import\(URL\.createObjectURL\(new Blob\(\[await get\(p\)(?:\.then\(r => r\.text\(\)\))?\], \{ type: 'text\/javascript' \}\)\)\)/g;
const IMPORT_LOAD_APP = /import\(URL\.createObjectURL\(new Blob\(\[await \(await fetch\(new URL\('\.\/app\/load-app\.js', location\.href\)\.href, \{ cache: 'no-store' \}\)\)\.text\(\)\], \{ type: 'text\/javascript' \}\)\)\)/g;
const FETCH_FILE = /fetch\(new URL\(((?:[^(),]|\([^()]*\))+), location\.href\)\.href(?:, \{ cache: 'no-store' \})?\)/g;
const toRead = (_, p) => `__bn.read(${p})`;
const toLoad = { from: LOAD_VIA_BLOB, to: '__bn.load(p)', n: 1 };

const PAGE_RULES = {
  'Backdrop Nav Skeleton': [
    { from: BLOB_LOADER, to: '', n: 1 }, toLoad,
    { from: FETCH_FILE, to: toRead, n: 1 },
    { from: /100vh/g, to: '100cqh', n: 1 }
  ],
  Components: [
    { from: BLOB_LOADER, to: '', n: 1 }, toLoad,
    { from: FETCH_FILE, to: toRead, n: 1 },
    { from: /100vh/g, to: '100cqh', n: 1 }
  ],
  Tokens: [
    { from: IMPORT_GET, to: '__bn.load(p)', n: 1 },
    { from: FETCH_FILE, to: toRead, n: 1 },
    { from: /100vh/g, to: '100cqh', n: 2 }
  ],
  'Specs Editor': [
    { from: IMPORT_GET, to: '__bn.load(p)', n: 1 },
    { from: FETCH_FILE, to: toRead, n: 1 },
    { from: /href="Backdrop Nav Skeleton\.dc\.html"/g, to: 'href="#mockup"', n: 1 }
  ],
  Invariants: [
    { from: BLOB_LOADER, to: '', n: 1 }, toLoad,
    { from: IMPORT_LOAD_APP, to: "__bn.load('./app/load-app.js')", n: 1 },
    { from: FETCH_FILE, to: toRead, n: 8 }
  ],
  Logo: [
    { from: IMPORT_GET, to: '__bn.load(p)', n: 1 },
    { from: FETCH_FILE, to: toRead, n: 1 },
    { from: /'\.\/design\/' \+ v\.smallImage/g, to: "__bn.asset('./design/' + v.smallImage)", n: 1 }
  ]
};

// support.js reads component sources with fetch; they come from the inlined map instead.
const SUPPORT_RULES = [
  { from: /const rootName = rootNameForDocument\(doc, location\);/g, to: `const rootName = "${ROOT}";`, n: 1 },
  { from: /fetch\(location\.href\)/g, to: `__bn.dc("./${ROOT}.dc.html")`, n: 1 },   // the root's own raw source
  { from: /fetch\(target\)/g, to: '__bn.dc(target)', n: 1 },                        // each dc-import's file
  { from: /return fetch\(url\)\.then\(/g, to: 'return __bn.dc(url).then(', n: 1 }    // x-import (no page uses it)
];

// ── page styles ──────────────────────────────────────────────────────────────
// Each page had a document to itself. Now one document holds the navigation and the page, so a page's <helmet> styles are
// kept under .bn-main and only the chosen page's are applied.
function scopeCss(css) {
  css = css.replace(/\/\*[\s\S]*?\*\//g, ''); // a comment would otherwise read as part of the next selector
  let out = '', i = 0;
  while (i < css.length) {
    const open = css.indexOf('{', i);
    if (open < 0) break;
    let depth = 1, j = open + 1;
    for (; j < css.length && depth; j++) depth += css[j] === '{' ? 1 : css[j] === '}' ? -1 : 0;
    const head = css.slice(i, open).trim(), body = css.slice(open + 1, j - 1);
    if (head.startsWith('@media')) out += `${head}{${scopeCss(body)}}\n`;
    else if (head.startsWith('@') || head.startsWith(':root')) out += `${head}{${body}}\n`;
    else {
      const selectors = head.split(/,(?![^()]*\))/).map(s => s.trim()).flatMap(s =>
        // :where() adds no specificity, so the page's rules still rank among themselves as they were written
        s === 'body' ? [':where(.bn-main)'] : s.startsWith('*') ? [`:where(.bn-main) ${s}`, `:where(.bn-main)${s.slice(1)}`] : [`:where(.bn-main) ${s}`]);
      out += `${selectors.join(',')}{${body}}\n`;
    }
    i = j;
  }
  return out;
}

// ── components ───────────────────────────────────────────────────────────────
const dcFiles = fs.readdirSync(SRC).filter(f => f.endsWith('.dc.html') && !SKIPPED_DCS.includes(f.slice(0, -8))).sort();
const dcs = {}, pageCss = {}, pageProps = {};
for (const file of dcFiles) {
  const name = file.slice(0, -8), page = PAGES.find(p => p.dc === name);
  let text = read(file);
  if (PAGE_RULES[name]) text = rewrite(file, text, PAGE_RULES[name]);
  // loaded once by the wrapper (interactive.js, the font), or not at all (support.js)
  text = text.replace(/<script src="\.\/(support|interactive)\.js"><\/script>\n?/g, '')
    .replace(/<link rel="stylesheet" href="\.\/design\/assets\/fonts\/fonts\.css">/g, '');
  if (page) {
    let css = '';
    text = rewrite(file, text, [{ from: /<helmet>([\s\S]*?)<\/helmet>/g, n: 1, to: (_, inner) => {
      const rest = inner.replace(/<style>([\s\S]*?)<\/style>/g, (__, c) => { css += c; return ''; }).trim();
      if (rest) throw new Error(`${file}: <helmet> holds more than styles: ${rest.slice(0, 80)}`);
      return '';
    } }]);
    pageCss[page.id] = scopeCss(css);
    const declared = /data-dc-script data-props="([^"]*)"/.exec(text);
    const props = declared ? JSON.parse(declared[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&')) : {};
    pageProps[page.id] = Object.fromEntries(Object.entries(props).filter(([, v]) => v && 'default' in v).map(([k, v]) => [k, v.default]));
  }
  dcs[file] = text;
}
for (const name of Object.keys(PAGE_RULES)) if (!dcs[name + '.dc.html']) throw new Error('missing component ' + name);

// ── data files and images ────────────────────────────────────────────────────
// The Rules page lints the shell's, the component DCs' and the motion player's source, so those go in as written.
const dataFiles = [
  ...list('design', f => f.endsWith('.json') || /^design\/components\/[^/]+\/[^/]+\.md$/.test(f)), // .md: the usage notes on Components
  ...list('app', f => f.endsWith('.json') && f !== 'app/auralis/openapi.json'),   // Auralis's API is only for the rules
  'platforms/web.json', ...dcFiles
];
const files = Object.fromEntries(dataFiles.map(f => [f, read(f)]));
const MIME = { '.png': 'image/png', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.webp': 'image/webp' };
const assets = Object.fromEntries(list('design/assets', f => MIME[path.extname(f)]).map(f =>
  // percent-encoded, not base64: a component's style="" is split at every ";", which would cut "…;base64,…" short
  [f, `data:${MIME[path.extname(f)]},${[...fs.readFileSync(path.join(SRC, f))].map(b => '%' + b.toString(16).padStart(2, '0')).join('')}`]));

// the example data's pictures (app/art), as style variables: a name in each style="", the picture once
const artCss = ':root{' + list('app/art', f => MIME[path.extname(f)]).map(f => `--${f.slice(4).replace(/[/.]/g, '-')}:url("data:${MIME[path.extname(f)]};base64,${fs.readFileSync(path.join(SRC, f), 'base64')}")`).join(';') + '}';

// ── modules ──────────────────────────────────────────────────────────────────
const modules = ['api', 'app', 'core', 'design', 'platforms'].flatMap(d => list(d, f => f.endsWith('.js'))).filter(f => !NODE_ONLY_MODULES.includes(f));
const entry = modules.map((m, i) => `import * as m${i} from './${m}';`).join('\n') + '\n' +
  modules.map((m, i) => `__bn.modules[${JSON.stringify(m)}] = m${i};`).join('\n') + '\n';
const bundle = execFileSync(process.env.ESBUILD || 'esbuild', ['--bundle', '--format=iife', '--platform=browser', '--charset=utf8', '--legal-comments=none', '--sourcefile=bn-entry.js', '--log-level=warning'],
  { cwd: SRC, input: entry, encoding: 'utf8', maxBuffer: 1 << 26 });

// ── icon font ────────────────────────────────────────────────────────────────
// "Declared" names are certainly icons (icon tokens, icon fields, text inside class="ms"): the font must have each one.
// "Possible" names are every other word-like string: those the font has a glyph for are kept too, which covers names
// passed around in code.
function iconNames() {
  const declared = new Map(), possible = new Set();
  const declare = (name, where) => { if (/^[a-z0-9_]+$/.test(name)) declared.set(name, where); };
  const walk = (node, file) => {
    if (typeof node === 'string') { if (/^[a-z0-9_]+$/.test(node)) possible.add(node); return; }
    if (!node || typeof node !== 'object') return;
    if (node.$type === 'icon' && typeof node.$value === 'string') declare(node.$value, file);
    for (const [k, v] of Object.entries(node)) {
      if (k === 'props') continue; // type declarations ("icon": "string")
      if (/^(icon|chevron)$|Icon$/.test(k)) { const d = typeof v === 'string' ? v : v && v.default; if (typeof d === 'string') declare(d, file); }
      walk(v, file);
    }
  };
  for (const [f, text] of Object.entries(files)) if (f.endsWith('.json')) walk(JSON.parse(text), f);
  const code = [...Object.entries(dcs), ...[...modules, 'interactive.js'].map(f => [f, read(f)])];
  for (const [file, text] of code) {
    for (const m of text.matchAll(/(['"`>])\s*([a-z0-9_]+)\s*(?=['"`<])/g)) possible.add(m[2]);
    for (const m of text.matchAll(/class="ms"[^>]*>\s*([a-z0-9_]+)\s*</g)) declare(m[1], file);
    // icon: 'x'  ·  typeIcon: a === b ? 'x' : 'y'  (strings being compared against are not icons)
    for (const m of text.matchAll(/\b(?:icon|[a-z]+Icon):\s*([^,}\n]+)/g))
      for (const s of m[1].matchAll(/(?:^|\?|:|\|\|)\s*'([a-z0-9_]+)'/g)) declare(s[1], file);
  }
  return { declared: Object.fromEntries(declared), possible: [...possible] };
}

const SUBSET_PY = `
import sys, io, json, base64
from fontTools.ttLib import TTFont
from fontTools.subset import Subsetter, Options
want = json.load(sys.stdin)
font = TTFont(sys.argv[1])
char_of = {g: chr(c) for c, g in font.getBestCmap().items()}
ligatures, singles = {}, {}
for lookup in font['GSUB'].table.LookupList.Lookup:
    for st in lookup.SubTable:
        st = getattr(st, 'ExtSubTable', st)
        for first, ligs in getattr(st, 'ligatures', {}).items():
            for lig in ligs:
                name = ''.join(char_of.get(g, '?') for g in [first, *lig.Component])
                ligatures[name] = lig.LigGlyph
        for a, b in getattr(st, 'mapping', {}).items():
            singles.setdefault(a, set()).add(b)
missing = {n: w for n, w in want['declared'].items() if n not in ligatures}
if missing:
    sys.exit('icon names the font lacks: ' + ', '.join('%s (%s)' % (n, w) for n, w in missing.items()))
names = sorted(set(want['declared']) | (set(want['possible']) & set(ligatures)))
glyphs = {ligatures[n] for n in names}
todo = list(glyphs)
while todo:  # the filled forms a glyph swaps to along the FILL axis
    for g in singles.get(todo.pop(), ()):
        if g not in glyphs:
            glyphs.add(g); todo.append(g)
options = Options(layout_features=['*'], layout_closure=False, flavor='woff2')
subsetter = Subsetter(options)
subsetter.populate(glyphs=glyphs, text=''.join(names))
subsetter.subset(font)
font.flavor = 'woff2'
out = io.BytesIO(); font.save(out)
json.dump({'names': names, 'font': base64.b64encode(out.getvalue()).decode()}, sys.stdout)
`;
const icons = JSON.parse(execFileSync(process.env.PYTHON || 'python3', ['-c', SUBSET_PY, path.join(SRC, 'design/assets/fonts/material-symbols-rounded.woff2')],
  { input: JSON.stringify(iconNames()), encoding: 'utf8', maxBuffer: 1 << 26 }));
const fontCss = rewrite('fonts.css', read('design/assets/fonts/fonts.css').replace(/\/\*[\s\S]*?\*\//g, ''),
  [{ from: /url\('\.\/material-symbols-rounded\.woff2'\)/g, to: `url('data:font/woff2;base64,${icons.font}')`, n: 1 },
    ...['inter', 'archivo'].flatMap(f => ['latin', 'latin-ext'].map(part => ({ from: new RegExp(`url\\('\\./${f}-${part}\\.woff2'\\)`, 'g'),
      to: `url('data:font/woff2;base64,${fs.readFileSync(path.join(SRC, `design/assets/fonts/${f}-${part}.woff2`), 'base64')}')`, n: 1 })))]);

// ── the wrapper page ─────────────────────────────────────────────────────────
// The navigation keeps the look of the site's front page (Backdrop Nav.html), whose styles are taken from there.
const front = /<style>([\s\S]*?)<\/style>/.exec(read('Backdrop Nav.html'));
const frontCss = rewrite('index.html styles', front[1], [
  { from: /^iframe\{[^\n]*\n/m, to: '', n: 1 },
  { from: /(?<![\w.-])nav(?=[ .{[])/g, to: '.bn-nav', n: 9 },
  { from: /(?<![\w.-])main(?=\{)/g, to: '.bn-main', n: 2 }
]);
const WRAPPER_CSS = `
.bn-main{flex:1;min-width:0;min-height:0;overflow:auto;position:relative;container-type:size}
/* narrow screens: the mockup's frame loses its margins (the phone is scaled to the width by the script below) */
@media (max-width:700px){.bn-main [data-harness="frame"]:has(> [data-harness="frame"]){padding:0 0 24px !important}}
/* the mockup alone, as large as the screen (enter and leave: navigate below) */
.bn-full-on{font:inherit;font-size:13px;line-height:17px;text-align:start;border:1px solid var(--line);background:none;color:var(--ink);cursor:pointer;border-radius:8px;padding:4px 10px}
.bn-full-on:hover{background:var(--hover)}
.bn-full-off{display:none;position:fixed;inset-inline-end:4px;top:50%;translate:0 -50%;z-index:10;width:40px;height:40px;border:0;border-radius:20px;background:rgba(0,0,0,.45);color:#fff;font-size:22px;line-height:1;cursor:pointer}
html:not([data-page="mockup"]) .bn-full-on{display:none}
html.bn-full .bn-nav,html.bn-full [data-harness="panel"]{display:none !important}
html.bn-full .bn-main{overflow:hidden}
html.bn-full .bn-main [data-harness="frame"]:has(> [data-harness="frame"]){padding:0 !important;gap:0 !important;min-height:0 !important}
html.bn-full:not(:fullscreen) .bn-full-off{display:block}
`;

const rootDc = `<x-dc>
${PAGES.map(p => `<sc-if value="{{ ${p.id} }}" hint-placeholder-val="{{ false }}"><dc-import name="${p.dc}" dc-props="{{ props_${p.id} }}" hint-size="100%,100%"></dc-import></sc-if>`).join('\n')}
</x-dc>`;
const rootLogic = `class Component extends DCLogic {
  state = { page: window.__bn.page };
  componentDidMount() { this.onPage = () => this.setState({ page: window.__bn.page }); window.addEventListener('bn-page', this.onPage); this.onPage(); }
  componentWillUnmount() { window.removeEventListener('bn-page', this.onPage); }
  renderVals() {
    const v = {};
    ${JSON.stringify(PAGES.map(p => p.id))}.forEach(id => { v[id] = this.state.page === id; v['props_' + id] = window.__bn.pageProps[id]; });
    return v;
  }
}`;
dcs[ROOT + '.dc.html'] = `${rootDc}\n<script type="text/x-dc" data-dc-script>\n${rootLogic}\n</script>`;

// Runs first: storage that cannot throw, and the inlined files.
function prelude(data) {
  try { const s = window.localStorage; s.setItem('bn-probe', '1'); s.removeItem('bn-probe'); }
  catch (e) { // no storage in this frame: edits are held in memory for the visit
    const m = new Map();
    Object.defineProperty(window, 'localStorage', { configurable: true, value: {
      getItem: k => m.has(String(k)) ? m.get(String(k)) : null, setItem: (k, v) => { m.set(String(k), String(v)); },
      removeItem: k => { m.delete(String(k)); }, clear: () => m.clear(), key: i => [...m.keys()][i] ?? null, get length() { return m.size; } } });
  }
  const key = p => decodeURIComponent(String(p)).replace(/^(\.\/)+/, '');
  const answer = (table, p) => {
    const found = Object.prototype.hasOwnProperty.call(table, key(p)), text = found ? table[key(p)] : '';
    return Promise.resolve({ ok: found, status: found ? 200 : 404, text: () => Promise.resolve(text), json: () => Promise.resolve(text).then(JSON.parse) });
  };
  window.__bn = {
    modules: {}, pageProps: data.pageProps,
    read: p => answer(data.files, p),       // a file, as a page reads it
    dc: p => answer(data.dcs, p),           // a component, as support.js loads it
    load: p => { const m = window.__bn.modules[key(p)]; return m ? Promise.resolve(m) : Promise.reject(new Error('not in the bundle: ' + p)); },
    asset: p => data.assets[key(p)] || p
  };
}

// The navigation: #hash links, the chosen page's styles, and the mockup scaled to a narrow screen.
function navigate(pageCss, title) {
  const bn = window.__bn, links = [...document.querySelectorAll('.bn-nav a')], main = document.querySelector('.bn-main');
  const style = document.getElementById('bn-page-css');
  const root = document.documentElement;
  let shown = null;
  const show = id => {
    const link = links.find(l => l.dataset.page === id) || links[0];
    if (link.dataset.page === shown) return;
    bn.page = shown = link.dataset.page;
    links.forEach(l => l === link ? l.setAttribute('aria-current', 'page') : l.removeAttribute('aria-current'));
    style.textContent = pageCss[shown];
    root.dataset.page = shown;
    main.scrollTop = 0;
    document.title = link.textContent + ' · ' + title;
    window.dispatchEvent(new Event('bn-page'));
  };
  // links are handled here: in an about:srcdoc frame, following "#x" would load the embedding page instead
  document.addEventListener('click', e => {
    const a = e.target.closest && e.target.closest('a[href^="#"]');
    if (!a) return;
    e.preventDefault();
    const id = a.getAttribute('href').slice(1);
    show(id);
    try { location.hash = id; } catch (x) { /* the address cannot change here; the page has */ }
  });
  window.addEventListener('hashchange', () => show(location.hash.slice(1)));
  show(location.hash.slice(1));

  // Full screen: the mockup alone, its device as large as this screen (the shell hears of it through bn-screen). Where the browser
  // gives no real full screen, it fills the frame it has, with a button to leave; in a real one the browser's own way out does.
  let full = false;
  const screen = () => { bn.screen = full ? { width: main.clientWidth, height: main.clientHeight, touch: matchMedia('(pointer:coarse)').matches, safeBottom: bn.safeBottom ?? 16 } : null;   /* (what a phone keeps for its gesture line) */ window.dispatchEvent(new Event('bn-screen')); };
  const setFull = on => { full = on; root.classList.toggle('bn-full', on); main.scrollTop = 0; screen(); };
  document.querySelector('.bn-full-on').addEventListener('click', () => {
    setFull(true);
    try { const r = root.requestFullscreen && root.requestFullscreen({ navigationUI: 'hide' }); if (r) r.catch(() => {}); } catch (x) { /* it fills the frame */ }
  });
  document.querySelector('.bn-full-off').addEventListener('click', () => setFull(false));
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && full) setFull(false); });
  new ResizeObserver(() => { if (full) screen(); }).observe(main);
  window.addEventListener('bn-safe', () => { if (full) screen(); });   // the web app (tools/demo) knows what the phone's own bar takes

  const narrow = window.matchMedia('(max-width:700px)');
  let phone = null;
  const fit = () => {
    if (!phone) return;
    const s = narrow.matches && phone.offsetWidth ? main.clientWidth / phone.offsetWidth : 1;
    Object.assign(phone.style, s === 1 ? { transform: '', transformOrigin: '', marginRight: '', marginBottom: '' }
      : { transform: `scale(${s})`, transformOrigin: '0 0', marginRight: (s - 1) * phone.offsetWidth + 'px', marginBottom: (s - 1) * phone.offsetHeight + 'px' });
  };
  const sizes = new ResizeObserver(fit);
  sizes.observe(main);
  new MutationObserver(() => {
    const now = main.querySelector('[data-harness="frame"] > [data-harness="frame"]');
    if (now === phone) return;
    if (phone) sizes.unobserve(phone);
    phone = now;
    if (phone) { sizes.observe(phone); fit(); }
  }).observe(main, { childList: true, subtree: true });
}

// The edits (design/overrides.js) in the artifact's own database, document edits/current: { patch: the patch as JSON text, changedAt }.
// Every device shows the same edits, and Claude reads them there; deleting the document (once they are in the files) clears them.
// SYNCED holds what the database last had, so an edit made here before it answered is told from one that was already saved.
async function syncEdits(KEY) {
  const SYNCED = KEY + '-synced', get = k => localStorage.getItem(k) || '', put = (k, v) => v ? localStorage.setItem(k, v) : localStorage.removeItem(k);
  const say = text => { window.__bnSaved = text; window.dispatchEvent(new Event('design-saved')); };
  const show = text => { put(KEY, text); window.dispatchEvent(new StorageEvent('storage', { key: KEY, newValue: text || null })); };
  const HERE = 'Saved in this browser only: Claude cannot read it yet.', DONE = 'Saved. Claude can read your changes.';
  const isMap = v => v && typeof v === 'object' && !Array.isArray(v), merge = (a, b) => isMap(a) && isMap(b) ? Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].map(k => [k, k in b ? k in a ? merge(a[k], b[k]) : b[k] : a[k]])) : b;
  let doc = null, answered = false, writing = false, timer = 0;
  const save = async () => {
    const text = get(KEY);
    if (!answered || writing || text === get(SYNCED)) return;
    writing = true; say('Saving…');
    try { if (text) await doc.set({ patch: text, changedAt: new Date().toISOString() }); else await doc.delete(); put(SYNCED, text); say(DONE); }
    catch (e) { writing = false; say(HERE); return; }   // the next edit tries again
    writing = false;
    if (get(KEY) !== text) save();
  };
  window.addEventListener('design-edit', () => { if (!answered) { say(HERE); return; } say('Saving…'); clearTimeout(timer); timer = setTimeout(save, 500); });
  const db = window.claude && window.claude.use ? await window.claude.use('db').catch(() => null) : null;
  if (!db) { say(HERE); return; }
  doc = db.doc('edits/current');
  doc.onSnapshot(snap => {
    if (snap.metadata.fromCache || snap.metadata.hasPendingWrites || writing) return;
    const there = snap.exists ? String(snap.data().patch || '') : '', here = get(KEY), base = get(SYNCED);
    answered = true;
    if (here !== base && here !== there) { // edits made here that the database has not had
      if (there && there !== base) show(JSON.stringify(merge(JSON.parse(there), JSON.parse(here || '{}'))));
      put(SYNCED, there); save(); return;
    }
    put(SYNCED, there);
    if (here !== there) show(there);
    say(DONE);
  }, () => { answered = false; say(HERE); });
}

// "<" written so that no inlined text can end its <script> early or open a comment in it
const safeJson = v => JSON.stringify(v).replace(/</g, '\\u003c');
const safeJs = js => js.replace(/<(?=\/script|!--)/gi, '\\x3C');

const support = rewrite('support.js', read('support.js'), SUPPORT_RULES);
const interactive = read('interactive.js');
// support.js skips its own download when React is already on the page
if (!process.env.REACT_UMD) throw new Error('set REACT_UMD to the folder holding the React files');
const react = [['REACT_URL', 'REACT_SRI'], ['REACT_DOM_URL', 'REACT_DOM_SRI']].map(([url, sri]) => {
  const value = name => new RegExp(`var ${name} = "([^"]+)"`).exec(support)[1];
  const file = path.join(process.env.REACT_UMD, path.basename(value(url))), text = fs.readFileSync(file, 'utf8');
  if ('sha384-' + crypto.createHash('sha384').update(text).digest('base64') !== value(sri)) throw new Error(`${file} is not the file support.js names`);
  return text;
});

// ── nothing may be left that asks for a file ─────────────────────────────────
// Checked over everything that runs. The data files are not: they are only ever text (the shell's source among them).
const ALLOWED = [ // matches that ask for nothing
  { where: 'bundle', pattern: 'from "../', reason: 'design/build.js writes this import into the .d.ts text it generates' },
  { where: 'bundle', pattern: "from '../", reason: 'design/build.js writes this import into the .d.ts text it generates' }
];
const FORBIDDEN = [/\bfetch\(/g, /createObjectURL/g, /<iframe|createElement\(["']iframe/gi, /(?:\bfrom\s*|\bimport\s*\(?\s*)["']\.\.?\//g,
  /\b(?:src|href)=["'](?!data:|#|\{\{)[^"']*["']/g, /new URL\([^)]*location/g];
const running = { bundle, 'support.js': support, 'interactive.js': interactive, ...dcs };
const leftovers = [];
for (const [where, text] of Object.entries(running)) for (const pattern of FORBIDDEN) for (const m of text.matchAll(pattern))
  if (!ALLOWED.some(a => a.where === where && a.pattern === m[0])) leftovers.push(`${where}: ${text.slice(Math.max(0, m.index - 40), m.index + 60).replace(/\s+/g, ' ')}`);
if (leftovers.length) throw new Error('still asks for a file:\n' + leftovers.join('\n'));

// ── write ────────────────────────────────────────────────────────────────────
const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${TITLE}</title>
<meta name="claude:search" content="${DESCRIPTION}">
<style>${frontCss}${WRAPPER_CSS}</style>
<style>${fontCss}</style>
<style>${artCss}</style>
<style id="bn-page-css"></style>
<style>x-dc{display:none!important}</style>
</head>
<body>
<div class="shell">
  <nav class="bn-nav" aria-label="Pages">
    <div class="title">${TITLE}</div>
${PAGES.map(p => `    <a href="#${p.id}" data-page="${p.id}">${p.label}</a>`).join('\n')}
    <button type="button" class="bn-full-on">Full screen</button>
    <div class="hint" style="margin-top:auto">Edits in Components, Tokens and the Specs editor show in the mockup, and Claude can read them.</div>
  </nav>
  <main class="bn-main">
${rootDc}
<script type="text/x-dc" data-dc-script>
${rootLogic}
</script>
  </main>
</div>
<button type="button" class="bn-full-off" aria-label="Leave full screen">×</button>
<script>(${safeJs(prelude.toString())})(${safeJson({ files, dcs, assets, pageProps })});</script>
<script>${safeJs(bundle)}</script>
<script>(${safeJs(syncEdits.toString())})(${safeJson(PATCH_KEY)});</script>
<script>(${safeJs(navigate.toString())})(${safeJson(pageCss)}, ${safeJson(TITLE)});</script>
<script>${safeJs(interactive)}</script>
${react.map(js => `<script>${safeJs(js)}</script>`).join('\n')}
<script>${safeJs(support)}</script>
</body>
</html>
`;
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'index.html'), html);
const kb = n => Math.round(n / 1024) + ' KB';
console.log(`${path.join(OUT, 'index.html')}: ${kb(Buffer.byteLength(html))}`);
console.log(`${dcFiles.length} components, ${dataFiles.length} data files, ${modules.length} modules, ${icons.names.length} icons (${kb(icons.font.length * 3 / 4)} of font)`);
