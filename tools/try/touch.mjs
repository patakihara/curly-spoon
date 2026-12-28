import pw from 'playwright';
const [html,out,size='phone']=process.argv.slice(2);const b=await pw.chromium.launch();const x=await b.newContext({viewport:size==='phone'?{width:412,height:2400}:{width:1440,height:2400},hasTouch:true});const p=await x.newPage();p.on('pageerror',e=>console.log('ERR',e.message));
await p.goto('file://'+html);await p.waitForTimeout(2500);await p.evaluate(d=>[...document.querySelectorAll('[data-harness="panel"] button')].find(b=>b.innerText.trim().startsWith(d)).click(),size==='phone'?'Phone 360':'Desktop 1100');await p.waitForTimeout(900);
const F='[data-harness="frame"] > [data-harness="frame"]',bx=await p.locator(F).boundingBox();
await p.mouse.move(bx.x+bx.width*.5,bx.y+bx.height*.6);await p.mouse.wheel(0,260);await p.waitForTimeout(700);
const it=await p.evaluate(F=>{const i=[...document.querySelectorAll(F+' [data-item-id]')].find(i=>i.innerText.includes('Maren Holt')&&i.checkVisibility());const r=i.getBoundingClientRect();return[r.x+r.width/2,r.y+30]},F);console.log('tap',it);await p.mouse.click(...it);await p.waitForTimeout(1500);
await p.locator(F).getByText('Songs',{exact:true}).last().click();await p.waitForTimeout(900);
const c=await x.newCDPSession(p);
const st=()=>p.evaluate(F=>{const s=document.querySelector(F+' [data-scroller]'),f=document.querySelector(F+' [data-piece="frontLayer"]').getBoundingClientRect();return 'front top '+Math.round(f.top-document.querySelector(F).getBoundingClientRect().top)+' scroll '+Math.round(s.scrollTop)},F);
const swipe=async(x,y,dx,dy)=>{const T=(t,k)=>c.send('Input.dispatchTouchEvent',{type:t,touchPoints:t==='touchEnd'?[]:[{x:bx.x+x+dx*k,y:bx.y+y+dy*k}]});await T('touchStart',0);for(let k=1;k<=10;k++){await T('touchMove',k/10);await p.waitForTimeout(16)}await T('touchEnd');await p.waitForTimeout(500)};
const W=bx.width;
for(const [n,x,y] of [['picture',W*.5,130],['tabs',W*.5,450],['Play',W*.5,370],['top bar',W*.6,30],['front header',W*.4,520]]){const o=[await st()];for(let k=0;k<3;k++){await swipe(x,y,0,-150);o.push((await st()).replace('front top ',''));if(k===0){/* same place again */}}console.log('touch',n,o.join(' | '));for(let k=0;k<4;k++)await swipe(W*.5,300,0,350);console.log('   back up',await st())}
await p.touchscreen.tap(bx.x+W*.5,bx.y+450);await p.waitForTimeout(900);console.log('tab after tap',await p.evaluate(F=>[...document.querySelectorAll(F+' [aria-selected="true"]')].map(e=>e.innerText).join(),F));
await p.screenshot({path:out+'-t.png',clip:bx});
await p.screenshot({path:out+'.png',clip:bx});await b.close();
