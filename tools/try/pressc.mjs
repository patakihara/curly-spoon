import pw from 'playwright';
const [html]=process.argv.slice(2);const b=await pw.chromium.launch();const p=await b.newPage({viewport:{width:1200,height:900}});p.on('pageerror',e=>console.log('ERR',e.message));
await p.goto('file://'+html);await p.waitForTimeout(1500);await p.getByText('Components',{exact:true}).first().click();await p.waitForTimeout(2500);
for(const id of ['singleSelectChips','chip','button','iconButton']){const card=p.locator('.cp-card',{has:p.locator('.cp-name',{hasText:new RegExp('^'+id+'$')})}).first();if(!await card.count()){console.log('no card',id);continue}await card.locator('.cp-name').click();await p.waitForTimeout(700);
const t=p.locator('.cp-look button').first();if(!await t.count()){console.log(id,'no button');}else{const r=await t.boundingBox();const w=()=>t.evaluate(e=>e.getBoundingClientRect().width.toFixed(1)+' '+e.style.transform);const a=await w();await p.mouse.move(r.x+r.width/2,r.y+r.height/2);await p.mouse.down();await p.waitForTimeout(500);const c=await w();await p.mouse.up();await p.waitForTimeout(500);console.log(id,'rest',a,'| held',c,'| after',await w())}
const back=p.getByText(/All components/).first();if(await back.count())await back.click();await p.waitForTimeout(500)}
await b.close();
