// question 1: does (parent's hire, slot, what the child itself is) always decide the child's hire?
import {nodes,sig,places} from './nodes.mjs';
const J=JSON.stringify; const real=nodes.filter(x=>!x.n.key.includes('#')&&!(x.at.contract==='button'&&x.at.within[0]==='navigation'&&x.at.env.layout==='compact'));
// what the child itself is, page id of a page only
const pageId=n=>n.n.entity?.config?.template||n.n.entity?.state?.template||n.n.page||'';
export const self=x=>{const a=x.at; return [a.contract,a.name,a.presentation,a.layout,a.state,a.overlay,a.param&&[a.param.name,a.param.type,!!a.param.axis,!!a.param.options&&a.param.type==='text'].join('/')].map(v=>v??'').join('·')};
const val=x=>sig(x.hire)+' '+J(places(x.hire));
for(const [what,key] of [['parent, slot, child',x=>[x.p?.hire,x.slot,self(x)].join(' | ')],['+ width',x=>[x.p?.hire,x.slot,self(x),x.at.env.layout].join(' | ')],['child alone',x=>self(x)+x.at.env.layout]]){
  const m=new Map(); for(const x of real){const k=key(x); if(!m.has(k))m.set(k,new Map()); const v=val(x); m.get(k).set(v,(m.get(k).get(v)||new Set()).add((x.at.page||x.n.page)+'<'+(x.p?.at.within||[]).slice(0,2).join('<')))}
  const bad=[...m].filter(([,v])=>v.size>1); console.log('\n##',what,':',real.length,'nodes',m.size,'cases',bad.length,'undecided');
  if(what!=='child alone') for(const [k,v] of bad) console.log(k,'\n   ',[...v].map(([a,b])=>a.slice(0,110)+'  <= '+[...b].slice(0,4).join(', ')).join('\n    ')); }
