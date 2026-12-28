import pw from 'playwright';
const [html,out,size='phone']=process.argv.slice(2);const b=await pw.chromium.launch();const x=await b.newContext({viewport:size==='phone'?{width:412,height:2400}:{width:1440,height:2400},hasTouch:true});const p=await x.newPage();p.on('pageerror',e=>console.log('ERR',e.message));
await p.goto('file://'+html);await p.waitForTimeout(2500);await p.evaluate(d=>[...document.querySelectorAll('[data-harness="panel"] button')].find(b=>b.innerText.trim().startsWith(d)).click(),size==='phone'?'Phone 360':'Desktop 1100');await p.waitForTimeout(900);
const F='[data-harness="frame"] > [data-harness="frame"]',bx=await p.locator(F).boundingBox();
await p.mouse.move(bx.x+bx.width*.5,bx.y+bx.height*.6);await p.mouse.wheel(0,260);await p.waitForTimeout(700);
const it=await p.evaluate(F=>{const i=[...document.querySelectorAll(F+' [data-item-id]')].find(i=>i.innerText.includes('Maren Holt')&&i.checkVisibility());const r=i.getBoundingClientRect();return[r.x+r.width/2,r.y+30]},F);console.log('tap',it);await p.mouse.click(...it);await p.waitForTimeout(1500);
await p.locator(F).getByText('Songs',{exact:true}).last().click();await p.waitForTimeout(900);
const c=await x.newCDPSession(p);
const st=()=>p.evaluate(F=>{const s=document.querySelector(F+' [data-scroller]'),f=document.querySelector(F+' [data-piece="frontLayer"]').getBoundingClientRect();return 'front top '+Math.round(f.top-document.querySelector(F).getBoundingClientRect().top)+' scroll '+Math.round(s.scrollTop)},F);
const swipe=async(x,y,dx,dy)=>{const T=(t,k)=>c.send('Input.dispatchTouchEvent',{type:t,touchPoints:t==='touchEnd'?[]:[{x:bx.x+x+dx*k,y:bx.y+y+dy*k}]});await T('touchStart',0);for(let k=1;k<=10;k++){await T('touchMove',k/10);await p.waitForTimeout(16)}await T('touchEnd');await p.waitForTimeout(500)};
const W=bx.width;
await p.mouse.move(bx.x+W*.5,bx.y+384);
const r=await p.evaluate(F=>{let el=document.querySelector(F);const k=Object.keys(el).find(k=>k.startsWith('__reactFiber'));let f=el[k],best=null;while(f){const n=f.stateNode;if(n&&n.logic&&n.logic.collapseScroll)best=n.logic;if(n&&n.collapseScroll)best=n;f=f.return}
 const L=best;if(!L)return 'no shell';const RD=(window.ReactDOM||{});const T={};const wrap=(n)=>{const o=L[n].bind(L);L[n]=(...a)=>{const t=performance.now();const r=o(...a);T[n]=(T[n]||0)+performance.now()-t;T[n+'#']=(T[n+'#']||0)+1;return r}};['renderVals','tree','drawn','didUpdate'].forEach(wrap);
 const P=L.__host.constructor.prototype,rr=P.render,N={},D={};P.render=function(){const t=performance.now();const r=rr.call(this);N[this.__name]=(N[this.__name]||0)+1;D[this.__name]=(D[this.__name]||0)+performance.now()-t;return r};
 const sc=P.shouldComponentUpdate,why={};P.shouldComponentUpdate=function(n,s){const r=sc.call(this,n,s);if(r){const k=Object.keys(n).filter(k=>n[k]!==this.props[k]&&k!=='__hostStyle');const w=this.__name+': '+(s!==this.state?'STATE ':'')+k.slice(0,6).join(',');why[w]=(why[w]||0)+1}return r};
 L.barMoved();RD.flushSync&&RD.flushSync(()=>{});const t0=performance.now();L.model.dispatch({type:'scroll',top:33});RD.flushSync(()=>L.barMoved());const ms=performance.now()-t0;
 return JSON.stringify({ms,total:Object.values(N).reduce((a,b)=>a+b),N:Object.fromEntries(Object.entries(N).sort((a,b)=>b[1]-a[1]).slice(0,25)),D:Object.fromEntries(Object.entries(D).sort((a,b)=>b[1]-a[1]).slice(0,8).map(([k,v])=>[k,+v.toFixed(1)])),why:Object.entries(why).sort((a,b)=>b[1]-a[1]).slice(0,30)},null,0)},F);console.log(r);await b.close();
