// every node the 58 scenes draw, with its parent, the contract slot it sits in, and what today's composition hires for it
import {run} from '/home/user/curly-spoon/docs/draft/scenes.mjs';
const {out,mods}=await run();
if(process.env.MORE) Object.assign(out,(await import('./more.mjs')).more(mods)); const hire=Object.fromEntries(mods.comp.hires.map(h=>[h.name,h]));
export {mods,hire};
const fills=cl=>cl.fill.map(f=>f.pick?f.pick.map(p=>p.rest?'rest':p.name||p.kind).join():f.hire?'@'+f.hire:f.from).join();
const defaults={morph:{span:'header'}};
export const places=h=>Object.fromEntries(h.clauses.filter(x=>x.fill&&x.fill.some(f=>f.pick||f.hire)).map(x=>[x.slot,fills(x)]));
const J=o=>JSON.stringify(Object.entries(o||{}).sort());
export const sig=h=>h.hires+(Object.keys({...defaults[h.hires],...h.picks}).length?' '+J({...defaults[h.hires],...h.picks}):'');   // component and settings, icon aside
export const nodes=[];
for(const [sc,ns] of Object.entries(out)){ const parent=new Map();
  for(const n of ns) for(const src of [n.given.slots,n.slots||{}]) for(const [slot,v] of Object.entries(src)) for(const k of [v].flat()) if(k&&k.contract&&!parent.has(k)) parent.set(k,{p:n,slot});
  const seen=new Set(); for(const n of ns){ if(seen.has(n))continue; seen.add(n); nodes.push({sc,n,at:n.at,hire:hire[n.hire],hn:n.hire,p:parent.get(n)?.p||null,slot:parent.get(n)?.slot||null}); } }
