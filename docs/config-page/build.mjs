// Builds the page on the app config and the animations. node docs/config-page/build.mjs [out.html], by default .out/config.html
// The facts: facts.mjs, read from app/ and design/ now. The words: words.mjs. The look: page.css.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as F from './facts.mjs';
import { CHANGES, PARAM_TYPES, OPENED, LAYER_KINDS } from './words.mjs';

const out = process.argv[2] || fileURLToPath(new URL('../../.out/config.html', import.meta.url)), css = readFileSync(new URL('./page.css', import.meta.url), 'utf8');
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
// a name in code; it may break where a new word starts
const wrap = s => esc(s).replace(/([a-z])(?=[A-Z])|([.:/])(?=[\w{])/g, '$&<wbr>'), C = s => `<code>${wrap(s)}</code>`, up = s => s[0].toUpperCase() + s.slice(1);
const list = xs => xs.length < 2 ? xs.join('') : xs.slice(0, -1).join(', ') + ' and ' + xs.at(-1);
const NUM = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'], num = n => NUM[n] || String(n);

// ── code: JSON as in the file, coloured. deep: how many levels are written out, the rest as …
const flat = v => JSON.stringify(v, null, 1).replace(/\n\s*/g, ' ');
function json(v, deep = 99, ind = 0) {
  if (!v || typeof v !== 'object') return JSON.stringify(v);
  const A = Array.isArray(v), e = A ? v.map(x => [null, x]) : Object.entries(v); if (!e.length) return A ? '[]' : '{}';
  if (flat(v).length < 58) return flat(v);
  if (deep <= 0) return A ? '[ … ]' : '{ … }';
  const p = '  '.repeat(ind + 1);
  return (A ? '[' : '{') + '\n' + e.map(([k, x]) => p + (k === null ? '' : JSON.stringify(k) + ': ') + json(x, deep - 1, ind + 1)).join(',\n') + '\n' + '  '.repeat(ind) + (A ? ']' : '}');
}
const paint = s => s.replace(/("(?:[^"\\]|\\.)*")(\s*:)?|(\/\/[^\n]*)|([^"/]+|\/)/g, (_, q, colon, c, o) => c ? `<span class="cm">${esc(c)}</span>` : q ? (colon ? `<span class="kw">${esc(q)}</span>${colon}` : `<span class="str">${esc(q)}</span>`) : esc(o));
const code = (src, path) => `<div class="code">${path ? `<span class="path">${esc(path)}</span>` : ''}<pre>${paint(src)}</pre></div>`;
const table = (head, rows) => `<div class="table-wrap"><table class="grid"><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
const more = (name, where, body, open) => `<details${open ? ' open' : ''}><summary>${name}${where ? `<span class="where">${esc(where)}</span>` : ''}</summary>${body}</details>`;

// ── drawings, 360 wide: they fill a phone and keep their letters
const box = (x, y, w, h, t, sub, cls = '', tc = '') => { const d = cls.includes('dark') ? ' on-dark' : ''; return `<rect class="box ${cls}" x="${x}" y="${y}" width="${w}" height="${h}" rx="10"/><text class="${tc || 't'}${d}" x="${x + w / 2}" y="${y + h / 2 + (sub ? -4 : 4)}">${esc(t)}</text>${sub ? `<text class="sub${d}" x="${x + w / 2}" y="${y + h / 2 + 13}">${esc(sub)}</text>` : ''}`; };
const edge = (x1, y1, x2, y2, t) => `<path class="edge" d="M${x1},${y1} L${x2},${y2}"/>${t ? `<text class="lbl s" x="${x1 + 9}" y="${(y1 + y2) / 2 + 3}">${esc(t)}</text>` : ''}`;
const figure = (label, h, body, caption) => `<figure class="diagram"><svg class="flow" viewBox="0 0 360 ${h}" role="img" aria-label="${esc(label)}">${body}</svg><figcaption>${caption}</figcaption></figure>`;

const places = (() => {
  const w3 = 108, w2 = 170, row = (xs, y, h, f) => xs.map((x, i) => f(x, 4 + (i % 2) * (w2 + 12), y + Math.floor(i / 2) * (h + 10), w2, h)).join('');
  const D = F.decks, dw = (352 - (D.length - 1) * 12) / D.length, rows = n => Math.ceil(n / 2), H = 46;
  let y = 22, s = `<text class="sub s" x="4" y="14">the decks</text>` + D.map((d, i) => box(4 + i * (dw + 12), y, dw, 40, d.label, '', 'dark')).join('');
  y += 40; s += edge(180, y, 180, y + 38, 'tapping an item opens'); y += 42;
  s += row(F.opened, y, H, (p, x, yy, w, h) => box(x, yy, w, h, p.id, OPENED[p.id] || p.kind, '', 'c')); y += rows(F.opened.length) * (H + 10) + 22;
  s += `<text class="sub s" x="4" y="${y - 6}">over all of it, the layers</text>` + row(F.layers, y + 2, H, (l, x, yy, w, h) => box(x, yy, w, h, l.name, LAYER_KINDS[l.kind] || l.kind, 'hot')); y += rows(F.layers.length) * (H + 10);
  return figure('The decks, the pages their items open, and the layers over them', y + 2, s, 'Dark: the pages in the bar. White: pages written once, filled by the item you tap. Clay: layers, each with its own pages.');
})();

const anatomy = (() => {
  const parts = [['back.header', 'the top row', 24], ['back.controls', 'always there', 52], ['back.panel', 'only when revealed', 88], ['back.panelActions', 'buttons under it', 122], ['front.header', 'title, arrow', 158], ['front.content', 'the list', 200]];
  const r = (x, y, w, h, c, rx = 3) => `<rect class="${c}" x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}"/>`;
  const phone = `<clipPath id="ph"><rect x="6" y="6" width="132" height="230" rx="14"/></clipPath><g clip-path="url(#ph)"><rect class="back" x="6" y="6" width="132" height="230"/>` + r(16, 19, 10, 10, 'on', 5) + r(34, 19, 72, 10, 'on', 5) + r(118, 19, 10, 10, 'on', 5) + [16, 48, 80].map(x => r(x, 45, 26, 13, 'on', 6)).join('') + r(16, 72, 40, 5, 'on') + [16, 52, 88].map(x => r(x, 82, 30, 13, 'on', 6)).join('') + [16, 52].map(x => r(x, 99, 30, 9, 'on', 5)).join('') + r(16, 116, 48, 12, 'on', 6) +
    `<path class="front" d="M6 154a12 12 0 0 1 12-12h108a12 12 0 0 1 12 12v90H6z"/>` + r(16, 153, 50, 6, 'ink') + r(118, 152, 9, 7, 'ink') + [176, 196, 216].map(y => r(16, y, 14, 14, 'ink') + r(37, y + 4, 66, 5, 'ink')).join('') + `</g><rect x="6" y="6" width="132" height="230" rx="14" fill="none" stroke="var(--muted)" stroke-width="1.5"/>`;
  return figure('A page revealed, with the part of the config that each piece comes from', 244, phone + parts.map(([k, w, y], i) => { const l = 20 + i * 40; return `<path class="lead1" d="M138 ${y} L172 ${l}"/><text class="s" x="180" y="${l + 2}">${k}</text><text class="sub s" x="180" y="${l + 16}">${w}</text>`; }).join(''), 'A page with its back layer revealed. Each part of the screen is one part of the page’s config.');
})();

