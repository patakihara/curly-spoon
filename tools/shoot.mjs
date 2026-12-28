import pw from 'playwright';
// node shoot.mjs <html> <outdir> <phone|desk> <dark|light> <group 1|2>
const [html,out,size,cs,names]=process.argv.slice(2);
const P='>';   // '>x' presses the panel button x; '=x' types x; otherwise taps the label x inside the frame
const pl=['Library','Blue Hours','Play','Open Now playing'];
const G={1:{browse:[],lib:['Library'],libOpen:['Library','Reveal back layer'],album:['Library','Blue Hours'],artist:['Library','Blue Hours','Kofi Asante'],episode:['Why we dream'],search:['Search','Search','=blu'],menu:['Library','Reveal back layer','Sort by'],more:['Library','Reveal back layer','More']},
 2:{player:pl,upnext:[...pl,'Up next'],lyrics:[...pl,'Lyrics'],related:[...pl,'Related'],mini:['Library','Blue Hours','Play'],drawer:['Open menu'],settings:['Open menu','Settings'],playback:['Open menu','Settings','Playback'],look:['Open menu','Settings','Appearance'],dialog:['>Open dialog'],snack:['>Show snackbar'],signin:['Account','Sign out'],account:['Account']}};
const light=['browse','libOpen','album','artist','player','upnext','settings','menu','snack','dialog','search','mini'];
const b=await pw.chromium.launch();try{const p=await b.newPage({viewport:{width:1440,height:1100},colorScheme:cs});await p.goto('file://'+html);p.on('pageerror',e=>console.log('ERR',e.message));
const F='[data-harness="frame"] > [data-harness="frame"]';
for(const [name,acts] of names.split(',').map(n=>[n,{...G[1],...G[2]}[n]])){ if(cs==='light'&&!light.includes(name))continue;
const t0=Date.now();await p.evaluate(()=>{try{localStorage.clear()}catch(e){}});await p.goto('file://'+html,{waitUntil:'load'});await p.waitForFunction(()=>[...document.querySelectorAll('[data-harness="panel"] button')].length>3,null,{timeout:20000});await p.waitForTimeout(2200);
await p.evaluate(t=>[...document.querySelectorAll('[data-harness="panel"] button')].find(b=>b.innerText.trim().startsWith(t)).click(),size==='phone'?'Phone 360':'Desktop 1100');await p.waitForTimeout(700);
for(const n of acts){ if(n[0]==='>'){await p.evaluate(t=>[...document.querySelectorAll('[data-harness="panel"] button')].find(b=>b.innerText.trim()===t).click(),n.slice(1));await p.waitForTimeout(800);continue}
 if(n[0]==='='){await p.keyboard.type(n.slice(1));await p.waitForTimeout(800);continue}
 let r;for(let k=0;k<6&&!r;k++){if(k)await p.waitForTimeout(700);r=await p.evaluate(([F,n])=>{for(const e of document.querySelector(F).querySelectorAll('[aria-label],button,[role=button],[role^=menuitem],input,[role=tab]')){const r=e.getBoundingClientRect(),x=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2),l=e.getAttribute('aria-label')||e.innerText.trim()||e.placeholder||'';if(l.startsWith(n)&&x&&e.contains(x))return[r.x+r.width/2,r.y+r.height/2]}},[F,n]);}
 if(!r){console.log('MISS',name,n);continue}await p.mouse.click(...r);await p.waitForTimeout(900)}
await p.mouse.move(0,0);await p.waitForTimeout(500);await p.locator(F).screenshot({path:`${out}/${size}-${cs}-${name}.png`});console.log(name,Date.now()-t0)}
}finally{await b.close()}
