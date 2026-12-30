// Backdrop Nav — SHARED BUTTONS (18.0)
// Pure. A config object that has a shared button may say its own (contracts.js SHARED_BUTTONS); where it is left out,
// app-config.json's buttons one is put in. createModel takes its config through here, so nothing later asks which it was.

import { SHARED_BUTTONS } from '../api/contracts.js';

const fill = (schema, o, buttons) => ({ ...o, ...Object.fromEntries(Object.entries(SHARED_BUTTONS[schema]).map(([field, name]) => [field, o[field] ?? buttons[name]])) });
const map = (o, f) => o && Object.fromEntries(Object.entries(o).map(([k, v]) => [k, f(v)]));
// the parts of o that are there, each through its function
const through = (o, fs) => ({ ...o, ...Object.fromEntries(Object.entries(fs).filter(([k]) => o[k]).map(([k, f]) => [k, f(o[k])])) });

export function filledRows(rows, buttons) {
  const more = m => fill('paramControlMore', through(m, { rows: r => filledRows(r, buttons) }), buttons);
  return rows.map(r => fill('paramControlRow', { ...r, controls: r.controls.map(x => fill('paramControl', through(x, { more }), buttons)) }, buttons));
}

export function filledConfig(config) {
  const B = config.buttons, rows = r => filledRows(r, B);
  // a shared item: the app-config.json one, with what the header says of its own
  const shared = ({ kind, name, ...own }) => ({ ...B[name], ...own });
  const items = list => list.map(i => i.kind === 'shared' ? shared(i) : i).map(i => i.kind === 'find' ? fill('find', i, B) : i);
  const header = h => through(h, { items }), content = c => fill('content', c, B);
  const page = p => p.kind === 'backdrop'
    ? through(p, {
      back: b => through(b, { header, controls: rows, panel: rows }),
      front: f => through(f, { header: h => fill('frontHeader', header(h), B), content }),
    })
    : through(p, {
      header, content, controls: rows,
      sheet: s => through(s, { paramControl: x => rows([{ controls: [x] }])[0].controls[0], content }),
    });
  return through(config, {
    decks: ds => ds.map(d => through(d, { page })),
    pages: ps => map(ps, page),
    layers: ls => ls.map(L => ({
      ...through(L, { pages: ps => through(ps, { set: set => set.map(page) }), peek: k => through(k, { header }) }),
    })),
    session: s => through(s, { gates: gs => gs.map(g => through(g, { page })) }),
  });
}