const drawnBy = (() => {
  const name = 'filter', within = 'frontHeader', d = F.drawn('button', name, within), icon = (d.hire.clauses.find(c => c.prop === 'icon') || {}).token, press = (d.hire.clauses.find(c => c.event === 'press') || {}).send;
  return { d, fig: figure('From a button in the config to the component that draws it', 344, box(30, 4, 300, 50, `a button named ${name}`, 'in the front header, says app-config.json') + edge(180, 54, 180, 90, 'placements are tried in order') + box(30, 94, 300, 50, `placement ${d.tried} of ${d.of}`, 'the first for a button that fits it', 'dark') + edge(180, 144, 180, 180, 'it names a hire') + box(30, 184, 300, 64, `hire: ${d.placement.hire}`, `gives it ${icon || 'its icon'}, press sends its ${press || 'action'}`, 'hot') + edge(180, 248, 180, 284, 'which hires a component') + box(30, 288, 300, 50, d.hire.hires, 'its size and colours are in design/'), 'The config never names a component. That is how one button can be an icon in one place and a menu row in another.') };
})();

const settings = F.rules.find(r => r.key === 'layer.open id=Dedede to=true'), same = F.rules.filter(r => r.on.changed === settings.on.changed), before = same.filter(r => r.order < settings.order).at(-1) || F.rules[settings.order - 2], after = same.filter(r => r.order > settings.order).at(-1);
const matching = (() => {
  const line = (r, y, t, hot) => `<rect class="box ${hot ? 'hot' : ''}" x="22" y="${y}" width="316" height="34" rx="8"/><text class="t s" x="34" y="${y + 21}">${r.order}. ${esc(r.on.changed + (r.on.id ? ', ' + r.on.id : after === r ? ', any' : ''))}</text><text class="sub" style="text-anchor:end" x="328" y="${y + 21}">${t}</text>`;
  return figure('A change is compared with the rules in order; the first that fits plays its steps', 406, box(70, 4, 220, 40, 'you tap Settings') + edge(180, 44, 180, 76, 'core changes the state') + box(50, 80, 260, 50, 'layer.open: false → true', `id: ${settings.on.id}, the name of that layer`, 'dark', 'c') + edge(180, 130, 180, 164, 'the rules, tried from the top') + `<rect class="box" x="10" y="168" width="340" height="134" rx="12"/>` + line(before, 178, 'doesn’t fit') + line(settings, 218, 'fits: it plays', true) + line(after, 258, 'not reached') + edge(180, 302, 180, 336, 'its steps start together') + box(10, 340, 164, 60, 'reveal', 'a circle opens') + box(186, 340, 164, 60, 'tween', 'the bar slides away'), 'A rule that names more must come before one that names less. The web plays the steps with platforms/web/steps.js.');
})();

