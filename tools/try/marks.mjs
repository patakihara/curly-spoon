// node marks.mjs <html> <outprefix> <phone|desk> <mark kind> <n> [tab] : films opening the n-th item with that mark and going back, at a tenth speed
import pw from 'playwright';
const [html,out,size,kind,nth='0',tab]=process.argv.slice(2);const b=await pw.chromium.launch();const p=await b.newPage({viewport:size==='phone'?{width:412,height:1000}:{width:1440,height:900}});p.on('pageerror',e=>console.log('ERR',e.message));
await p.goto('file://'+html);await p.waitForTimeout(2500);await p.evaluate(t=>[...document.querySelectorAll('[data-harness="panel"] button')].find(b=>b.innerText.trim().startsWith(t)).click(),size==='phone'?'Phone 360':'Desktop 1100');await p.waitForTimeout(1000);
const F='[data-harness="frame"] > [data-harness="frame"]';
if(tab){await p.locator(F).getByText(tab,{exact:true}).last().click({force:true});await p.waitForTimeout(1300)}
const c=await p.context().newCDPSession(p);await c.send('Animation.enable');
const at=await p.evaluate(([F,k,n])=>{const f=document.querySelector(F),all=[...f.querySelectorAll('[data-mark="'+k+'"]')].filter(e=>e.checkVisibility());console.log(all.length);const m=all[+n];if(!m)return null;const i=m.closest('[data-item-id]');i.scrollIntoView({block:'center',inline:'center'});return i.dataset.itemId},[F,kind,nth]);
if(!at){console.log('none',kind);await b.close();process.exit()}
await p.waitForTimeout(900);
const r=await p.evaluate(([F,id])=>{const i=[...document.querySelectorAll(F+' [data-item-id="'+id+'"]')].find(i=>i.querySelector('[data-mark]')&&i.checkVisibility()),r=i.querySelector('[data-piece="image"]').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]},[F,at]);
const film=async(name,go)=>{await c.send('Animation.setPlaybackRate',{playbackRate:0.03});await go();await p.waitForTimeout(900);await p.evaluate(()=>{window.an=document.getAnimations().filter(a=>a.playState==='running');an.forEach(a=>a.pause())});
for(let i=0;i<7;i++){await p.evaluate(t=>an.forEach(a=>{a.currentTime=t}),20+i*45);await p.waitForTimeout(60);const bx=await p.locator(F).boundingBox();await p.screenshot({path:`${out}-${name}${i}.png`,clip:{...bx,height:Math.min(bx.height,+process.env.H||560)}})}
await c.send('Animation.setPlaybackRate',{playbackRate:1});await p.evaluate(()=>an.forEach(a=>a.play()));await p.waitForTimeout(1200);await p.locator(F).screenshot({path:`${out}-${name}8.png`})};
await film('in',()=>p.mouse.click(...r));
const back=async()=>{const bx=await p.locator(F).boundingBox();await p.mouse.click(bx.x+(size==='phone'?38:+process.env.BX||38),bx.y+(size==='phone'?32:32))};
await film('out',back);console.log(kind,at);await b.close();
