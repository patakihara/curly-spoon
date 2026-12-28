// load a repo dir the way Invariants.dc.html does
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
export async function loadRepo(dir) {
  const imp = p => import(pathToFileURL(dir + '/' + p).href);
  const read = p => readFile(dir + '/' + p, 'utf8');
  const json = async p => JSON.parse(await read(p));
  const [M, SM, Pl, Pr, Ix, App, DL, compose, CR, CT, contracts, checks] = await Promise.all(['core/navigation.js', 'app/fake-backend.js', 'core/player.js', 'core/layout.js', 'core/interaction.js', 'app/load-app.js', 'design/load.js', 'core/compose.js', 'api/composition-rules.js', 'api/contracts.js', 'core/contracts.js', 'design/checks.js'].map(imp));
  const app = await App.loadApp(read);
  const composition = await App.loadComposition(read);
  const specs = await DL.loadDesign(p => read('design/' + p));
  return { dir, imp, read, json, M, SM, Pl, Pr, Ix, App, app, composition, specs, compose, CR, CT, contracts, checks };
}
