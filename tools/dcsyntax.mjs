import fs from 'fs';const d=process.argv[2];
for(const f of fs.readdirSync(d).filter(f=>f.endsWith('.dc.html'))){const t=fs.readFileSync(d+'/'+f,'utf8');const m=/data-dc-script[^>]*>([\s\S]*?)<\/script>/.exec(t);if(!m)continue;try{new Function('DCLogic','React',m[1]+';return Component')}catch(e){console.log(f,e.message);fs.writeFileSync(process.argv[3]||'/dev/null',m[1])}}
