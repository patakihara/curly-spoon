// the three forms side by side: repeats, and how much one reads to answer "what draws this here?"
import {nodes,check} from './check.mjs'; import {sig,mods} from './nodes.mjs'; import {J,childFields} from './lookup.mjs'; import {readFileSync} from 'node:fs';
import {lookup as nested,pathOf,envOf} from '/home/user/curly-spoon/docs/draft/lookup.mjs';
const comp=JSON.parse(readFileSync('/home/user/curly-spoon/docs/draft/composition.json')), named=JSON.parse(readFileSync('/home/user/curly-spoon/docs/draft/named-components.json'));
const r=check(nodes,true); const avg=a=>(a.reduce((x,y)=>x+y,0)/a.length).toFixed(1), max=a=>Math.max(...a), med=a=>[...a].sort((x,y)=>x-y)[a.length>>1];
const cases=new Map(); for(const x of nodes){ if(x.n.key.includes('#')||x.at.contract==='button'&&x.at.within[0]==='navigation'&&x.at.env.layout==='compact') continue; const k=JSON.stringify([x.at,x.hn,x.p?.hire,x.slot]); if(!cases.has(k)) cases.set(k,x); }
const C=[...cases.values()]; console.log(C.length,'different cases');
// per contract: the entries read, going up only while the parent was itself chosen by its own parent
const up=x=>{ let n=0; for(let y=x;y;y=nodes.byNode.get(y.p)){ n++; const t=r.treeOf(y); if(t.from==='default'){ n+=(y.p?1:0); if(y!==x) break; } if(!y.p) break; } return n; };
const a=C.map(up);
// nested: every scope around the thing is searched, innermost first, until one names it; each of the things around may have opened some
const b=[]; let wrong=0; const bad=new Set(); for(const x of C){ const path=pathOf(x.at); let e=null; try{e=nested(comp.draws,path,envOf(x.at));}catch{} const nm=e&&(named[e.as]||[e.as]); if(!e||nm[0]!==x.hire.hires){wrong++; bad.add(x.at.contract+' '+(x.at.name||x.at.param?.name||x.at.presentation||'')+' page '+x.at.page+' → '+(e&&e.as)+', today '+x.hn);} b.push(1+path.length); }
// today: the placements read from the top until one fits
const {placementFor}=await import('/home/user/curly-spoon/core/compose.js'); const c=C.map(x=>{const pg=(mods.comp.pages||[]).find(p=>p.page===x.at.page), l=[...(pg?pg.placements:[]),...mods.comp.placements]; return 1+l.findIndex(p=>placementFor({placements:[p]},x.at)); });
console.log('read to answer — per contract: mean',avg(a),'median',med(a),'most',max(a),'| nested: mean',avg(b),'most',max(b),'| today: mean',avg(c),'most',max(c)); console.log('nested draft picks another component in',wrong,'cases:',[...bad].slice(0,25).join('\n  '));
// every page written out as one tree, nothing by default: an entry for each thing in it, and how many of them another page says too
const isPg=y=>['backdropPage','appBarPage','playerPage'].includes(y.at.contract), word=y=>(y.slot||'')+':'+(y.at.name||y.at.param?.type||y.at.presentation||y.at.layout||y.at.state||'')+'='+r.treeOf(y).tree.bareComponent;
const pages=new Map(); for(const x of C){ const ch=[]; let y=x; for(;y&&!isPg(y);y=nodes.byNode.get(y.p)) ch.unshift(word(y)); if(!y) continue; const pg=x.at.page||y.n.page?.config?.id; if(!pages.has(pg)) pages.set(pg,new Set()); for(let i=1;i<=ch.length;i++) pages.get(pg).add(ch.slice(0,i).join(' > ')); }
let all=0; const seen=new Set(); let again=0; for(const s of pages.values()) for(const k of s){ all++; if(seen.has(k)) again++; seen.add(k); }
console.log('each page written out:',pages.size,'pages,',all,'entries,',again,'of them word for word in another page too;',[...pages].map(([p,s])=>p+' '+s.size).join(', '));
// my file's shape
const H=Object.entries(J).filter(([k])=>k!=='defaults'); let like=0,leaf=0,sw=0,tree=0; const ex={name:0,all:0,sort:0,width:0,page:0,inner:0}; const pgs=['deckPage','barPage'];
const count=(v,contract)=>{ if(!v||typeof v!=='object'||Array.isArray(v)||v.words||v.first||v.send) return; };
for(const [k,v] of H){ if(v.by) sw++; else if(v.like) like++; const kids=Object.keys(v).filter(f=>v[f]&&typeof v[f]==='object'&&!v[f].words&&!v[f].first&&!v[f].send); if(!v.by) (kids.length||Object.keys(v).some(f=>['header','peek','page','items','paramControl','rows','detail','disclosure','groupActions','openMore','apply','follow','confirm','action','link'].includes(f)))?tree++:leaf++; }
console.log('hires',H.length,'switches',sw,'start from another (like)',like,'one component, no child named',leaf,'name a child',tree,'| contracts',Object.keys(J.defaults).length);
const per={}; const root=(v)=>v.contract||root(J[v.like]); for(const [k,v] of H)(per[root(v)]??=[]).push(k); console.log(Object.entries(per).map(([k,v])=>k+' '+v.length).join(', '));

// the exceptions: whatever a tree says of a child's hire
const kinds={}, say=(k,w)=>(kinds[k]??=[]).push(w); const SORT={width:'by screen width','$navigation.expanded':'by state of the thing','$name':'by page','$presentation':'by sort','$type':'by sort','$axis':'by sort','$options':'by sort','$kind':'by sort','$layout':'by sort','$state':'by sort','$overlay':'by sort'};
const see=(v,where,how)=>{ if(v===null) return; if(typeof v==='string') return say(how,where+' → '+v); if(v.by){ const pg=/^(deckPage|barPage|sheetLayer.page)/.test(where)||v.by!=='$name'; for(const [k,x] of Object.entries(v.is)) if(k!=='otherwise') see(x,where+'['+k+']',v.by==='$name'&&!pg?'by name':SORT[v.by]); else if(typeof x==='object') see(x,where,how); return; }
  if(v.bareComponent||v.like){ say(how,where+' → '+(v.like||v.bareComponent)+'…'); return fields(v,where); } for(const [k,x] of Object.entries(v)) see(x,where+'.'+k,'by name'); };
const forOf=v=>v.contract||forOf(J[v.like]); const fields=(v,where,f0)=>{ let c; try{c=forOf(v)}catch{} const f=c?childFields(c):{}; for(const [k,x] of Object.entries(v)) if(k in f&&!Array.isArray(x)) see(x,where+'.'+k,'by parent'); };
for(const [k,v] of H) v.by?see(v,k,'-'):fields(v,k);
console.log(Object.entries(kinds).map(([k,v])=>k+': '+v.length).join(' · ')); if(process.env.LIST) for(const [k,v] of Object.entries(kinds)) console.log('##',k,'\n ',v.join('\n  '));
const wired=new Set(H.filter(([,v])=>!v.by).map(([k,v])=>{let u=v; while(!u.bareComponent) u=J[u.like]; return root(v)+'/'+u.bareComponent;})); console.log('pairs of contract and component',wired.size);
