/**
 * The server's layers, the top one first: a file imports only from its own folder and from the layers
 * below its own, so each rule has one place and no two folders lean on each other. Folders on one line
 * do not import each other. A new folder is placed here before anything can import it.
 *
 * Tests are left out, as they read recordings through `server/record`. So is what is run by hand: every
 * `main.ts` is an entry, at the top wherever it lies.
 */
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const LAYERS = [
  ['main', 'history'],
  ['server'],
  ['app'],
  ['routes', 'failures', 'oldWords', 'retiredWorker'],
  ['recommend'],
  ['home', 'search', 'playback'],
  ['queues'],
  ['lists'],
  ['listening'],
  ['runs'],
  ['requests'],
  ['youtube'],
  ['streaming'],
  ['catalogues'],
  ['library', 'chapters', 'lyrics'],
  ['upstream'],
  ['libraryIndex'],
  ['covers'],
  ['services'],
  ['config'],
  ['auth'],
  ['store'],
  ['stubs'],
  ['adapters'],
  ['audioFiles'],
  ['text', 'crypto', 'jobs', 'route', 'secretFile'],
];

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '../../server/src');

const placeOf = new Map(LAYERS.flatMap((layer, at) => layer.map((name) => [name, at])));

/** The folder a file is in, or its own name at the top of `src`; null outside it. */
function folderOf(path) {
  const within = relative(SRC, path);
  if (within.startsWith('..')) return null;
  return within.split('/')[0].replace(/\.[jt]s$/, '');
}

/** Why `from` may not import `to`, both absolute; null when it may. */
export function refusal(from, to) {
  const [mine, theirs] = [folderOf(from), folderOf(to)];
  if (theirs === null) return `server/src imports nothing from beside it (${relative(SRC, to)}).`;
  if (mine === theirs) return null;
  const isEntry = /\/main\.ts$/.test(from);
  for (const name of isEntry ? [theirs] : [mine, theirs])
    if (!placeOf.has(name)) return `${name} is in no layer: place it in scripts/lint/layers.mjs.`;
  if (isEntry || placeOf.get(theirs) > placeOf.get(mine)) return null;
  return `${mine} is not above ${theirs} in the server's layers (scripts/lint/layers.mjs).`;
}

export const layers = {
  meta: { type: 'problem', schema: [], docs: { description: "Keeps the server's layers" } },
  create(context) {
    const check = (source) => {
      if (typeof source?.value !== 'string' || !source.value.startsWith('.')) return;
      const message = refusal(context.filename, resolve(dirname(context.filename), source.value));
      if (message !== null) context.report({ node: source, message });
    };
    return {
      ImportDeclaration: (node) => check(node.source),
      ExportNamedDeclaration: (node) => check(node.source),
      ExportAllDeclaration: (node) => check(node.source),
      ImportExpression: (node) => check(node.source),
      TSImportType: (node) => check(node.argument?.literal ?? node.source),
    };
  },
};
