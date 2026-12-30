// Writes a data file the short way: whatever fits on a line of 120 stands on one line, and what doesn't is opened up.
//   node tools/format-data.mjs <file.json>…
import fs from 'node:fs';
const WIDTH = 120;
const flat = x => Array.isArray(x) ? (x.length ? '[' + x.map(flat).join(', ') + ']' : '[]')
  : x && typeof x === 'object' ? (Object.keys(x).length ? '{ ' + Object.entries(x).map(([k, v]) => JSON.stringify(k) + ': ' + flat(v)).join(', ') + ' }' : '{}')
  : JSON.stringify(x);
export function format(x, indent = '', before = 0) {
  const one = flat(x);
  if (!x || typeof x !== 'object' || indent.length + before + one.length + 1 <= WIDTH) return one;
  const inner = indent + '  ', list = Array.isArray(x);
  const lines = list ? x.map(v => inner + format(v, inner)) : Object.entries(x).map(([k, v]) => { const key = JSON.stringify(k) + ': '; return inner + key + format(v, inner, key.length); });
  return (list ? '[' : '{') + '\n' + lines.join(',\n') + '\n' + indent + (list ? ']' : '}');
}
for (const f of process.argv.slice(2)) {
  const x = JSON.parse(fs.readFileSync(f, 'utf8'));
  fs.writeFileSync(f, format(x) + '\n');
  console.log(f + ': ' + format(x).split('\n').length + ' lines');
}
