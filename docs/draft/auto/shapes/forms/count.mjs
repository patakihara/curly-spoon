// Really adds a field, a state and a child to each form, and has TypeScript say whether the contract got them. Counts the places touched.
import { readFileSync, writeFileSync, rmSync } from 'node:fs'; import { execSync } from 'node:child_process';
const add={ i:{field:['; hint?: Words'],state:["; pinned: State<boolean, 'togglePinned'>"],child:['; footer?: Header']},
 ii:{field:['; hint?: string','; hint?: Words'],state:['; pinned: boolean'," | 'togglePinned'",'; pinned: boolean','; pinned: StatePolicy<boolean>'],child:["; footer?: 'header'",'; footer?: Header']},
 iii:{field:[' hint?: Config<Words>;'],state:[" pinned: State<boolean, 'togglePinned'>;"],child:[' footer?: Config<Header>;']},
 iv:{field:['; hint?: Words'," | 'hint'"],state:['; pinned: boolean','; pinned: StatePolicy<boolean>'," | 'pinned'"," | 'togglePinned'"],child:['; footer?: Header'," | 'footer'"]},
 v:{field:['; hint?: Words'],state:['; pinned: boolean','; pinned: StatePolicy<boolean>'],child:['; footer?: Header']} };
const test={ i:{field:"ok<'hint' extends keyof ContractOf<FrontHeader>['props'] ? true : false>();",state:"ok<'pinned' extends keyof ContractOf<BackLayer>['props'] ? 'pinned' extends keyof PolicyOf<BackLayer> ? 'togglePinned' extends ContractOf<BackLayer>['intents'] ? true : false : false : false>();",child:"ok<'footer' extends keyof ContractOf<BackLayer>['children'] ? true : false>();"} }; test.iii=test.i;
test.ii={field:"ok<Holds<FrontHeader, FrontHeaderContract>>(); ok<'hint' extends keyof FrontHeaderContract['props'] ? true : false>();",state:"ok<Holds<BackLayer, BackLayerContract>>(); ok<PolicyFits<BackLayer['state'], BackLayerPolicy>>();",child:"ok<Holds<BackLayer, BackLayerContract>>();"};
test.iv={field:"ok<'hint' extends keyof ContractOf<FrontHeader, frontHeader> ? true : false>();",state:"ok<'pinned' extends keyof ContractOf<BackLayer, backLayer> ? true : false>();",child:"ok<'footer' extends keyof ContractOf<BackLayer, backLayer> ? true : false>();"};
test.v={field:"ok<'config.hint' extends Paths<FrontHeader> ? true : false>();",state:"ok<'state.pinned' extends Paths<BackLayer> ? true : false>();",child:"ok<'config.footer' extends Paths<BackLayer> ? true : false>();"};
const T='tsc --noEmit --strict --target es2022 --module esnext --moduleResolution bundler ';
for(const f of ['i','ii','iii','iv','v']){ const src=readFileSync(f+'.ts','utf8'), r=src.split(/\/\/§rating\n/)[1].split('//§')[0].trim(); const row=[];
  for(const k of ['field','state','child']) for(const miss of f==='ii'&&k!=='child'?[null,...add[f][k].map((_,i)=>i)]:[null]){ let n=0; const out=src.split(new RegExp(`\\s*/\\*\\+${k}\\*/`)).reduce((a,b)=>{ const t=n===miss?'':add[f][k][n]; n++; if(t===undefined) throw new Error(f+k); return a+t+b; });
    const body=out.split('\n').filter(l=>!/^ok<Same</.test(l)&&!/^const policy|^const p2|^\/\/ @ts-expect-error a state/.test(l)).join('\n')+'\n'+test[f][k]; writeFileSync('_t.ts',body); let good=true,msg=''; try{execSync(T+'_t.ts')}catch(e){good=false;msg=String(e.stdout).split('\n')[0]}
    if(miss===null) row.push(`${k} ${n}${good?'':' FAILS '+msg}`); else row.push(`  (${k} without place ${miss+1}: ${good?'NOT noticed':'noticed'})`); }
  console.log(f.padEnd(4),row.join(' · '),'· rating',r.length,'characters,',src.split('//§')[0].split('\n').length,'lines of rules'); } rmSync('_t.ts');
