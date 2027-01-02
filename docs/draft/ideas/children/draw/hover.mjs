// node hover.mjs [dark|light]: everything that can be pressed, hovered, pressed down and focused by keyboard, in both drawings
import {bench,ACTS,noline,differ} from './compare.mjs'; const scheme=process.argv[2]||'dark',{p,done}=await bench(scheme); await noline(p,scheme);
const shot=x=>p.screenshot({clip:{x,y:0,width:360,height:720}}); let n=0,bad=0,worst=0; const kinds={};
for(const spec of (process.argv[3]||'library+mouse,library+list+mouse,library+open+mouse,library+he+mouse,library+list+rock+open+mouse+he,libraryRequests+mouse').split(',')){const [id,...a]=spec.split('+');await p.mouse.move(790,719);await p.evaluate(([i,a])=>bench.show(i,a).then(()=>0),[id,a.map(x=>ACTS[x])]);await p.waitForTimeout(700);
 const T=await p.evaluate(()=>{const o=[],seen={};for(const e of document.querySelectorAll('#mine [data-press]')){const b=e.getBoundingClientRect(),of=e.dataset.of;if(b.width<8||b.bottom>720||b.top<0||b.right>760||b.left<400)continue;for(const [fx,fy] of [[.5,.5],[.1,.5],[.5,.15]]){const x=b.left+b.width*fx,y=b.top+b.height*fy,at=document.elementFromPoint(x,y);if(at&&at.closest('[data-press]')===e){if((seen[of]=(seen[of]||0)+1)<=3)o.push({of,x:x-400,y,enabled:e.tabIndex===0});break}}}return o});
 const rest0=await shot(0),rest=await shot(400),still=await differ(p,rest0,rest,3); if(still.far)console.log(spec,'differs at rest',still.far,JSON.stringify(still.rows));
 for(const t of T) for(const how of ['hover','press']){ const s=[];
  for(const x of [0,400]){await p.mouse.move(t.x+x,t.y);if(how==='press')await p.mouse.down();await p.waitForTimeout(330);s.push(await shot(x));if(how==='press'){await p.mouse.move(790,719);await p.mouse.up()}else await p.mouse.move(790,719);await p.waitForTimeout(260);}
  const r=await differ(p,s[0],s[1],3); for(const[y,c]of Object.entries(still.rows))r.far-=Math.min(c,r.rows[y]||0); const ch=await differ(p,rest,s[1],2);n++;const k=t.of+' '+how;(kinds[k]??=[0,0,0]);kinds[k][0]++;kinds[k][1]+=r.far;kinds[k][2]+=ch.far;if(r.far>20){bad++;console.log(spec,t.of,how,Math.round(t.x),Math.round(t.y),'differ',r.far,JSON.stringify(r.rows),'changed by it',ch.far,t.enabled?'':'(disabled)')} }
}
console.log(n,'tried;',bad,'differ');for(const [k,[c,d,ch]] of Object.entries(kinds))console.log(k.padEnd(22),c+'×','differ',d,'px; changed',Math.round(ch/c),'px each');
await done();