// ── the five blocks, moving
const LIVE = {
  tween: '<rect class="o" x="60" y="10" width="80" height="64" rx="6"/><rect class="a m tw" x="60" y="26" width="80" height="24" rx="6"/>',
  travel: '<rect class="o" x="24" y="38" width="22" height="22" rx="4"/><rect class="o" x="120" y="22" width="44" height="44" rx="6"/><rect class="a m tr" x="24" y="38" width="22" height="22" rx="4"/>',
  swap: '<g class="m so"><rect class="g" x="56" y="16" width="88" height="10" rx="5"/><rect class="g" x="56" y="36" width="70" height="10" rx="5"/><rect class="g" x="56" y="56" width="80" height="10" rx="5"/></g><g class="m si"><rect class="a" x="56" y="16" width="64" height="10" rx="5"/><rect class="a" x="56" y="36" width="88" height="10" rx="5"/><rect class="a" x="56" y="56" width="54" height="10" rx="5"/></g>',
  reveal: '<clipPath id="rv"><rect x="40" y="8" width="120" height="68" rx="8"/></clipPath><rect class="o" x="40" y="8" width="120" height="68" rx="8"/><g clip-path="url(#rv)"><circle class="a m rv" cx="150" cy="18" r="0"/></g>',
  keep: '<rect class="a" x="50" y="50" width="100" height="22" rx="8"/><rect class="g m kp" x="50" y="50" width="100" height="22" rx="8"/><g class="m fo"><rect class="a m fl" x="58" y="50" width="22" height="22" rx="4"/></g>',
};
const blocks = `<div class="blocks">${F.blocks.map(b => `<div class="blockcard"><svg viewBox="0 0 200 84" role="img" aria-label="${esc(b.name)}: ${esc(b.what)}">${LIVE[b.block]}</svg><b>${b.name}</b><p>${esc(b.what)}</p><small>in ${b.count} of ${F.rules.length} rules</small></div>`).join('')}</div>`;

