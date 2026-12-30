// What the page says of the app config and the animations, read from the files: app/ and design/. No look here, only facts.
// Something new in those files that words.mjs has nothing on stops it, all of it named at once.
import { readFileSync, existsSync } from 'node:fs';
import { loadDesign } from '../../design/load.js';
import { stepsFor } from '../../core/layout.js';
import { writtenOut } from '../../core/config.js';
import * as W from './words.mjs';

const at = p => new URL('../../' + p, import.meta.url), read = p => readFileSync(at(p), 'utf8'), json = p => JSON.parse(read(p));
const missing = [], word = (table, key, where) => { if (Object.hasOwn(table, key)) return table[key]; missing.push(where + ': ' + key); return key; };
// what the file says once is put back in its places, as the app does when it loads (core/config.js)
export const app = writtenOut(json('app/app-config.json')), texts = json('app/texts/en.json'), composition = json('app/composition.json'), choreography = json('design/choreography.json');
export const specs = await loadDesign(async f => read('design/' + f));
const human = s => s.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();

// ── words of the config: a label or title as the app shows it
export const say = v => typeof v === 'string' ? texts[v] || v : !v ? '' : v.text ? (texts[v.text] || v.text) : v.from === 'item' ? 'the item’s own title' : v.if ? [...new Set([say(v.then), say(v.else)])].join(' or ') : '';
const size = v => Array.isArray(v) ? v.length : v && typeof v === 'object' ? Object.keys(v).length : null;
// texts are put in as the app loads: one of app-config.json's parts, though not in the file
const COUNTED = ['decks', 'pages', 'layers', 'dataTypes', 'dataHandshakes', 'buttons', 'prefs', 'shortcuts'];
const has = k => k === 'texts' ? size(texts) : k === 'locales' ? app.locales.supported.length : k in app ? COUNTED.includes(k) ? size(app[k]) : null : undefined;
export const keys = W.KEYS.map(([name, what, ks]) => ({ name, what, keys: Object.entries(ks).filter(([k]) => has(k) !== undefined).map(([k, w]) => ({ key: k, what: w, count: has(k) })) }));
{ const said = W.KEYS.flatMap(g => Object.keys(g[2])); Object.keys(app).filter(k => !k.startsWith('$') && !said.includes(k)).forEach(k => missing.push('KEYS: ' + k)); }

// ── every place: what it holds, and what it keeps
const walk = (v, f) => { if (v && typeof v === 'object') { f(v); Object.values(v).forEach(x => walk(x, f)); } };
const paramsOf = P => Object.entries(P || {}).map(([name, p]) => {
  word(W.PARAM_TYPES, p.type, 'PARAM_TYPES');
  Object.keys(p).filter(k => !['type', 'label', 'placeholder', 'min', 'max', 'step', 'description'].includes(k)).forEach(k => word(W.PARAM_FIELDS, k, 'PARAM_FIELDS'));
  return { name, type: p.type, label: say(p.label), options: Array.isArray(p.options) ? p.options.map(o => say(o.label) || String(o.value)) : null, asks: p.options && p.options.dataSource || null, motion: p.motion || null, spec: p };
});
const place = p => ({ id: p.id, kind: p.kind, title: say(p.title), params: paramsOf(p.params), sheet: !!p.sheet, policy: policiesOf(p.statePolicy), config: p });
export const decks = app.decks.map(d => ({ ...place(d.page), label: say(d.label), policy: [...policiesOf(d.statePolicy), ...policiesOf(d.page.statePolicy)] }));
export const opened = Object.values(app.pages).map(place);
export const layers = app.layers.map(l => ({ id: l.id, name: say(l.name), kind: l.kind, pages: l.pages.set.map(place), policy: policiesOf(l.statePolicy) }));
export const navigation = { items: app.navigation.items.map(i => ({ name: i.name, label: say(i.label) })), policy: policiesOf(app.navigation.statePolicy) };
export const paramUse = Object.keys(W.PARAM_FIELDS).map(k => ({ field: k, what: W.PARAM_FIELDS[k], count: [...decks, ...opened, ...layers.flatMap(l => l.pages)].flatMap(p => p.params).filter(p => k in p.spec).length })).filter(x => x.count);

// ── state policies: every field, its default and what changes it, in words
function policiesOf(P) {
  const out = [];
  const go = (o, path) => { for (const [k, v] of Object.entries(o || {})) { const p = path ? path + '.' + k : k; if (v && Array.isArray(v.reactions)) out.push(policy(p, v)); else if (v && typeof v === 'object') go(v, p); } };
  go(P, ''); return out;
}
function policy(path, v) {
  const param = path.startsWith('params.') ? path.slice(7) : null;
  return { path, param, what: param ? null : word(W.FIELDS, path, 'FIELDS'), default: v.default, reactions: v.reactions.map(r => ({ on: r.on, set: r.set, when: when(r.on), then: then(r.set) })) };
}
function when(on) { const { type, ...rest } = on, detail = Object.entries(rest).map(([k, v]) => ['name', 'target', 'layer', 'surface'].includes(k) ? v : v === true ? k : k + ' ' + v).join(', '); return word(W.EVENTS, type, 'EVENTS') + (detail ? ` (${detail})` : ''); };
function then(set) { return set && set.use ? 'what was sent' : String(set); }

