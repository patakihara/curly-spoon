// draft composition.json against today's: does it pick the same component, settings, icon and places for everything drawn?
import {run} from './scenes.mjs'; import {readFileSync} from 'node:fs'; import {lookup,pathOf,envOf,split,pick} from './lookup.mjs';
const comp=JSON.parse(readFileSync(new URL('composition.json',import.meta.url))),named=JSON.parse(readFileSync(new URL('named-components.json',import.meta.url))); const {out,mods}=await run();
const hire=Object.fromEntries(mods.comp.hires.map(h=>[h.name,h])); const icons=split(comp.icons);
const J=o=>JSON.stringify(Object.entries(o||{}).sort()); let n=0,bad=new Map(),ok=0; const defaults={morph:{span:'header'}};
const ats=[]; for(const [sc,ns] of Object.entries(out)) for(const x of ns) if(!x.key.includes('#')) ats.push([x.at,x.hire,sc,x]);
const fillsOf=(cl)=>cl.fill.map(f=>f.pick?f.pick.map(p=>p.rest?'rest':p.name==='tab'?'tabName':p.name||p.kind).join():f.hire?'@'+f.hire:f.from).join();
for(const [at,hn,sc] of ats){ if(at.contract==='button'&&at.within[0]==='navigation'&&envOf(at).layout==='narrow')continue; n++; const h=hire[hn], e=lookup(comp.draws,pathOf(at),envOf(at)); const where=at.contract+' '+(at.name||at.presentation||at.param?.name||'')+(at.layout?'/'+at.layout:'')+' in '+(at.within||[]).join('<')+' page '+at.page;
  if(!e){bad.set(where+' NONE, was '+hn,sc);continue}
  const [c,pk]=named[e.as]||[e.as,null]; const errs=[];
  if(c!==h.hires||J({...defaults[c],...pk})!==J({...defaults[h.hires],...h.picks})) errs.push(e.as+' was '+hn+' = '+h.hires+' '+J(h.picks));
  // icon
  const ic=h.clauses.find(x=>x.prop==='icon'); let mine=e.as==='rowButton'?undefined:icons[at.name==='link'&&at.within[0]==='overlay'?'copyLink':at.name]; if(mine&&mine.otherwise) mine=h.clauses.some(x=>x.cases)?{account:'account',close:'close'}:mine.otherwise; if(Array.isArray(mine)){const m=mine.map(y=>typeof y==='string'?{icon:y}:y).find(y=>!y.when||y.when.layout===envOf(at).layout);mine=m.icon} if(mine&&typeof mine==='object') mine=J(mine);
  const was=ic?(ic.token?ic.token.replace('icon.',''):J(Object.fromEntries(ic.cases.map(k=>[k.equals==='true'?'checked':k.equals,k.token.replace('icon.','')])))):undefined;
  const fc=mods.CP.freeComponent(mods.design.components,c); const shows=fc&&'icon' in fc.props;
  if(['button','destination'].includes(at.contract)&&shows){ if(at.contract==='destination'){ if(mine!==at.name)errs.push('icon') } else if((mine||'')!==(was||'')) errs.push('icon '+mine+' was '+was); }
  // places
  const old=Object.fromEntries(h.clauses.filter(x=>x.fill&&x.fill.some(f=>f.pick||f.hire)).map(x=>[x.slot,fillsOf(x)])), nw=Object.fromEntries(Object.entries(e.place||{}).map(([k,v])=>[k,typeof v==='string'&&v!=='rest'?'@'+v:[].concat(v).join()]));
  if(J(old)!==J(nw)) errs.push('place '+J(nw)+' was '+J(old));
  if(errs.length) bad.set(where+': '+errs.join(' ; '),sc); else ok++; }
console.log(n,'things drawn;',ok,'same;',bad.size,'kinds differ'); for(const [k,v] of bad) console.log(v,'|',k);
