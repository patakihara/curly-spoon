import {createRequire} from 'node:module'; const pw=createRequire(import.meta.url)('playwright'); import {serve} from './server.mjs'; import {writeFileSync} from 'node:fs';
const s=await serve(), b=await pw.chromium.launch(), p=await b.newPage({viewport:{width:800,height:720},colorScheme:process.argv[3]||'dark'});
p.on('pageerror',e=>console.log('ERR',e.message));p.on('console',m=>m.type()!=='warning'&&console.log('CON',m.text().slice(0,300)));
await p.goto(`http://localhost:${s.port}/Bench.html`);await p.waitForFunction(()=>window.ready,null,{timeout:30000});
for(const id of process.argv[2].split(',')){ await p.evaluate(id=>bench.show(id),id); await p.waitForTimeout(500);
 const j=await p.evaluate(()=>{const seen=new Map();const c=(x,d)=>{if(typeof x==='function')return'ƒ';if(!x||typeof x!=='object')return x;if(x instanceof Node||d>40)return'…';if(Array.isArray(x))return x.map(y=>c(y,d+1));return Object.fromEntries(Object.entries(x).filter(([k])=>!['stateVisuals','motions','partMotions','symbolMotions','entity','animate'].includes(k)).map(([k,v])=>[k,c(v,d+1)]))};return JSON.stringify(c(bench.pieces(),0),null,1)});
 writeFileSync(`dump-${id}.json`,j); await p.locator('#today').screenshot({path:`shots/today-${id}.png`}); console.log(id,j.length);}
await b.close();s.close();
