import pw from 'playwright';
const [html,size,...acts]=process.argv.slice(2);
const b=await pw.chromium.launch();try{const p=await b.newPage({viewport:{width:1440,height:1000},colorScheme:'dark'});p.on('pageerror',e=>console.log('ERR',e.message));
await p.goto('file://'+html);await p.waitForTimeout(2500);const F='[data-harness="frame"] > [data-harness="frame"]';
console.log(await p.evaluate(()=>[...document.querySelectorAll('[data-harness="panel"] button, [data-harness="panel"] select')].map(b=>b.innerText.trim().replace(/\n/g,'/')).join(' | ')));
await p.evaluate(t=>[...document.querySelectorAll('[data-harness="panel"] button')].find(b=>b.innerText.trim().startsWith(t)).click(),size==='phone'?'Phone 360':'Desktop 1100');await p.waitForTimeout(1000);
const labels=()=>p.evaluate(F=>[...document.querySelector(F).querySelectorAll('[aria-label],button,[role=button],[role^=menuitem],input,[role=tab],[role=switch]')].filter(e=>{const r=e.getBoundingClientRect(),x=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return r.width&&x&&e.contains(x)}).map(e=>(e.getAttribute('aria-label')||e.innerText.trim()||e.placeholder||'').replace(/\n/g,'/').slice(0,30)).join(' | '),F);
console.log(await labels());
for(const n of acts){const r=await p.evaluate(([F,n])=>{for(const e of document.querySelector(F).querySelectorAll('[aria-label],button,[role=button],[role^=menuitem],input,[role=tab]')){const r=e.getBoundingClientRect(),x=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2),l=e.getAttribute('aria-label')||e.innerText.trim()||e.placeholder||'';if((l===n||l.startsWith(n))&&x&&e.contains(x))return[r.x+r.width/2,r.y+r.height/2]}},[F,n]);if(!r){console.log('MISS',n);continue}await p.mouse.click(...r);await p.waitForTimeout(900);console.log('--',n,':',await labels());}
}finally{await b.close()}