// ── settings, data
export const settings = Object.entries(app.prefs).map(([name, p]) => ({ name, type: p.type, label: say(p.label), default: p.default }));
export const types = Object.entries(app.dataTypes).map(([name, f]) => ({ name, fields: Object.keys(f), config: f }));
export const handshakes = Object.entries(app.dataHandshakes).map(([name, h]) => ({ name, paths: [].concat(h.path), asks: Object.keys(h.asks || {}), gives: [].concat(h.gives), config: h }));
export const real = handshakes.filter(h => h.paths.every(p => p.startsWith('/api/')));   // an address of Auralis; the made-up ones start with /v1/

// ── values that are rules: a real one of each, the shortest there is
const every = []; walk([app.decks, app.pages, app.layers], x => { if (!Array.isArray(x)) every.push(x); });
export const values = W.VALUES.map(([key, what]) => {
  const all = every.filter(x => key in x && (key === 'if' ? 'then' in x && 'else' in x : key === 'bind' ? /^\$|^params/.test(x.bind) && Object.keys(x).length === 1 : key === 'derived' ? !('equals' in x) : typeof x.text === 'string' && !x.kind));
  if (!all.length) missing.push('VALUES: app-config.json no longer has a ' + key);
  // the first where a reader knows what it is about: a rule between two words, a value of the tapped item
  const example = (key === 'if' ? all.find(x => x.then && x.then.text && x.else && x.else.text) : key === 'bind' ? all.find(x => /^\$item\.\w+$/.test(x.bind)) : null) || all[0];
  return { key, what, example, reads: key === 'text' && example ? say(example) : null, count: all.length };
});
const src = JSON.stringify(app);
export const roots = Object.entries(W.ROOTS).map(([root, what]) => ({ root, what, used: (src.match(new RegExp('"(?:bind|path|of)":"' + root.replace(/[$.]/g, '\\$&'), 'g')) || []).length })).filter(r => r.used);

// ── who draws it
export const drawn = (contract, name, within) => {
  const all = composition.placements.filter(x => x.contract === contract), p = all.find(x => x.match && x.match.name === name && (!within || x.within === within));
  if (!p) throw new Error('composition.json has no placement for the ' + contract + ' ' + name);
  return { placement: p, tried: all.indexOf(p) + 1, of: all.length, hire: json(`app/hires/${p.hire}/${p.hire}.json`) };
};

// ── the animations ────────────────────────────────────────
export const ruleKey = on => { const { changed, ...rest } = on; return [changed, ...Object.entries(rest).map(([k, v]) => v && typeof v === 'object' ? Object.entries(v).map(([a, b]) => `${k}.${a}=${b}`).join(' ') : `${k}=${v}`)].join(' '); };
// a piece by its own name in words.mjs, else without its suffix: as it was before or is after the change, or each of its children
const pieceName = p => { p = Array.isArray(p) ? p[0] : p; return W.PIECES[p] || word(W.PIECES, p.replace(/@\w+$|\[\w*\]/g, ''), 'PIECES'); };