// ── a schedule as rows of bars; steps that do the same at the same time share one
function timeline(T, ms) {
  const rows = [];
  for (const t of T) {
    const names = t.block === 'swap' ? [t.out.join() === t.in.join() || !t.out.length ? t.in : [...t.out, ...t.in]].flat() : [t.piece], key = [t.block, t.start, t.end, t.split, t.does.join(), t.to].join('|'), had = rows.find(r => r.key === key);
    if (had) had.names.push(...names); else rows.push({ key, t, names: [...names] });
  }
  const pct = x => +(100 * x / (ms || 1)).toFixed(2), at = (a, b, cls) => `<i class="${cls}" style="left:${pct(a)}%;width:${pct(b - a)}%"></i>`, R = Math.round;
  const says = t => t.block === 'travel' ? (t.to ? 'moves to: ' + t.to : 'moves') : t.block === 'swap' ? (t.out.length ? 'old out, new in' : 'fades in') : t.block === 'reveal' ? 'opens or closes' : t.block === 'keep' ? 'looks as it did' : t.does.join(', ');
  return `<div class="tl">${rows.sort((a, b) => (a.t.step.piece === 'peekCard') - (b.t.step.piece === 'peekCard') || a.t.start - b.t.start || b.t.end - a.t.end).map(({ t, names }) => `<div class="row"><p><b>${esc([...new Set(names)].join(', '))}</b><span>${esc(says(t))}${t.stagger ? ', one after another' : ''}, ${t.start === t.end ? 'at ' + R(t.start) : R(t.start) + ' to ' + R(t.end)} ms</span></p><div class="track">${t.block === 'swap' && t.out.length ? at(t.start, t.split, 'gone') + at(t.split, t.end, 'come') : at(t.start, t.end, t.block)}</div></div>`).join('')}<div class="scale"><span>the change</span><span>${R(ms)} ms</span></div></div>`;
}
const legend = `<div class="legend">${[['tween', 'tween'], ['travel', 'travel'], ['swap', 'swap: out, then in'], ['reveal', 'reveal'], ['keep', 'keep']].map(([c, t]) => `<span><i class="${c}"></i>${t}</span>`).join('')}</div>`;
const waits = on => { const { changed, ...rest } = on; return C(changed) + (Object.keys(rest).length ? ' with ' + list(Object.entries(rest).map(([k, v]) => C(k + ': ' + (v && typeof v === 'object' ? flat(v) : v)))) : ''); };
const reducedSays = r => !r.reduced.length ? 'With reduced motion it changes at once.' : `With reduced motion: ${num(r.reduced.length)} short step${r.reduced.length > 1 ? 's' : ''}, ${Math.round(Math.max(...r.reduced.map(t => t.end)))} ms.`;
const rule = (r, open) => more(esc(r.name), r.end ? r.ms + ' ms' : 'at once', `<div class="body"><p>${esc(r.what)}</p>${r.timeline.length ? timeline(r.timeline, r.end) : ''}<p class="sub2">Rule ${r.order}, for ${waits(r.on)}.${r.uses.length ? ` Shares ${list([...new Set(r.uses)].map(C))}.` : ''} ${r.timeline.length ? reducedSays(r) : ''}</p></div>${r.rule.steps.length ? more('The rule as written', '', code(json(r.rule), 'design/choreography.json')) : ''}`, open);

