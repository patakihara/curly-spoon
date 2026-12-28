import pw from 'playwright';
const [html,out]=process.argv.slice(2);const b=await pw.chromium.launch();const p=await b.newPage({viewport:{width:412,height:1000}});p.on('pageerror',e=>console.log('ERR',e.message));
await p.goto('file://'+html);await p.waitForTimeout(2500);await p.evaluate(()=>[...document.querySelectorAll('[data-harness="panel"] button')].find(b=>b.innerText.trim().startsWith('Phone 360')).click());await p.waitForTimeout(900);
const F='[data-harness="frame"] > [data-harness="frame"]',bx=await p.locator(F).boundingBox();let i=0;const shot=(y=60,h=60)=>p.screenshot({path:`${out}-${i++}.png`,clip:{x:bx.x,y:bx.y+y,width:bx.width,height:h}});
await shot();const c=await p.context().newCDPSession(p);await c.send('Animation.enable');await c.send('Animation.setPlaybackRate',{playbackRate:0.05});await p.mouse.click(bx.x+110,bx.y+88);for(let k=0;k<4;k++){await p.waitForTimeout(k?700:350);await shot()}await c.send('Animation.setPlaybackRate',{playbackRate:1});await p.waitForTimeout(700);await shot();
await p.goto('file://'+html+'#components');await p.waitForTimeout(3500);for(const id of ['singleSelectChips','multiSelectChips','chip']){const card=p.locator('.cp-card',{has:p.locator('.cp-name',{hasText:new RegExp('^'+id+'$')})}).first();await card.scrollIntoViewIfNeeded();await card.screenshot({path:`${out}-${id}.png`})}
await b.close();
