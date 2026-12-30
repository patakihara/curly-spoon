// runs the app through every scene of platforms/web/examples.js and hands over everything it draws
import { pathToFileURL, fileURLToPath } from 'node:url'; import { readFile } from 'node:fs/promises';
const R=fileURLToPath(new URL('../../',import.meta.url)); export const imp=p=>import(pathToFileURL(R+p).href); export const read=p=>readFile(R+p,'utf8');
const C=await imp('platforms/web/context.js'), E=await imp('platforms/web/examples.js'), K=await imp('core/contracts.js');
export async function run(comp0){
  const mods=await C.loadModules(imp,read); const out={}, errs={};
  const comp=comp0?comp0(mods):mods.comp;
  for(const s of E.scenes){ try{ const r=E.runScene(s.id,{mods,design:mods.design||mods.overrides||{},dark:{matches:false,addEventListener(){}},comp,own:()=>null}); const t=r.host.tree(); const ns=[]; K.walk(t,n=>ns.push(n)); out[s.id]=ns;}catch(e){errs[s.id]=e.stack.split('\n').slice(0,4).join('|');} }
  return {out,errs,mods};
}
