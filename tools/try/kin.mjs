import pw from 'playwright';
const [html,out]=process.argv.slice(2);const b=await pw.chromium.launch();const p=await b.newPage({viewport:{width:1200,height:1000}});p.on('pageerror',e=>console.log('ERR',e.message));
await p.goto('file://'+html+'#components');await p.waitForTimeout(3500);
console.log(await p.evaluate(()=>[...document.querySelectorAll('.cp-card')].map(c=>c.innerText.split('\n').filter((l,i)=>i===0||/^(extends|implements|variant of) /.test(l)).join(' | ')).join('\n')));
await p.locator('.cp-card').nth(4).scrollIntoViewIfNeeded();await p.screenshot({path:out+'-0.png'});
await p.locator('.cp-card',{has:p.locator('.cp-name',{hasText:/^listRow$/})}).locator('.cp-name').click();await p.waitForTimeout(800);await p.screenshot({path:out+'-1.png'});
await p.setViewportSize({width:400,height:900});await p.waitForTimeout(500);await p.screenshot({path:out+'-2.png'});await b.close();
