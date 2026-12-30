// Backdrop Nav — THE CONFIG, WRITTEN OUT (18.0)
// Pure. What is the same in many places stands once in app-config.json, and the places leave it out or name it. writtenOut puts it
// back everywhere, so that nothing later asks which it was:
//   - a shared button ({ kind: 'shared', name }): buttons' one, with what the place says of its own (or a list of them: all of it);
//   - a state policy a page leaves out: statePolicies' one; and a policy's reactions, where it has none;
//   - a message ({ message, button }): closes the one there and opens the new one, with buttons.dismiss unless it brings a button.
// The app is loaded through it (app/load-app.js). createModel takes its config through filledConfig, which does that and also puts
// the buttons in that a config object may say itself (contracts.js SHARED_BUTTONS). Done twice, both change nothing.

import { SHARED_BUTTONS } from '../api/contracts.js';

const isObject = o => !!o && typeof o === 'object' && !Array.isArray(o);
const fill = (schema, o, buttons) => ({ ...o, ...Object.fromEntries(Object.entries(SHARED_BUTTONS[schema]).map(([field, name]) => [field, o[field] ?? buttons[name]])) });
const map = (o, f) => o && Object.fromEntries(Object.entries(o).map(([k, v]) => [k, f(v)]));
// the parts of o that are there, each through its function
const through = (o, fs) => ({ ...o, ...Object.fromEntries(Object.entries(fs).filter(([k]) => o[k]).map(([k, f]) => [k, f(o[k])])) });
// every page of a config, through f
const pagesThrough = (config, f) => through(config, {
  decks: ds => ds.map(d => through(d, { page: f })),
  pages: ps => map(ps, f),
  layers: ls => ls.map(L => through(L, { pages: ps => through(ps, { set: set => set.map(f) }) })),
  session: s => through(s, { gates: gs => gs.map(g => through(g, { page: f })) }),
});

const TOAST = 'toast', closeToast = { nav: { type: 'closeOverlay', id: TOAST } };
export function writtenOut(config) {
  const B = config.buttons || {}, P = config.statePolicies || {}, T = config.messages || {};
  const list = a => a === undefined ? [] : [].concat(a);
  // a message, as the actions it stands for
  const said = ({ message, button }) => {
    const b = out(button || { kind: 'shared', name: 'dismiss' });
    return [closeToast, { nav: { type: 'openOverlay', overlay: { id: TOAST, kind: 'snackbar', texts: { text: message }, blocking: false, timeoutMs: button ? T.withButtonMs : T.ms, action: button ? { ...b, action: [closeToast, ...list(b.action)] } : b } } }];
  };
  const out = x => {
    if (Array.isArray(x)) return x.flatMap(v => isObject(v) && ('message' in v || v.kind === 'shared') ? out(v) : [out(v)]);
    if (!isObject(x)) return x;
    if ('message' in x) return said(x);
    if (x.kind === 'shared') { const { kind, name, ...own } = x, b = out(B[name]); return Array.isArray(b) ? b : { ...b, ...map(own, out) }; }
    return map(x, out);
  };
  const finds = h => ((h || {}).items || []).some(i => i.kind === 'find');
  const policies = p => {   // a page's, each part it leaves out taken from the shared ones
    const own = p.statePolicy || {}, find = h => finds(h) ? { find: P.find } : {};
    return { ...p, statePolicy: p.kind === 'backdrop'
      ? { ...own, back: { ...P.back, ...own.back }, front: { ...P.front, ...find(p.front.header), ...own.front } }
      : { ...P.appBar, ...find(p.header), ...own } };
  };
  const whole = o => !isObject(o) ? o : 'default' in o ? { ...o, reactions: o.reactions || [] } : map(o, whole);
  const { statePolicies, messages, ...rest } = config, c = pagesThrough({ ...map(rest, out), statePolicies, messages }, policies);
  const settled = o => through(o, { statePolicy: whole }), stack = o => ({ ...o, statePolicy: { stack: { reactions: [] }, ...o.statePolicy } });
  return through(pagesThrough(c, settled), { decks: ds => ds.map(d => settled(stack(d))), layers: ls => ls.map(L => settled(stack(L))), navigation: settled });
}

export function filledRows(rows, buttons) {
  const more = m => fill('paramControlMore', through(m, { rows: r => filledRows(r, buttons) }), buttons);
  return rows.map(r => fill('paramControlRow', { ...r, controls: r.controls.map(x => fill('paramControl', through(x, { more }), buttons)) }, buttons));
}

export function filledConfig(written) {
  const config = writtenOut(written), B = config.buttons, rows = r => filledRows(r, B);
  const header = h => through(h, { items: l => l.map(i => i.kind === 'find' ? fill('find', i, B) : i) }), content = c => fill('content', c, B);
  const page = p => p.kind === 'backdrop'
    ? through(p, {
      back: b => through(b, { header, controls: rows, panel: rows }),
      front: f => through(f, { header: h => fill('frontHeader', header(h), B), content }),
    })
    : through(p, {
      header, content, controls: rows,
      sheet: s => through(s, { paramControl: x => rows([{ controls: [x] }])[0].controls[0], content }),
    });
  return through(pagesThrough(config, page), { layers: ls => ls.map(L => through(L, { peek: k => through(k, { header }) })) });
}