// ── the config's tables
const val = v => v === null ? 'the setting' : v === true ? 'yes' : v === false ? 'no' : v === undefined ? '' : Array.isArray(v) ? (v.length && v.some(x => x !== '') ? v.join(' to ') : 'none') : v === '' ? 'empty' : String(v);
const optionOf = (p, v) => { const o = Array.isArray(p.spec.options) && p.spec.options.find(o => o.value === v); return o ? F.say(o.label) : val(v); };
const params = P => { const start = Object.fromEntries(P.policy.filter(x => x.param).map(x => [x.param, x.default])); return P.params.length ? table(['Param', 'What it holds'], P.params.map(p => [C(p.name) + (p.label ? `<small>${esc(p.label)}</small>` : ''), esc(up(PARAM_TYPES[p.type])) + [p.options ? esc(p.options.join(', ')) : p.asks ? 'asked of ' + wrap(p.asks) : '', 'starts as: ' + esc(optionOf(p, start[p.name])), p.motion && p.motion !== 'default' ? 'motion: ' + esc(p.motion) : ''].filter(Boolean).map(t => `<small>${t}</small>`).join('')])) : ''; };
const setTo = r => r.set === 'default' ? 'back to how it starts' : r.set === 'toggle' ? 'the other way' : r.set && r.set.use ? 'follows it' : val(r.set);
const policies = L => { const kept = L.filter(x => x.reactions.length); return kept.length ? table(['What it keeps', 'Changes when'], kept.map(x => [x.param ? 'the param ' + C(x.param) : esc(up(x.what)) + `<small>${wrap(x.path)}</small><small>starts as: ${esc(x.path === 'stack' ? 'none' : val(x.default))}</small>`, x.reactions.map(r => `<div class="ev">${esc(up(r.when))}<small>${esc(setTo(r))}</small></div>`).join('')])) : ''; };
const placeBody = p => `<div class="body">${params(p)}${policies(p.policy)}</div>`;
const library = F.decks.find(d => d.id === 'library') || F.decks[0], browse = F.decks[0];
const shape = p => { const { id, kind, title, params: P, back, front, statePolicy } = p.config; return { id, kind, title, params: Object.fromEntries(Object.keys(P).map(k => [k, {}])), back, front, statePolicy }; };
const skeleton = json(shape(browse), 2).replace(/\{\}/g, '{ … }');
const policyCode = json({ expanded: { default: library.config.statePolicy.back.expanded.default, reactions: library.config.statePolicy.back.expanded.reactions } });
const share = F.real[0] || F.handshakes[0];
const curve = v => { const m = /cubic-bezier\(([^)]+)\)/.exec(v), [a, b, c, d] = m[1].split(',').map(Number); return `<svg viewBox="0 0 100 50" preserveAspectRatio="none" aria-hidden="true"><line x1="0" y1="50" x2="100" y2="50"/><path d="M0,50 C${a * 100},${50 - b * 50} ${c * 100},${50 - d * 50} 100,0"/></svg>`; };
const longest = Math.max(...F.durations.map(d => d.value)), T = k => F.durations.find(d => d.name === k) || { value: '?', used: 0 };
const byComponent = [...new Set(F.own.map(o => o.component))].map(c => F.own.filter(o => o.component === c)), ripple = F.own.find(o => o.component === 'interactive' && o.key === 'press');
const still = F.rules.filter(r => r.timeline.length && !r.reduced.length).length;

