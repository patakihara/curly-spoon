import pw from 'playwright';
const S='.out';
const b=await pw.chromium.launch();
try{
const p=await b.newPage({viewport:{width:1300,height:1000}});p.on('pageerror',e=>console.log('ERR',(e.stack||e.message).slice(0,900)));p.on('console',m=>m.type()==='error'&&console.log('CON',m.text().slice(0,300)));
const T=Date.now();await p.goto('file://'+S+'/out-previews/index.html#components');
await p.waitForFunction(()=>document.querySelector('.cp-ex'),null,{timeout:40000});console.log('first',Date.now()-T);
await p.waitForFunction(()=>document.querySelector('.cp-stage')&&!document.querySelector('.cp-stage .sc-host'),null,{timeout:40000});console.log('all',Date.now()-T);
await p.waitForTimeout(600);await p.screenshot({path:S+'/previews/overview.png'});
console.log(await p.evaluate(()=>[...document.querySelectorAll('.cp-card')].map(c=>c.id+(c.innerText.includes('Not used')?' NOTUSED':c.innerText.includes('Drawing')?'':' '+c.querySelectorAll('.cp-ex').length)).join(' · ')));
}finally{await b.close();}
