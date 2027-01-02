// One drawing: things → composition → pieces → page, each timed.
import { objects as things } from './objects.js'; import { composer } from './compose.js'; import { setTrees, setting, component, show, listen, missing, count } from './pieces.js';
const json = f => fetch('./_lib/' + f).then(r => r.json());
let files = null, heard = null; export const last = {};
export async function load() { const [c, t, d] = await Promise.all(['app-components.json', 'component-trees.json', 'design-changes.json'].map(json)); files = { c, t, d }; setTrees(t); }
export function draw(stage, tree, h, dir, scheme) {
  const t0 = performance.now(), app = things(tree, h), t1 = performance.now();
  setting({ mirrored: h.specs.components.symbol ? h.P.resolveVisuals(h.specs, 'symbol', 'enabled', {}).mirrored || [] : [], image: h.S.imageCss });
  const C = composer(h, files.c, files.d, files.t), top = C.of(app), t2 = performance.now();
  const v = component(top, { nth: 0, last: true, parent: 'stack' }); v.s.position = 'absolute'; v.s.inset = '0'; v.s['color-scheme'] = scheme; v.attrs.dir = dir; const t3 = performance.now();
  count.made = count.changed = 0; show(stage, v); const t4 = performance.now(); void stage.offsetHeight; stage.getBoundingClientRect();
  if (heard !== stage) { heard = stage; listen(stage, a => h.runAction(a)); }
  Object.assign(last, { things: t1 - t0, compose: t2 - t1, trees: t3 - t2, page: t4 - t3, layout: performance.now() - t4, ...count });
  // what core says can be seen and the composition gave no place
  const left = []; const look = (t, s) => { if (!t.shown) return; if (!C.found.has(t.key)) left.push(s + ' ' + t.contract + ' ' + t.name); Object.entries(t.children).forEach(([k, l]) => l.forEach(x => look(x, k))); }; look(app, ''); last.left = [...new Set(left)]; last.noTree = [...missing];
  // the one thing measured for core: how tall the panel would be
  const el = stage.querySelector('[data-reports=panel]'), back = tree.given.slots.deck && [].concat(tree.given.slots.deck)[0].given.slots.back;
  if (el && back) h.measure([].concat(back)[0], 'panel', el.firstElementChild.offsetHeight);
  return h.changed;
}
