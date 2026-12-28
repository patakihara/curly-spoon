import pw from 'playwright';
const [html,out,size='phone']=process.argv.slice(2);const b=await pw.chromium.launch();const x=await b.newContext({viewport:size==='phone'?{width:412,height:2400}:{width:1440,height:2400},hasTouch:true});const p=await x.newPage();p.on('pageerror',e=>console.log('ERR',e.message));
await p.goto('file://'+html);await p.waitForTimeout(2500);await p.evaluate(d=>[...document.querySelectorAll('[data-harness="panel"] button')].find(b=>b.innerText.trim().startsWith(d)).click(),size==='phone'?'Phone 360':'Desktop 1100');await p.waitForTimeout(900);
const F='[data-harness="frame"] > [data-harness="frame"]',bx=await p.locator(F).boundingBox();
await p.mouse.move(bx.x+bx.width*.5,bx.y+bx.height*.6);await p.mouse.wheel(0,260);await p.waitForTimeout(700);
const it=await p.evaluate(F=>{const i=[...document.querySelectorAll(F+' [data-item-id]')].find(i=>i.innerText.includes('Maren Holt')&&i.checkVisibility());const r=i.getBoundingClientRect();return[r.x+r.width/2,r.y+30]},F);console.log('tap',it);await p.mouse.click(...it);await p.waitForTimeout(1500);
await p.locator(F).getByText('Songs',{exact:true}).last().click();await p.waitForTimeout(900);
const c=await x.newCDPSession(p);
const st=()=>p.evaluate(F=>{const s=document.querySelector(F+' [data-scroller]'),f=document.querySelector(F+' [data-piece="frontLayer"]').getBoundingClientRect();return 'front top '+Math.round(f.top-document.querySelector(F).getBoundingClientRect().top)+' scroll '+Math.round(s.scrollTop)},F);
const f0=await p.evaluate(F=>document.querySelector(F+' [data-piece="frontLayer"]').getBoundingClientRect().top,F)-bx.y;
for(const [n,X,Y] of [['picture',.5,size==='phone'?130:120],['tabs',.5,f0-25],['play',.5,f0-110],['side',.05,f0-110],['top bar',.5,30]]){const x=bx.x+bx.width*X,y=bx.y+Y,o=[];await p.mouse.move(x,y);
 for(let k=0;k<7;k++){const e=await p.evaluate(([x,y])=>{const e=document.elementFromPoint(x,y);return (e.closest('[data-piece]')||e).dataset.piece},[x,y]);await p.mouse.wheel(0,130);await p.waitForTimeout(250);o.push(e+' '+(await st()).replace('front top ','').replace(' scroll ','/'))}
 console.log(n,o.join(' | '));await p.mouse.move(bx.x+bx.width*.5,bx.y+bx.height*.65);await p.mouse.wheel(0,-3000);await p.waitForTimeout(300);await p.mouse.wheel(0,-3000);await p.waitForTimeout(500)}
await p.screenshot({path:out+'.png',clip:bx});await b.close();
