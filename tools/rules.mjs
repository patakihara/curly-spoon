// node rules.mjs <repoDir>: runInvariants + runCompositionRules + checkDesign, with counts
import { resolve } from 'node:path';
import { loadRepo } from './load.mjs';
import { checkAuralis } from './auralis.mjs';
const dir = resolve(process.argv[2]);
const R = await loadRepo(dir);
const { M, SM, Pl, Pr, Ix, app, composition, specs, compose, CR, CT, contracts, checks, json, imp } = R;
const I = await imp('api/invariants.js');
const S = SM.bind(app);
const platforms = [await json('platforms/web.json')];
const designTexts = Object.fromEntries(await Promise.all(app.locales.supported.map(async L => [L.id, await json('design/texts/' + L.id + '.json')])));
const raw = {}; for (const id of Object.keys(specs.components)) { try { raw[id] = await json('design/components/' + id + '/' + id + '.json'); } catch (e) {} }
const tokens = await json('design/tokens.json');
const defs = CT.SCHEMAS || CT.CONTRACTS;
const inv = I.runInvariants(M.createModel, { ...S.fixtures, createPlayer: Pl.createPlayer, layout: Pr, interaction: Ix, formatMessage: M.formatMessage, specs, platforms, compose, composition, contracts, contractDefs: defs });
const comp = CR.runCompositionRules({ contracts: defs, unions: CT.UNIONS, config: app, composition, components: raw, tokens, designTexts });
const des = checks.checkDesign(specs, composition.hires).map(x => ({ name: x.rule, ok: x.ok, error: x.msg }));
let gen;
try { const G = await imp('api/gen-contracts.js'); gen = (G.schemasInSync || G.contractsDtsInSync)(await R.read('api/api.d.ts')); } catch (e) { gen = e.message; }
const aur = checkAuralis(app, S, await imp('app/auralis/browse.js'));
for (const [label, list] of [['invariants', inv], ['composition', comp], ['design', des], ['auralis', aur]]) {
  const skipped = list.filter(r => r.skipped), fail = list.filter(r => !r.ok);
  console.log(label + ': ' + (list.length - skipped.length - fail.length) + ' pass · ' + skipped.length + ' skipped · ' + fail.length + ' fail');
  for (const r of fail) console.log('  FAIL ' + r.name + ' — ' + r.error);
  for (const r of skipped) console.log('  SKIP ' + r.name + ' — ' + r.error);
}
console.log('generated api.d.ts in sync:', gen);
