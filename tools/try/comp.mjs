import pw from 'playwright';
const [html,out,page='components',w='1440',cs='dark']=process.argv.slice(2);
const b=await pw.chromium.launch();const p=await b.newPage({viewport:{width:+w,height:1000},colorScheme:cs});
p.on('pageerror',e=>console.log('ERR',e.message));p.on('console',m=>{if(m.type()==='error')console.log('CON',m.text().slice(0,300))});
await p.goto('file://'+html+'#'+page);await p.waitForTimeout(5000);
const h=await p.evaluate(()=>document.querySelector('.bn-main').scrollHeight);console.log('height',h);
for(let y=0,i=0;y<h&&i<30;y+=1000,i++){await p.evaluate(y=>document.querySelector('.bn-main').scrollTop=y,y);await p.waitForTimeout(700);await p.screenshot({path:`${out}-${String(i).padStart(2,'0')}.png`})}
await b.close();
