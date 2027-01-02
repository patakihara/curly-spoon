// every node the 58 scenes draw, from a repo folder, as plain data
import { pathToFileURL } from 'node:url';
export async function dump(repo) { const { run } = await import(pathToFileURL(repo + '/docs/draft/scenes.mjs').href), { out, errs, mods } = await run(), all = {};
  for (const [sc, ns] of Object.entries(out)) for (const n of ns) { const keys = o => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [k, [].concat(v || []).map(x => x.key)]).filter(([, v]) => v.length));
    let ev = {}; for (const [e, f] of Object.entries(n.events)) for (const p of [undefined, 1, 'jazz', true]) { let v; try { v = f(p); } catch (x) { v = 'ERR ' + x.message; } ev[e + ':' + p] = v; }
    all[sc + '|' + n.key + '|' + n.hire] = { contract: n.contract, hire: n.hire, props: n.props, slots: keys(n.slots), given: n.given.props, children: keys(n.given.slots), events: ev, shown: n.shown, at: n.at }; }
  return { all, errs, mods }; }