export const FALL = 320;   // px the cover falls in the drawings
const fallMs = f => { const upTo = f.speed * f.speedUpMs / 2; return FALL <= upTo ? Math.sqrt(2 * FALL * f.speedUpMs / f.speed) : f.speedUpMs + (FALL - upTo) / f.speed; };
// when each step starts and ends, in ms from the change: from its clock, its delay and the step it waits for
export function schedule(steps) {
  const times = {}, out = [];
  const point = a => { const t = times[a.step]; if (!t) throw new Error('a step waits for ' + a.step + ', which is not before it'); return a.point === 'start' ? t.start : a.point === 'end' || a.point === 'landed' ? t.end : a.point === 'falls' ? t.falls : t.start + (t.end - t.start) * a.point; };
  for (const s of steps) {
    word(W.BLOCKS, s.do, 'BLOCKS');
    const c = s.clock || {}, start = (c.at ? point(c.at) : 0) + (+c.delay || 0);
    const ms = s.do === 'keep' ? point(s.until) : s.do === 'swap' ? +s.ms : c.ms === 'path' ? +s.path.over + fallMs(s.path) : +c.ms || 0;
    const t = { start, end: start + ms, ...(s.path && s.path.over ? { falls: start + +s.path.over } : {}) };
    if (s.id) times[s.id] = t;
    const names = l => [...new Set((l || []).map(pieceName))];
    out.push({ block: s.do, piece: s.do === 'swap' ? null : pieceName(s.piece), out: names(s.out), in: names(s.in), ...t, split: s.do === 'swap' ? start + ms * s.split : null,
      does: s.do === 'tween' ? [...new Set(Object.keys(s.props).filter(k => k !== 'visibility' || Object.keys(s.props).length === 1).map(k => word(W.PROPS, k, 'PROPS')))] : [], to: s.do === 'travel' && (typeof s.to === 'string' || Array.isArray(s.to)) ? pieceName(s.to) : null, stagger: s.stagger ? +s.stagger.each : 0, step: s });
  }
  return out;
}
const usesOf = steps => (steps || []).filter(s => s.do === 'use').map(s => s.sequence);
// the change a rule waits for, as core reports it, and the steps it then plays with every token and sequence filled in
export const eventOf = on => { const { changed, id, to, grew, ...details } = on; return { changed, id, from: grew === undefined ? null : grew ? 1 : 2, to: grew === undefined ? to : grew ? 2 : 1, details: { ...(changed === 'page.params' ? { direction: 1 } : {}), ...details } }; };
export const rules = choreography.rules.map((r, i) => {
  const key = ruleKey(r.on), g = W.RULE_GROUPS.find(x => Object.hasOwn(x[2], key)); if (!g) missing.push('RULE_GROUPS: ' + key);
  const steps = stepsFor(eventOf(r.on), specs, {}), reduced = stepsFor(eventOf(r.on), specs, { reducedMotion: true });
  if (r.steps.length && !steps.length) throw new Error('the rule ' + key + ' is never reached: one before it fits the same change');
  const timeline = schedule(steps);
  return { key, order: i + 1, group: g && g[0], name: g ? g[2][key][0] : key, what: g ? g[2][key][1] : '', on: r.on, rule: r, uses: usesOf(r.steps), timeline, end: Math.round(Math.max(0, ...timeline.map(t => t.end))),
    // the floating small player of a wide screen moves on a slow clock of its own: not counted in how long a change takes
    ms: Math.round(Math.max(0, ...timeline.filter(t => t.step.piece !== 'peekCard').map(t => t.end))), falls: timeline.some(t => t.falls !== undefined), reduced: schedule(reduced) };
});
{ const now = rules.map(r => r.key); W.RULE_GROUPS.forEach(g => Object.keys(g[2]).filter(k => !now.includes(k)).forEach(k => missing.push('a rule that is gone: ' + k))); }
export const groups = W.RULE_GROUPS.map(([id, name, ks]) => ({ id, name, rules: Object.keys(ks).map(k => rules.find(r => r.key === k)).filter(Boolean) }));
export const sequences = Object.entries(choreography.sequences).map(([id, s]) => ({ id, what: word(W.SEQUENCES, id, 'SEQUENCES'), count: s.steps.length, params: Object.keys(s.params || {}), usedBy: rules.filter(r => r.uses.includes(id)).length, usedIn: Object.entries(choreography.sequences).filter(([, x]) => usesOf(x.steps).includes(id)).map(([k]) => k) }));
export const blocks = Object.keys(W.BLOCKS).map(b => ({ block: b, name: W.BLOCKS[b][0], what: W.BLOCKS[b][1], count: rules.filter(r => r.timeline.some(t => t.block === b)).length }));

// ── times and easings: the tokens, and how often each is used
const motionOf = id => { const f = `design/components/${id}/${id}.json`; return existsSync(at(f)) ? json(f).motion : null; };
const own_ = Object.keys(specs.components).map(id => [id, motionOf(id)]).filter(x => x[1]);
const T = json('design/tokens.json').motion, used = JSON.stringify([choreography, own_]);
const tokens = (group, o) => Object.entries(o).filter(([, v]) => v.$value !== undefined).map(([k, v]) => ({ token: `motion.${group}.${k}`, name: k, value: v.$value, used: used.split(`"motion.${group}.${k}"`).length - 1 }));
export const durations = tokens('duration', T.duration).sort((a, b) => a.value - b.value), easings = tokens('easing', T.easing);

// ── the components' own motions
export const own = own_.flatMap(([id, m]) => Object.entries(m).map(([key, steps]) => ({ component: id, name: human(id), key, what: word(W.MOTIONS, key, 'MOTIONS'), triggers: [...new Set(steps.map(s => s.trigger || 'change'))], reduced: steps.some(s => s.reduced), steps })));

if (missing.length) throw new Error('docs/config-page/words.mjs has nothing on:\n  ' + [...new Set(missing)].join('\n  '));
