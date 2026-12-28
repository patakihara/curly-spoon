// Design checks: the design data checked on its own (not engine behaviour, so not api/invariants.js).
//   checkDesign(specs, hires) → [{ rule, ok, msg }]   specs: resolved design; hires: app/hires as loaded
//   1. a component's option (the component each of its options is drawn as) is registered and interactive.
//   2. a pick (a child fixing an inherited setting) names a declared axis and one of its options.
//   3. no colour, shadow, text size or weight, spacing, corner or timing is written by hand in a component's or a hire's
//      visuals and motions (NOTES decision 127).
//   Pieces named by steps are checked by the rules (api/invariants.js, 17.0).

// what a visual is, by its name: the kinds that must be tokens. Everything else is a size only its component has.
const OWN_SIZE = /(icon|logo|art|thumb|check|chevron|clear|trailing|figure|entry|dot|mark)Size$/i;   // a glyph's, a picture's, a dot's
const EXCEPT = ['focusRingOffset', 'closeOffset'];   // the focus ring's own; a negative nudge of a panel's close button
const KINDS = [
  ['timing', n => /Ms$/.test(n)],
  ['shadow', n => /shadow/i.test(n)],
  ['spacing', n => /gap|pad|margin|inset|gutter|offset/i.test(n) || ['handleTop', 'actionsTop', 'moreEnd', 'popupMinEdge', 'bottom'].includes(n)],
  ['corner', n => /radius|corner/i.test(n)],
  ['text size', n => /Size$/.test(n) && !OWN_SIZE.test(n)],
  ['text weight', n => /Weight$/.test(n)]
];
const COLOUR = /#[0-9a-f]{3,8}\b|\b(rgba?|hsla?|hwb|oklab|oklch|lab|lch|color-mix)\(|\b(white|black)\b/i;
// a written value of that kind: anything but none, 0 or a percentage
const written = (kind, x) => kind === 'shadow' ? x !== 'none' && typeof x !== 'boolean'
  : typeof x === 'number' ? x !== 0 : typeof x === 'string' && /[1-9]/.test(x) && !/^[\d.]+%$/.test(x);

// the plain values inside a visual's value: through cases, branches and lists; tokens and roles are not plain
const plain = v => Array.isArray(v) ? v.flatMap(plain) : !v || typeof v !== 'object' ? [v]
  : 'token' in v || 'role' in v ? [] : 'cases' in v ? Object.values(v.cases).flatMap(plain) : 'if' in v ? [...plain(v.then), ...plain(v.else)] : Object.values(v).flatMap(plain);

function byHand(file, visuals, motion, parent) {
  const out = [], same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  for (const [name, row] of Object.entries(visuals)) for (const [state, v] of Object.entries(row)) {
    if (same(((parent.visuals || {})[name] || {})[state], v)) continue;   // inherited: named where it is written
    const kind = EXCEPT.includes(name) ? null : (KINDS.find(([, is]) => is(name)) || [null])[0];
    for (const x of plain(v)) {
      const what = typeof x === 'string' && COLOUR.test(x) && kind !== 'shadow' ? 'colour' : kind && x !== null && written(kind, x) ? kind : null;
      if (what) out.push(file + ': ' + name + (state === 'default' ? '' : ':' + state) + ' = ' + JSON.stringify(x) + ' (' + what + ')');
    }
  }
  const timed = (v, at, name) => {
    if (!v || typeof v !== 'object') { if (typeof v === 'string' && COLOUR.test(v)) out.push(file + ': motion ' + at + ' = ' + JSON.stringify(v) + ' (colour)'); return; }
    for (const [k, x] of Object.entries(v)) {
      // the logo's bars each beat at their own period: its drawing, not a shared timing
      if (['ms', 'delay', 'each', 'period', 'duration'].includes(k) && !(file.includes('/logo/') && k === 'period')) {
        for (const p of plain(x)) if (written('timing', p)) out.push(file + ': motion ' + name + ' ' + k + ' = ' + JSON.stringify(p) + ' (timing)');
      } else timed(x, at + '.' + k, name);
    }
  };
  for (const [name, steps] of Object.entries(motion)) if (!same((parent.motion || {})[name], steps)) timed(steps, name, name);
  return out;
}

export function checkDesign(specs, hires = []) {
  const out = [], add = (rule, msgs) => out.push({ rule, ok: !msgs.length, msg: msgs.join('\n') });
  const C = specs.components, interactive = (id, k = 0) => k < 9 && !!C[id] && (id === 'interactive' || interactive(C[id].extends, k + 1));
  add('every option component is registered and interactive', Object.entries(C).filter(([, c]) => c.option)
    .filter(([, c]) => !interactive(c.option)).map(([id, c]) => id + '.option ' + c.option + (C[c.option] ? ' is not interactive' : ' is not registered')));
  add('every pick names a setting (variant axis) the component has, and one of its options', Object.entries(C).flatMap(([id, c]) => Object.entries(c.picks || {})
    .filter(([ax, o]) => !(c.variants && c.variants[ax] && c.variants[ax].options.includes(o))).map(([ax, o]) => id + '.picks.' + ax + ' = ' + o)));
  add('no colour, shadow, text size or weight, spacing, corner or timing is written by hand (design/tokens.json)', [
    ...Object.entries(C).flatMap(([id, c]) => {
      const P = C[c.extends] || {}, file = 'design/components/' + id + '/' + id + '.json';
      return [...byHand(file, c.visuals || {}, c.motion || {}, P), ...byHand(file + ' (while loading)', (c.placeholder || {}).visuals || {}, {}, P.placeholder || {})];
    }),
    ...hires.flatMap(h => byHand('app/hires/' + h.name + '/' + h.name + '.json', h.visuals || {}, {}, {}))
  ]);
  return out;
}
