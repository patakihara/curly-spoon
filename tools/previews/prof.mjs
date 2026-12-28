import pw from 'playwright';
const S='.out';
const b=await pw.chromium.launch();
try{
const p=await b.newPage({viewport:{width:1300,height:1000}});
const c=await p.context().newCDPSession(p);await c.send('Profiler.enable');await c.send('Profiler.setSamplingInterval',{interval:1000});await c.send('Profiler.start');
await p.goto('file://'+S+'/out-previews/index.html#components');await p.waitForTimeout(8000);
const {profile}=await c.send('Profiler.stop');
const self=new Map();const byId=new Map(profile.nodes.map(n=>[n.id,n]));const dt=profile.timeDeltas;profile.samples.forEach((id,i)=>{const n=byId.get(id),k=n.callFrame.functionName+':'+n.callFrame.lineNumber;self.set(k,(self.get(k)||0)+(dt[i]||0));});
console.log([...self].sort((a,b)=>b[1]-a[1]).slice(0,30).map(([k,v])=>(v/1000|0)+' '+k).join('\n'));
}finally{await b.close();}
