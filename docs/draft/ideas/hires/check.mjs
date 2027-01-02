// hires.json against today's composition: the same component, settings, places and wiring for everything the app draws?
import {nodes,sig,hire,places,mods} from './nodes.mjs'; import {lookup,childOf,childFields,J} from './lookup.mjs'; import {SCHEMAS} from '/home/user/curly-spoon/api/contracts.js'; import {readFileSync} from 'node:fs';
const named=JSON.parse(readFileSync('/home/user/curly-spoon/docs/draft/named-components.json'));
const S=o=>JSON.stringify(Object.entries(o||{}).sort()), def={morph:{span:'header'}};
const mySig=u=>{const [c,p]=named[u]||[u,null], q={...def[c],...p}; return c+(Object.keys(q).length?' '+S(q):'');};
export const pageId=n=>{const x=n.entity.state||{}, c=(n.entity.config||x.config||{}); return x.template||c.template||c.id||n.at.page;};
const intents=c=>{const s=SCHEMAS[c]; return [...(s.contract?.intents||[]),...(s.extends?intents(s.extends):[])]};
const ren={followed:'follow'};
// a tree's places and wiring, written as today's clauses are
export function wires(t,contract){ const f=childFields(contract), pl={}, w={};
  for(const [k0,v] of Object.entries(t)){ const k=ren[k0]||k0; if(childFields(contract)[k0]&&!Array.isArray(v)||k0==='contract'||k0==='bareComponent') continue;
    if(Array.isArray(v)){ if(v.length&&v.every(x=>x in f)) w['slot '+k]=v.join(); else pl[k]=v.join(); continue; }
    if(typeof v==='object'&&v.bareComponent||(typeof v==='string'&&J[v]&&!intents(contract).includes(v))){ const u=typeof v==='string'?J[v]:v; pl[k]='@'+mySig(u.bareComponent); continue; }
    if(k0 in f) continue;
    if(typeof v==='string') w[(v[0]==='$'?'prop ':'event ')+k]=v.replace('$','');
    else if(v.words) w['prop '+k]='"'+v.words; else if(v.first) w['prop '+k]=v.first.slice(1)+' or "'+v.else; else if(v.send) w['event '+k]=v.send+(v.apply?'!':''); }
  for(const k of Object.keys(w)) if(k.startsWith('prop ')&&w[k]===k.slice(5)||k.startsWith('slot ')&&w[k]===k.slice(5)) delete w[k];
  return {pl,w}; }
export function was(h){ const pl={}, w={}; for(const [k,v] of Object.entries(places(h))) pl[k]=v[0]==='@'?'@'+sig(hire[v.slice(1)]):v;
  for(const c of h.clauses){ if(c.token||c.cases&&c.prop==='trailing'||c.prop==='icon') continue;
    if(c.fill){ if(!c.fill.some(f=>f.pick||f.hire)) w['slot '+c.slot]=c.fill.map(f=>f.from).join(); continue; }
    if(c.event) w['event '+c.event]=c.send+(c.apply?'!':''); else w['prop '+c.prop]=c.orText?c.from+' or "'+c.orText:c.text?'"'+c.text:c.from; }
  for(const k of Object.keys(w)) if(k.startsWith('prop ')&&w[k]===k.slice(5)||k.startsWith('slot ')&&w[k]===k.slice(5)) delete w[k];
  return {pl,w}; }
export function check(ns,quiet){ const memo=new Map(), bad=new Map(); let n=0,ok=0; const from={parent:0,default:0}, usedHires=new Set();
  const treeOf=x=>{ const key=x.n; if(memo.has(key)) return memo.get(key); let r;
    if(!x.p) r=lookup(null,null,childOf(x.n,pageId)); else { const px=ns.byNode.get(x.p); const pt=treeOf(px); const log=[]; r=lookup(pt.tree,x.slot,childOf(x.n,pageId),log); r.log=log; log.forEach(l=>usedHires.add(l)); }
    memo.set(key,r); return r; };
  for(const x of ns){ if(x.n.key.includes('#')) continue; if(x.at.contract==='button'&&x.at.within[0]==='navigation'&&x.at.env.layout==='compact') continue;
    n++; const e=[]; let r; try{ r=treeOf(x); }catch(er){ bad.set(x.at.contract+' '+er.message,x.sc); continue; }
    from[r.from]++; const a=mySig(r.tree.bareComponent), b=sig(x.hire); if(a!==b) e.push(a+' was '+b+' ('+x.hn+')');
    else { const m=wires(r.tree,x.at.contract), o=was(x.hire); if(S(m.pl)!==S(o.pl)) e.push('places '+S(m.pl)+' was '+S(o.pl)); if(S(m.w)!==S(o.w)) e.push('wiring '+S(m.w)+' was '+S(o.w)); }
    if(e.length) bad.set(x.at.contract+'·'+(x.at.name||x.at.presentation||x.at.state||x.at.param?.type||'')+' in '+x.slot+' of '+x.p?.hire+' page '+x.at.page+': '+e.join('; '),x.sc); else ok++; }
  if(!quiet){ console.log(n,'things drawn ·',ok,'the same ·',bad.size,'kinds differ · decided by the parent',from.parent,'by default',from.default); for(const [k,v] of bad) console.log(' ',v,'|',k); }
  return {bad,treeOf,usedHires,n,ok}; }
nodes.byNode=new Map(nodes.map(x=>[x.n,x]));
export {nodes};
if(process.argv[1].endsWith('check.mjs')){ const r=check(nodes); console.log('hires nothing drawn uses:',Object.keys(J).filter(h=>h!=='defaults'&&!r.usedHires.has(h)).join(' ')); }
