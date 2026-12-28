// opens every card once: errors, rows, sideways overflow; screenshots the named ones
import pw from 'playwright';
const [html,out,part,shots='']=process.argv.slice(2);const b=await pw.chromium.launch();const p=await b.newPage({viewport:{width:1440,height:900},colorScheme:'dark'});
let at='';p.on('pageerror',e=>console.log('ERR',at,e.message));p.on('console',m=>{if(m.type()==='error')console.log('CON',at,m.text().slice(0,200))});
await p.goto('file://'+html+'#components');await p.waitForSelector('#button',{timeout:20000});await p.waitForTimeout(700);
const ids=await p.evaluate(()=>[...document.querySelectorAll('.cp-card')].map(e=>e.id));const [i,n]=part.split('/').map(Number);let k=0;
for(const id of ids.filter((_,x)=>x%n===i)){at=id;await p.evaluate(id=>document.getElementById(id).click(),id);await p.waitForTimeout(120);
 const r=await p.evaluate(()=>({rows:document.querySelectorAll('.cp-row').length,fixed:[...document.querySelectorAll('.cp-ctl>.cp-small')].map(e=>e.closest('.cp-row').querySelector('[title]').title)}));k++;
 if(!r.rows||r.fixed.length)console.log(id,JSON.stringify(r));if(shots.split(',').includes(id))await p.screenshot({path:`${out}-${id}.png`});
 await p.evaluate(()=>[...document.querySelectorAll('.cp-btn')].find(x=>x.innerText.includes('All comp')).click());await p.waitForSelector('#button')}
console.log(part,'cards',k,'of',ids.length);await b.close();
