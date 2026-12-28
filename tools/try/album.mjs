// node album.mjs <html> <outprefix> <phone|desk> <tab|-> <item text> : an item without marks, opened and closed at 1/20 speed, a frame each 25 ms of its time
import pw from 'playwright';
const [html,out,size,tab,item]=process.argv.slice(2);const b=await pw.chromium.launch();const p=await b.newPage({viewport:size==='phone'?{width:412,height:1000}:{width:1440,height:900}});p.on('pageerror',e=>console.log('ERR',e.message));
await p.goto('file://'+html);await p.waitForTimeout(2500);await p.evaluate(t=>[...document.querySelectorAll('[data-harness="panel"] button')].find(b=>b.innerText.trim().startsWith(t)).click(),size==='phone'?'Phone 360':'Desktop 1100');await p.waitForTimeout(1000);
const F='[data-harness="frame"] > [data-harness="frame"]';
if(tab!=='-'){await p.locator(F).getByText(tab,{exact:true}).last().click({force:true});await p.waitForTimeout(1300)}
if(process.env.PRE){await p.evaluate(([F,t])=>{const i=[...document.querySelectorAll(F+' [data-item-id]')].find(i=>i.innerText.includes(t)&&i.checkVisibility());i.scrollIntoView({block:'nearest'});const r=i.getBoundingClientRect();window.at=[r.x+r.width/2,r.y+30]},[F,process.env.PRE]);await p.mouse.click(...await p.evaluate(()=>at));await p.waitForTimeout(1500)}
const c=await p.context().newCDPSession(p);await c.send('Animation.enable');const bx=await p.locator(F).boundingBox();const clip={...bx,height:Math.min(bx.height,560)};
const r=await p.evaluate(([F,t])=>{const i=[...document.querySelectorAll(F+' [data-item-id]')].find(i=>i.innerText.includes(t)&&i.checkVisibility()&&i.querySelector('[data-piece="image"]'));i.scrollIntoView({block:'nearest'});const r=i.querySelector('[data-piece="image"]').getBoundingClientRect();return[r.x+r.width/2,r.y+r.height/2]},[F,item]);await p.waitForTimeout(400);
const film=async(name,go)=>{await c.send('Animation.setPlaybackRate',{playbackRate:0.05});await go();const t0=Date.now();for(let i=0;i<+(process.env.N||8);i++){const w=t0+200+i*640-Date.now();if(w>0)await p.waitForTimeout(w);await p.screenshot({path:`${out}-${name}${String(i).padStart(2,'0')}.png`,clip})}await c.send('Animation.setPlaybackRate',{playbackRate:1});await p.waitForTimeout(1500);await p.screenshot({path:`${out}-${name}99.png`,clip})};
await film('in',()=>p.mouse.click(...r));
const back=await p.evaluate(F=>{const e=[...document.querySelectorAll(F+' [aria-label]')].filter(e=>/^(Back|Close|Up)/.test(e.getAttribute('aria-label'))&&e.checkVisibility()).map(e=>[e.getAttribute('aria-label'),e.getBoundingClientRect()]).filter(([,r])=>r.y<200&&r.width);const x=e.pop();return x?[x[1].x+x[1].width/2,x[1].y+x[1].height/2]:null},F);
if(size==='phone')await film('out',()=>p.mouse.click(bx.x+38,bx.y+32));else await film('out',()=>p.mouse.click(bx.x+107,bx.y+30));
await b.close();
