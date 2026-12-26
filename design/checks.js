// Design checks: the design data checked on its own (not engine behaviour, so not api/invariants.js).
//   checkDesign(specs) → [{ rule, ok, msg }]
//   1. a component's option (the component each of its options is drawn as) is registered and interactive.
//   2. a pick (a child fixing an inherited setting) names a declared axis and one of its options.
//   Pieces named by steps are checked by the rules (api/invariants.js, 17.0).

export function checkDesign(specs) {
  const out = [], add = (rule, msgs) => out.push({ rule, ok: !msgs.length, msg: msgs.join('\n') });
  const C = specs.components, interactive = (id, k = 0) => k < 9 && !!C[id] && (id === 'interactive' || interactive(C[id].extends, k + 1));
  add('every option component is registered and interactive', Object.entries(C).filter(([, c]) => c.option)
    .filter(([, c]) => !interactive(c.option)).map(([id, c]) => id + '.option ' + c.option + (C[c.option] ? ' is not interactive' : ' is not registered')));
  add('every pick names a setting (variant axis) the component has, and one of its options', Object.entries(C).flatMap(([id, c]) => Object.entries(c.picks || {})
    .filter(([ax, o]) => !(c.variants && c.variants[ax] && c.variants[ax].options.includes(o))).map(([ax, o]) => id + '.picks.' + ax + ' = ' + o)));
  return out;
}
