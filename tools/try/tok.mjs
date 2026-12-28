import pw from 'playwright';
const [html,out]=process.argv.slice(2);const b=await pw.chromium.launch();const p=await b.newPage({viewport:{width:1300,height:800},colorScheme:'dark'});p.on('pageerror',e=>console.log('ERR',e.message));
await p.goto('file://'+html+'#tokens');await p.waitForTimeout(3500);let i=0;const shot=()=>p.screenshot({path:`${out}-${i++}.png`});
const row=n=>p.locator('.tok',{has:p.locator('.n',{hasText:new RegExp('^'+n.replace(/\./g,'\\.')+'$')})}).first();const val=async n=>(await row(n).innerText()).replace(/\n/g,' | ');
await p.getByText('State',{exact:true}).first().click();await p.waitForTimeout(500);const n='state.disabled.opacity';const h0=(await row(n).boundingBox()).height;
await row(n).locator('.v').click();await p.waitForTimeout(300);await shot();console.log('row height',h0,'->',(await row(n).boundingBox()).height,'focused',await p.evaluate(()=>document.activeElement.getAttribute('aria-label')));
await p.keyboard.type('0.5');await p.keyboard.press('Enter');await p.waitForTimeout(400);console.log('Enter:',await val(n));
await row(n).locator('.v').click();await p.keyboard.type('0.9');await p.keyboard.press('Escape');await p.waitForTimeout(300);console.log('Escape:',await val(n));
await row(n).locator('.v').click();await p.keyboard.type('0.38');await p.mouse.click(900,20);await p.waitForTimeout(400);console.log('click away:',await val(n));
await p.locator('.tk-search input').fill('chip.');await p.waitForTimeout(700);const c='chip.height';console.log(await p.locator('.tok .n').allInnerTexts().then(x=>x.filter(t=>/^chip\./.test(t)).slice(0,8).join(' ')));
if(await row(c).count()){console.log(await val(c));await row(c).locator('.i').click();await p.waitForTimeout(300);await shot();await p.keyboard.type('size.button.height.lg');await p.keyboard.press('Enter');await p.waitForTimeout(500);console.log('alias:',await val(c));await row(c).locator('.v').click();await p.waitForTimeout(300);await shot();const u=row(c).getByText('Inherit again');console.log('again?',await u.count());if(await u.count()){await u.click();await p.waitForTimeout(500);console.log('again:',await val(c))}}
await b.close();