// ── the headings: the page and its contents list come from this one tree
const N = F.rules.length;
const tree = [
  ['config', 'app-config.json says what is in the app', () => `<p>It is one file, ${C('app/app-config.json')}. It holds no code. Core reads it when the app starts, and does what it says.</p>`, [
    ['parts', 'It lists the places, the data and what they share', () => `<p>These are its top-level parts. A number is how many of them this app has.</p>${F.keys.map(g => `<h4>${esc(g.name)}: ${esc(g.what)}</h4>${table(['Part', 'What it is'], g.keys.map(k => [C(k.key) + (k.count ? `<small>${k.count}</small>` : ''), esc(up(k.what)) + '.']))}`).join('')}`],
    ['places', `You can be in ${num(F.decks.length)} decks, the pages they open and ${num(F.layers.length)} layers`, () => `<p>Decks are always there. A page such as an album’s is written once, and shows whichever album you tapped. A layer opens over everything and keeps its own pages.</p>${places}`],
    ['page', 'A page is a back layer, a front layer and params', () => `<p>The params are what you can choose on the page: its tab, its filters, its sort order. The controls show and change them, and the list is loaded with them.</p>${anatomy}${code(skeleton, `app/app-config.json, the page ${browse.id}, shortened`)}<p>A plainer page, such as an album, has ${C('header')} and ${C('content')} instead of the two layers. Its ${C('body')} holds single items, such as the album’s facts.</p>
<h4>What a param can say of itself</h4>${table(['Field', 'What it does'], F.paramUse.map(p => [C(p.field), esc(up(p.what)) + '.']))}`],
    ['values', 'A value can be written out, or be a rule', () => `<p>Almost anything in the file can be one of these instead of a plain value. Core works out the answer, and works it out again when something it reads changes.</p>${F.values.map(v => `<h4>${C(v.key)}: ${esc(v.what)}</h4>${code(json(v.example) + (v.reads ? `   // “${v.reads}”` : ''))}`).join('')}<p>What such a value reads is a path. Where it starts says whose it is:</p>${table(['It starts with', 'It reads'], F.roots.map(r => [C(r.root), esc(up(r.what))]))}<p>The same paths are used in ${C('when')}, which shows a button or a row of filters only while something holds.</p>`],
    ['policies', 'A state policy says what changes what', () => `<p>Whether the back layer is revealed, which tab is chosen, where a list is scrolled to: each has a policy. It says how that starts, and which events change it. This is the back layer’s in ${esc(library.label)}:</p>${code(policyCode, 'app/app-config.json, statePolicy.back')}<p>Nothing else reveals or conceals it. To make a tap do something different, change the policy, not the code. These are all of them, place by place. A param with no events keeps your choice.</p>
${F.decks.map(d => more(esc(d.label), 'deck', placeBody(d))).join('')}${F.opened.map(p => more(esc(up(OPENED[p.id] || p.id)), 'opened page', placeBody(p))).join('')}${F.layers.map(l => more(esc(l.name), 'layer', `<div class="body">${policies(l.policy)}${l.pages.filter(p => p.params.length || p.policy.some(x => x.reactions.length)).slice(0, 1).map(p => `<p>Its page ${C(p.id)}:</p>${params(p)}${policies(p.policy)}`).join('')}</div>`)).join('')}${more('The bar and the rail', 'navigation', `<div class="body">${policies(F.navigation.policy)}</div>`)}`],
    ['data', 'A handshake says where a list comes from', () => `<p>A list names a ${C('dataSource')}. That is the name of a handshake: the address, what it is asked for, and which type of thing comes back.</p>${code(json({ [share.name]: share.config }), 'app/app-config.json, dataHandshakes')}<p>${F.real.length ? `${up(num(F.real.length))} of the ${F.handshakes.length} ${F.real.length === 1 ? 'uses' : 'use'} Auralis’s own addresses, which start with ${C('/api/')}. The rest are made up, and still have to be matched to Auralis.` : 'All of them are still made up.'}</p>
${more('All handshakes', String(F.handshakes.length), `<div class="body">${table(['Name', 'Where it comes from'], F.handshakes.map(h => [C(h.name) + `<small>gives: ${esc(h.gives.join(', '))}</small>`, h.paths.map(p => `<div>${wrap(p)}</div>`).join('')]))}</div>`)}${more('All data types', String(F.types.length), `<div class="body">${table(['Type', 'Its fields'], F.types.map(t => [C(t.name), esc(t.fields.join(', '))]))}</div>`)}`],
    ['drawn', 'Another file picks the component for each thing', () => `<p>app-config.json says that there is a button, not how it looks. ${C('app/composition.json')} decides that.</p>${drawnBy.fig}`],
  ]],
  ['motion', 'choreography.json says what moves', () => `<p>When the state changes, core reports which field changed, from what, and to what. ${C('design/choreography.json')} has ${N} rules for those changes. A change that no rule names happens at once.</p>`, [
    ['match', 'The first rule that fits a change is played', () => matching],
    ['blocks', `Every rule is made of ${num(F.blocks.length)} blocks`, () => `<p>A step is one block, the piece it moves, and a clock.</p>${blocks}<p>A step that gives no start begins where the piece is on screen. One that gives no end stops where the change puts it. So one step can work both ways, and a move that is interrupted goes on from where it got to.</p>`],
    ['shared', 'Steps share their times, curves and sequences', () => `<h4>Times</h4><p>A step names a time by its token, in ${C('design/tokens.json')}. Changing ${C('medium')} changes all ${T('medium').used} places that use it.</p><ul class="times">${F.durations.map(d => `<li><code>${esc(d.name)}</code><i style="width:${Math.max(2, 100 * d.value / longest)}%"></i><span>${d.value} ms</span></li>`).join('')}</ul>
<h4>Curves</h4><p>A curve says how a move speeds up and slows down. Time goes to the right, and the way covered goes up.</p><div class="curves">${F.easings.map(e => `<div>${curve(e.value)}${C(e.name)}<small>${e.used} uses</small></div>`).join('')}</div>
<h4>Sequences</h4><p>Steps that several rules need are written once and used by name.</p>${table(['Sequence', 'What it is'], F.sequences.map(s => [C(s.id), esc(up(s.what)) + '.<small>Used by ' + (s.usedBy || s.usedIn.length ? [s.usedBy ? s.usedBy + (s.usedBy === 1 ? ' rule' : ' rules') : '', ...s.usedIn.map(C)].filter(Boolean).join(' and ') : 'the web, while you drag') + '</small>']))}`],
    ['rules', `These are all ${N} rules`, () => `<p>Each opens to its timeline. A bar runs from when the piece starts to when it stops. A piece that isn’t on screen, or that the change leaves where it is, doesn’t move. On a wide screen the small player floats, and always moves slowly: its time isn’t counted in the one beside each name.</p>${legend}`, F.groups.map(g => ['rules-' + g.id, g.name, () => (g.rules.some(r => r.falls) ? `<p>How long the cover falls depends on how far it is. These drawings take a fall of ${F.FALL} px.</p>` : '') + g.rules.map(r => rule(r, r.key === 'layer.open id=nowPlaying to=true')).join('')])],
    ['own', 'A component’s small motions are in its own file', () => `<p>A ripple or a gliding line happens inside one component, so it is written there, under ${C('motion')}. It is made of the same blocks. This is the ripple:</p>${code(json(ripple.steps), 'design/components/interactive/interactive.json, motion.press')}${table(['Component', 'What moves'], byComponent.map(l => [C(l[0].component), l.map(o => esc(up(o.what))).join('<br>')]))}`],
    ['reduced', 'With reduced motion, most changes are instant', () => `<p>A rule can carry a second, shorter list, ${C('reduced')}. ${still} of the ${F.rules.filter(r => r.timeline.length).length} rules that move something have nothing in it, so those changes happen at once. The others play a short fade. A component’s motion plays only if its step is marked ${C('reduced')}.</p>`],
  ]],
  ['change', 'To change something, find its file here', () => table(['To change', 'Go to'], CHANGES.map(([w, f, at]) => [esc(w), C(f) + `<small>${esc(at)}</small>`])), []],
];
const render = (nodes, level) => nodes.map(([id, t, body, kids]) => level === 2 ? `<section id="${id}"><h2>${esc(t)}</h2>${body()}${render(kids || [], 3)}</section>` : `<div id="${id}"><h${level}>${esc(t)}</h${level}>${body()}${render(kids || [], 4)}</div>`).join('\n');
const contents = (nodes, l) => nodes.map(([id, t, , kids]) => `<a class="l${l}" href="#${id}">${esc(t)}</a>${contents(kids || [], l + 1)}`).join('');

