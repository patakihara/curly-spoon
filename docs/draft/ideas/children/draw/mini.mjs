// the little player alone: today's | drawn by a hire that fills its header's detail itself. node mini.mjs [composition change as JS]
import {bench,differ,ACTS} from './compare.mjs'; import {writeFileSync} from 'node:fs';
const PLAY={player:{type:'toggle'}};
const {p,done}=await bench('dark');
for(const [scene,acts] of [['library',[]],['playing',[]],['playing',['he']],['playing',['big']],['playing',['light']]]){
 await p.evaluate(([id,a])=>bench.show(id,a).then(()=>0),[scene,acts.map(a=>ACTS[a])]); await p.evaluate(()=>document.fonts.ready); await p.waitForTimeout(700); await p.evaluate(()=>bench.act([]).then(()=>0)).catch(()=>{}); await p.waitForTimeout(200);
 const box=await p.evaluate(()=>{const m=document.querySelector('#mine [data-of=nowPlaying]'),r=m&&m.getBoundingClientRect();return r&&{x:r.x-400,y:r.y,width:r.width,height:r.height,words:m.innerText.replace(/\s+/g,' ')}});
 if(!box){console.log(scene,acts.join(),'nothing drawn');continue}
 const {words,...b}=box, s=x=>p.screenshot({clip:{...b,x:b.x+x}}), t=await s(0),m=await s(400),r=await differ(p,t,m);
 writeFileSync(`shots/mini-${scene}${acts.map(a=>'-'+a).join('')}-today.png`,t);writeFileSync(`shots/mini-${scene}${acts.map(a=>'-'+a).join('')}-trees.png`,m);
 console.log(scene,acts.join()||'-',JSON.stringify(b),(100*r.far/r.all).toFixed(2)+'% differs |',words);
}
// pressing it opens the player: an intent of the layer around it
await p.evaluate(()=>bench.show('playing').then(()=>0)); await p.waitForTimeout(500);
const open=()=>p.evaluate(()=>bench.scene().host.model.getState().layers.nowPlaying.open);
const before=await open(); const q=await p.evaluate(()=>{const r=document.querySelector('#mine [data-of=nowPlaying]').getBoundingClientRect();return [r.x+70,r.y+r.height/2]}); await p.mouse.click(...q); await p.waitForTimeout(500); console.log('pressed: player open',before,'→',await open());
await done();
