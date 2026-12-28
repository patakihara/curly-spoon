import pw from 'playwright';
const S='/tmp/claude-0/-home-user/d9e98d57-a616-532d-9c1c-d2c7b9508d7f/scratchpad/';
const F='[data-harness="frame"] > [data-harness="frame"]',b=await pw.chromium.launch();try{const p=await b.newPage({viewport:{width:1440,height:900}});p.on('pageerror',e=>console.log('ERR',e.message));p.on('console',m=>m.type()==='error'&&console.log('E',m.text().slice(0,400)));await p.goto('file:///home/user/curly-spoon/.out/site/index.html');await p.waitForTimeout(2500);
const click=l=>p.evaluate(([F,l])=>{const e=[...document.querySelector(F).querySelectorAll('[aria-label],button,[role=button]')].find(e=>e.offsetWidth&&(e.ariaLabel||e.innerText.trim()).startsWith(l)&&+getComputedStyle(e).opacity);e?e.click():console.error('MISS '+l)},[F,l]);
const slow=v=>p.evaluate(s=>{const i=document.querySelector('[data-harness="panel"] input[type=range]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,s);i.dispatchEvent(new Event('input',{bubbles:true}))},v);
const film=async(name,f)=>{const t0=Date.now();for(let i=0;i<9;i++){const at=i*(name.endsWith('c')?430:330);await p.waitForTimeout(Math.max(0,at-(Date.now()-t0)));await p.screenshot({path:S+name+i+'.png',clip:{...f,height:330}})}};
for(const size of ['Phone 360','Desktop']){
 await slow('0');await p.evaluate(t=>[...document.querySelectorAll('[data-harness="panel"] button')].find(b=>b.innerText.trim().startsWith(t)).click(),size);await p.waitForTimeout(1000);const f=await p.locator(F).boundingBox();const n=size[0];
 await click('Library');await p.waitForTimeout(1200);await slow('3');await p.waitForTimeout(200);
 await click('Reveal');await film('t'+n+'a',f);await p.waitForTimeout(1500);await click('Close');await film('t'+n+'b',f);await p.waitForTimeout(1500);
 if(1){await click('Audiobooks');await film('t'+n+'c',f);await p.waitForTimeout(2500);await click('Close');await p.waitForTimeout(3500);await click('Music');await p.waitForTimeout(3500);await click('Close');await p.waitForTimeout(3000)}

 if(n==='P'){await slow('0');await click('Reveal');await p.waitForTimeout(900);await slow('3');for(const [who,l] of [['chip','Songs'],['multi','Pop']]){const at=()=>p.evaluate(([F,l])=>{const e=[...document.querySelector(F).querySelectorAll('button')].find(e=>e.offsetWidth&&e.innerText.trim().endsWith(l));return e?getComputedStyle(e).backgroundColor+' '+getComputedStyle(e).color:'none'},[F,l]);const o=[await at()];await p.evaluate(([F,l])=>[...document.querySelector(F).querySelectorAll('button')].find(e=>e.offsetWidth&&e.innerText.trim().endsWith(l)).click(),[F,l]);for(let i=0;i<7;i++){await p.waitForTimeout(250);o.push(await at())}console.log(who,o.join(' > '));await p.waitForTimeout(4000)}}
}}finally{await b.close()}
