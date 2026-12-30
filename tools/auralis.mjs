// The version of Auralis this app is built against: app/auralis/version.json, and its API beside it (openapi.json, Auralis's own file).
// node tools/auralis.mjs           is there a newer release of Auralis, and what of its API changes for us?
// node tools/auralis.mjs <ref>     move to that release (a tag, v0.21.0), or to a commit or branch; then run the rules
// The tag is the version: the API file on Auralis's branch main says 0.0.0 on purpose. Releases are numbered by hand, with no promise about what breaks
// checkAuralis(R, app, backend) → [{ name, ok, error, skipped }], for rules.mjs
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
const ROOT = fileURLToPath(new URL('..', import.meta.url)), DIR = ROOT + 'app/auralis/', API = 'schema/generated/openapi.json';
const sha = s => createHash('sha256').update(s).digest('hex');
const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26 }).trim();

// ── a value against one of the API's schemas: where it is wrong, in words ──
export function wrong(api, s, v, at = '') {
  if (s.$ref) return wrong(api, api.components.schemas[s.$ref.split('/').pop()], v, at);
  const out = [], say = m => out.push((at || 'the answer') + ' ' + m), of = v === null ? 'null' : Array.isArray(v) ? 'array' : Number.isInteger(v) ? 'integer' : typeof v;
  if (s.allOf) s.allOf.forEach(x => out.push(...wrong(api, x, v, at)));
  for (const k of ['anyOf', 'oneOf']) if (s[k] && s[k].every(x => wrong(api, x, v, at).length)) say('fits none of its shapes');
  const types = s.type && [].concat(s.type);
  if (types && !types.includes(of) && !(of === 'integer' && types.includes('number'))) { say('is ' + of + ', not ' + types.join(' or ')); return out; }
  if (v === null) return out;
  if (s.enum && !s.enum.includes(v)) say('is ' + v + ', not one of ' + s.enum.join(', '));
  if (s.pattern && of === 'string' && !new RegExp(s.pattern).test(v)) say('is ' + v + ', not ' + s.pattern);
  if (typeof v === 'number') { if (v < s.minimum) say('is under ' + s.minimum); if (v > s.maximum) say('is over ' + s.maximum); }
  if (of === 'array') { if (v.length > s.maxItems) say('holds more than ' + s.maxItems); if (s.items) v.forEach((x, i) => out.push(...wrong(api, s.items, x, at + '[' + i + ']'))); }
  if (of === 'object' && s.properties) {
    (s.required || []).filter(k => !(k in v)).forEach(k => say('has no ' + k));
    Object.keys(v).forEach(k => s.properties[k] ? out.push(...wrong(api, s.properties[k], v[k], (at && at + '.') + k)) : say('has ' + k + ', which Auralis does not give'));
  }
  return out;
}
const schemaOf = op => op.responses['200'].content['application/json'].schema;
const pathOf = (api, path) => Object.keys(api.paths).find(p => new RegExp('^' + p.replace(/\{\w+\}/g, '[^/]+') + '$').test(path));

