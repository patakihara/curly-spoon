// Does app-config.json, as it is, fit the shape the rules give? BAD=1 plants mistakes.
import { readFileSync, writeFileSync, rmSync } from 'node:fs'; import { spawnSync } from 'node:child_process';
const at = p => new URL(p, import.meta.url), a = JSON.parse(readFileSync('/home/user/curly-spoon/app/app-config.json', 'utf8'));
for (const l of a.layers) { l.label = { text: l.name }; delete l.name; }            // the one field that must be written otherwise
if (process.env.BAD) { delete a.decks[1].page.front.header.title; a.decks[0].page.back.header.items[0].labl = 'x'; a.layers[0].peek.header.items.push({ kind: 'nothing', name: 'a' }); a.navigation.items[0].action = undefined; }
const J = v => JSON.stringify(v, null, 1);
writeFileSync(at('config-check.ts'), `import type { ConfigOf, Those } from './rules'; import type { Things, Page, Layer } from './things';
type Pages = ConfigOf<Those<Page>>; type Layers<L = ConfigOf<Those<Layer>>> = L extends unknown ? Omit<L, 'pages'> & { pages: { base: string; set: Pages[] } } : never;
type NoId<P = Pages> = P extends unknown ? Omit<P, 'id'> & { id?: string } : never;
export const decks: (Omit<ConfigOf<Things['destination']>, 'page'> & { page: Pages })[] = ${J(a.decks)};
export const layers: Layers[] = ${J(a.layers)};
export const pages: Record<string, NoId> = ${J(a.pages)};
export const navigation: ConfigOf<Things['navigation']> = ${J(a.navigation)};
import type { PolicyOf, StateOf } from './rules';
const pol = ${J(a.statePolicies)};
type Has<X> = { [K in keyof X]?: { default: unknown } };
export const back: Record<keyof StateOf<Things['backLayer']>, { default: unknown }> = pol.back;
export const front: Has<PolicyOf<Things['frontLayer']>> = pol.front;
`);
const r = spawnSync('tsc', ['--ignoreConfig', '--noEmit', '--strict', '--skipLibCheck', '--target', 'es2022', '--module', 'esnext', '--moduleResolution', 'bundler', 'config-check.ts'], { cwd: at('.').pathname, encoding: 'utf8' });
const lines = r.stdout.split('\n').filter(l => /error/.test(l)); console.log(lines.length, 'errors'); console.log(r.stdout.slice(0, +process.env.N || 3500)); rmSync(at('config-check.ts'));
