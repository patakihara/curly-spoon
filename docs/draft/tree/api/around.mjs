// Is the thing a path starts at really around it, wherever it can be? And: what changed against today's contracts.
import {readFileSync} from 'node:fs'; import {resolvedSchemas,UNIONS,SCHEMAS} from '/home/user/curly-spoon/api/contracts.js';
const src=readFileSync(new URL('schemas.ts',import.meta.url),'utf8').replace(/\/\/.*$/gm,''); const T={}; 
for(const m of src.matchAll(/(?:export )?interface (\w+)(?: extends (\w+))? \{([\s\S]*?)\n?\}\n/g)) T[m[1]]={ext:m[2],body:m[3]};
const low=s=>s[0].toLowerCase()+s.slice(1); const inherit=(n,f)=>{const t=T[n]; if(!t)return[]; let b=t.body; if(/\bAppBarChildren\b/.test(b))b+=T.AppBarChildren.body; return [...f(b),...(t.ext?inherit(t.ext,f):[])]};
const kids=n=>inherit(n,b=>[...b.matchAll(/(\w+)\??: Child<(\w+), '([^']+)'>/g)].map(m=>[m[1],m[2],m[3]])), paths=n=>inherit(n,b=>[...b.matchAll(/'((?!config|data|state|computed)\w+)\.[\w.]+'/g)].map(m=>m[1]));
const named=Object.keys(T).filter(n=>/A\.(Button|Logo|Text|Switch|DetailItem|Seek|ParamItem)Config;|FindConfig,/.test(T[n].body.split('contract')[0])&&!['FrontHeader','Detail'].includes(n)&&!/Omit<A\.Content/.test(T[n].body));
const all=Object.keys(T).filter(n=>n!=='Things'&&n!=='Shared'&&n!=='Named'&&n!=='AppBarChildren'); const isA=(n,b)=>{for(let c=n;c;c=(T[c]||{}).ext)if(c===b)return true;return false};
const spread=n=>n==='Named'?named:all.filter(x=>isA(x,n)).filter(x=>!['Page','Layer','Overlay'].includes(x));
const bad=new Map(), seen=new Set(); let chains=0; (function go(n,up){ chains++; for(const p of paths(n)) if(!up.some(u=>isA(u,p[0].toUpperCase()+p.slice(1)))) bad.set(low(n)+' asks '+p,up.map(low).join('<'));
  const key=n+'|'+[...new Set(up)].sort(); if(seen.has(key)||up.length>14)return; seen.add(key); for(const [,c] of kids(n)) for(const x of spread(c)) go(x,[n,...up]); })('App',[]);
console.log('named:',named.map(low).join(' ')); console.log(chains,'places walked;',bad.size?[...bad]:'every path starts at something around it');
const S=resolvedSchemas(); let op=0,os=0,oi=0,on=0; for(const k in S){op+=Object.keys(S[k].contract.props).length;os+=Object.keys(S[k].contract.slots).length;} for(const s of Object.values(SCHEMAS))on+=Object.keys(s.needs||{}).length;
console.log('needs today',on);
for(const k in S){const N=k[0].toUpperCase()+k.slice(1); if(!T[N]){console.log(k,'(gone)');continue} const np=new Set(inherit(N,b=>[...b.matchAll(/(\w+): From</g)].map(m=>m[1]))), nc=new Set(kids(N).map(x=>x[0])); const a=Object.keys(S[k].contract.props),b=Object.keys(S[k].contract.slots); const l=(t,x)=>x.length?t+' '+x.join(','):''; const o=[l('props +',[...np].filter(x=>!a.includes(x))),l('props -',a.filter(x=>!np.has(x))),l('children -',b.filter(x=>!nc.has(x))),l('children +',[...nc].filter(x=>!b.includes(x)))].filter(Boolean); if(o.length)console.log(k+':',o.join(' · '));}
const c=[...new Set(all)].filter(n=>!['Page','Layer','Overlay'].includes(n)); console.log('things',c.length,'children written',all.flatMap(n=>[...(T[n].body).matchAll(/Child</g)]).length+T.AppBarChildren.body.match(/Child</g).length);
console.log('around paths:',all.flatMap(n=>[...T[n].body.matchAll(/'((?!config|data|state|computed)\w+\.[\w.]+)'/g)].map(m=>low(n)+' '+m[1])).join(' | '));