export function checkAuralis(app, backend, { ROWS, NOT_DRAWN }, api = JSON.parse(readFileSync(DIR + 'openapi.json', 'utf8'))) {
  const pin = JSON.parse(readFileSync(DIR + 'version.json', 'utf8')), out = [];
  const rule = (name, errors) => out.push({ name, ok: !errors.length, error: errors.slice(0, 4).join('; ') });
  rule('the API is the pinned version’s own', sha(readFileSync(DIR + 'openapi.json')) === pin.sha256 ? [] : ['openapi.json was changed by hand: run tools/auralis.mjs ' + pin.commit]);
  const mine = [], other = [];
  Object.entries(app.dataHandshakes).forEach(([id, h]) => (([].concat(h.path).every(p => p.startsWith('/api/'))) ? mine : other).push([id, h]));
  for (const [id, h] of mine) {
    const errors = [], takes = new Set();
    for (const path of [].concat(h.path)) {
      const p = pathOf(api, path), op = p && api.paths[p].get;
      if (!op) { errors.push('Auralis has no ' + path); continue; }
      (op.parameters || []).forEach(x => takes.add(x.name));
      const a = backend.auralis(path, {});
      errors.push(...(a === undefined ? ['the fake backend does not answer ' + path] : wrong(api, schemaOf(op), a).map(e => path + ': ' + e)));
    }
    Object.keys(h.asks || {}).filter(k => !takes.has(k)).forEach(k => errors.push('Auralis does not take ' + k));
    rule(id + ' is what Auralis gives', errors);
  }
  const rows = api.components.schemas.HomeRowId.enum, known = [...Object.keys(ROWS), ...Object.keys(NOT_DRAWN)];
  rule('every row of Auralis’s Home is drawn, or said not to be', [...rows.filter(r => !known.includes(r)).map(r => r + ' is new'), ...known.filter(r => !rows.includes(r)).map(r => r + ' is gone')]);
  if (other.length) out.push({ name: 'the other data handshakes', ok: true, skipped: true, error: 'not matched to Auralis yet: ' + other.map(x => x[0]).join(', ') });
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const ref = process.argv[2], pin = (() => { try { return JSON.parse(readFileSync(DIR + 'version.json', 'utf8')); } catch (e) { return null; } })();
  const newest = git('ls-remote', '--tags', '--refs', '--sort=-v:refname', 'origin', 'v*').split('\n').map(l => l.split('refs/tags/')[1]).find(t => /^v\d+\.\d+\.\d+$/.test(t));
  git('fetch', '-q', 'origin', ref || 'refs/tags/' + newest);
  const commit = git('rev-parse', 'FETCH_HEAD^{commit}'), text = git('show', commit + ':' + API) + '\n', now = JSON.parse(text);
  if (ref) {
    const release = (git('ls-remote', '--tags', '--sort=-v:refname', 'origin', 'v*').split('\n').find(l => l.startsWith(commit)) || '').split('refs/tags/')[1];
    writeFileSync(DIR + 'openapi.json', text);
    writeFileSync(DIR + 'version.json', JSON.stringify({ repository: 'patakihara/curly-spoon', branch: 'main', commit, date: git('show', '-s', '--format=%cs', commit), release: release ? release.replace('^{}', '') : null, sha256: sha(text) }, null, 2) + '\n');
    console.log('Auralis is now ' + (release ? release.replace('^{}', '') : commit.slice(0, 7)) + '. Run: node tools/rules.mjs .');
  } else {
    const old = JSON.parse(readFileSync(DIR + 'openapi.json', 'utf8')), app = JSON.parse(readFileSync(ROOT + 'app/app-config.json', 'utf8'));
    console.log('pinned ' + (pin.release || pin.commit.slice(0, 7)) + ' · newest ' + newest + (sha(text) === pin.sha256 ? ' · the API is the same' : ' · the API has changed'));
    const used = [...new Set(Object.values(app.dataHandshakes).flatMap(h => [].concat(h.path)).filter(p => p.startsWith('/api/')))];
    // an answer of ours, with everything it is made of
    const whole = (api, path) => { const p = pathOf(api, path); if (!p) return 'gone'; const seen = {}, walk = n => { if (seen[n]) return; seen[n] = api.components.schemas[n]; (JSON.stringify(seen[n]).match(/schemas\/\w+/g) || []).forEach(m => walk(m.slice(8))); };
      const op = api.paths[p].get; (JSON.stringify([op.parameters, schemaOf(op)]).match(/schemas\/\w+/g) || []).forEach(m => walk(m.slice(8))); return JSON.stringify([op.parameters, schemaOf(op), seen]); };
    const changed = used.filter(p => whole(old, p) !== whole(now, p));
    console.log(changed.length ? 'what we use that changed: ' + changed.join(', ') : 'nothing we use has changed');
  }
}