const page = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Backdrop Nav: app config and animations</title>
<meta name="claude:search" content="An explainer of how the Backdrop Nav app is described in data: what the app config holds, from pages and state policies to data handshakes, and how the animations are written, with a timeline for every rule. Headings, diagrams, tables and code samples from the real files. Also called the config guide or the animation guide.">
<meta name="claude:search" content="How Backdrop Nav's app config (app-config.json) and its animations (choreography.json) work: the parts of the config, every state policy, and a timeline of every animation rule, built from the files.">
<style>
${css}</style>
</head>
<body>
<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z"/></marker></defs></svg>
<div class="page">
<header><div class="eyebrow">Explainer: Backdrop Nav</div><h1>The app config and the animations</h1></header>
<div class="tldr"><div class="label">In short</div><p>Two files decide most of what you see. ${C('app-config.json')} says what is in the app: its pages, what is on them, what a tap does and what is kept.</p><p>${C('choreography.json')} says what moves when one of those things changes. Both are plain data, so many changes to the app need no code.</p></div>
<nav class="toc" aria-label="Contents"><div class="label">Contents</div>${contents(tree, 1)}</nav>
<main>
${render(tree, 2)}
</main>
<footer>Read from app/app-config.json, app/composition.json, app/hires/, app/texts/en.json, design/choreography.json, design/tokens.json and design/components/ on ${new Date().toISOString().slice(0, 10)}, by docs/config-page/build.mjs.</footer>
</div>
</body>
</html>
`;
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, page);
console.log(out, Math.round(page.length / 1024) + ' KB', N + ' rules');
