// node compare.mjs <scene[+action],…> [dark|light] [hover=<words or data-of>|press=…|focus=…]: today's drawing and the trees', side by side, and how many pixels differ
import {createRequire} from 'node:module'; import {writeFileSync} from 'node:fs'; import {serve} from './server.mjs'; const pw=createRequire(import.meta.url)('playwright');
const P=values=>({nav:{type:'setParams',values}});
export const ACTS={list:P({view:'list'}),grid:P({view:'grid'}),people:P({kind:'people'}),tracks:P({kind:'tracks'}),books:P({tab:'audiobooks'}),rock:{nav:{type:'toggleParam',name:'genre',option:'Rock'}},down:P({downloaded:true}),open:{nav:{type:'toggleExpanded'}},light:{nav:{type:'setPrefs',prefs:{theme:'light'}}},mouse:{nav:{type:'setDevice',device:{width:360,height:720,touch:false}}},he:{nav:{type:'setPrefs',prefs:{locale:'he'}}},big:{nav:{type:'setPrefs',prefs:{textScale:1.3}}}};
export async function bench(scheme='dark',o={}){const s=await serve(),b=await pw.chromium.launch(),p=await b.newPage({viewport:{width:800,height:720},colorScheme:scheme,reducedMotion:'reduce',...o});
 p.on('pageerror',e=>console.log('ERR',e.stack.slice(0,500)));p.on('console',m=>m.type()!=='warning'&&!/404/.test(m.text())&&console.log('CON',m.text().slice(0,400)));
 await p.goto(`http://localhost:${s.port}/Bench.html`);await p.waitForFunction(()=>window.ready,null,{timeout:30000});return{p,done:async()=>{await b.close();s.close()}};}
export const noline=(p,scheme)=>p.addStyleTag({content:'#today [data-piece=row]{border-bottom-width:0!important;box-shadow:inset 0 -1px 0 var(--l,transparent)}#today [data-piece=frontLayer] [data-piece=row]{--l:'+(scheme==='light'?'#0000':'rgba(255,255,255,.2)')+'}'});
const shot=(p,x)=>p.screenshot({clip:{x,y:0,width:360,height:720}});
export const differ=(p,t,m,over=8)=>p.evaluate(async([t,m,over])=>{const load=async x=>{const i=new Image();i.src='data:image/png;base64,'+x;await i.decode();const c=new OffscreenCanvas(i.width,i.height).getContext('2d');c.drawImage(i,0,0);return c.getImageData(0,0,i.width,i.height)};const [a,b]=await Promise.all([load(t),load(m)]);let far=0;const rows={};const o=new OffscreenCanvas(a.width,a.height),g=o.getContext('2d'),d=g.createImageData(a.width,a.height);
  for(let i=0;i<a.data.length;i+=4){const e=Math.max(...[0,1,2].map(k=>Math.abs(a.data[i+k]-b.data[i+k])));d.data.set([e>over?255:a.data[i]/4,e>over?0:a.data[i+1]/4,e>over?0:a.data[i+2]/4,255],i);if(e>over){far++;const y=Math.floor(i/4/a.width/20)*20;rows[y]=(rows[y]||0)+1}}
  g.putImageData(d,0,0);const u=new Uint8Array(await(await o.convertToBlob()).arrayBuffer());let z='';u.forEach(x=>z+=String.fromCharCode(x));return{far,all:a.width*a.height,rows,png:btoa(z)}},[t.toString('base64'),m.toString('base64'),over]);
if(process.argv[1].endsWith('compare.mjs')){
 const scheme=process.argv[3]||'dark',how=process.argv[4],{p,done}=await bench(scheme); if(process.env.NOLINE)await noline(p,scheme);
 for(const spec of process.argv[2].split(',')){const [id,...acts]=spec.split('+');await p.mouse.move(790,719);await p.evaluate(([id,a])=>bench.show(id,a).then(()=>0),[id,acts.map(a=>ACTS[a])]);await p.evaluate(()=>document.fonts.ready);await p.waitForTimeout(600);
  await p.evaluate(()=>bench.act([]).then(()=>0)).catch(()=>{}); await p.waitForTimeout(150);
  const name=spec.replaceAll('+','-')+(scheme==='light'?'-light':'');const t=await shot(p,0),m=await shot(p,400),r=await differ(p,t,m);
  writeFileSync(`shots/${name}-today.png`,t);writeFileSync(`shots/${name}-trees.png`,m);writeFileSync(`shots/${name}-diff.png`,Buffer.from(r.png,'base64'));
  const L=await p.evaluate(()=>bench.last());console.log(spec,(100*r.far/r.all).toFixed(2)+'%',JSON.stringify(r.rows),'| no place:',L.left.join('; ')||'-','| no tree:',L.noTree.join()||'-');}
 await done();}
