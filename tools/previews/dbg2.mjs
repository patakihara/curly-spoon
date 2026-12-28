import pw from 'playwright';
const S='.out';
const b=await pw.chromium.launch();
try{
const p=await b.newPage({viewport:{width:1300,height:1000}});p.on('pageerror',e=>console.log('ERR',(e.stack||e.message).slice(0,900)));p.on('console',m=>console.log(m.text().slice(0,300)));
await p.goto('file://'+S+'/out-previews/index.html#components');await p.waitForTimeout(40000);
}finally{await b.close();}
