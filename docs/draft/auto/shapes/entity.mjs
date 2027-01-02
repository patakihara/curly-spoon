// What an entity must have: rules about the parts of a thing, tried on every schema of today's repo.
//   node entity.mjs [-v]      reads api/contracts.js, api/api.d.ts (through the TypeScript compiler) and app/app-config.json
import { createRequire } from 'node:module'; const R='/home/user/curly-spoon/', ts=createRequire('/opt/node-tools/')('typescript');
import { readFileSync } from 'node:fs';
const { resolvedSchemas, SCHEMAS, INTENT_TS } = await import(R+'api/contracts.js');
const app=JSON.parse(readFileSync(R+'app/app-config.json','utf8')), V=process.argv.includes('-v');
const f=R+'api/api.d.ts', prog=ts.createProgram([f],{strict:true,noEmit:true,skipLibCheck:true}), ch=prog.getTypeChecker(), src=prog.getSourceFile(f);
const decl={}; src.forEachChild(n=>{ if((ts.isInterfaceDeclaration(n)||ts.isTypeAliasDeclaration(n))) decl[n.name.text]=n; });
const S=resolvedSchemas(); const pas=s=>s[0].toUpperCase()+s.slice(1);
// fields of a type: name → {type text, optional}. A union: every member's
export function fields(name){ const base=name.replace(/<.*/,''), n=decl[base]; if(!n) return {}; const t=ch.getTypeAtLocation(n.name); const out={};
  for(const m of t.isUnion()?t.types:[t]) for(const p of m.getProperties()){ const pt=ch.getTypeOfSymbolAtLocation(p,src); const d=p.declarations&&p.declarations[0]; out[p.name]={opt:!!(p.flags&ts.SymbolFlags.Optional),text:d&&d.type?d.type.getText():ch.typeToString(pt)}; } return out; }
const changes={}; for(const [n,d] of Object.entries(decl)){ if(!ts.isInterfaceDeclaration(d)||!d.heritageClauses) continue; for(const h of d.heritageClauses) for(const t of h.types) if(t.expression.getText()==='AsksToChange'){ const type=(d.members.find(m=>m.name&&m.name.getText()==='type')||{}).type; changes[n]={fields:t.typeArguments[0].getText().split('|').map(x=>x.trim().replace(/'/g,'')),types:type?type.getText().split('|').map(x=>x.trim().replace(/'/g,'')):[]}; } }
// where a thing's state is named in AsksToChange
const stateName=id=>({sheetLayer:'layer',drawerLayer:'layer',fullscreenLayer:'layer'}[id]||id);
const reach=(id)=>{ const o=[stateName(id)]; if(/Page$/.test(id)) o.push('page'); if(id==='playerPage') o.push('appBarPage'); return o; };
const E={}; for(const [id,s] of Object.entries(S)) E[id]={config:fields(s.entity.config||''),data:fields(s.entity.data||''),state:fields(s.entity.state||''),policy:fields(s.entity.statePolicy||''),computed:Object.fromEntries(Object.entries(s.entity.computed).map(([k,t])=>[k.replace('?',''),{text:t,opt:k.endsWith('?')}])),needs:Object.fromEntries(Object.entries(s.needs).map(([k,t])=>[k.replace('?',''),{text:t,opt:k.endsWith('?')}]))};
const rep=(t,tested,bad,note)=>{ console.log(`\n${bad.length?'BROKEN':'HOLDS '} ${t}\n   tested ${tested}, broken ${bad.length}${note?' · '+note:''}`); if(bad.length) console.log('   '+bad.join('\n   ')); };
let n,b;
// 1 state ↔ policy
n=0;b=[]; for(const [id,e] of Object.entries(E)){ for(const k in e.policy){ n++; if(!(k in e.state)) b.push(id+': policy of '+k+', which is no state'); }
  for(const k in e.state){ n++; if(!(k in e.policy)) b.push(`${id}.${k}: no policy`); else if(e.policy[k].opt&&!e.state[k].opt) b.push(`${id}.${k}: its policy may be missing, the state not`);} }
rep('1. Every state field has a policy of the same name, and every policy a state field',n,b);
// 2 state ↔ intent or reaction
const reacted={}; // thing.field → reactions written anywhere in the config
const polWalk=(o,at)=>{ if(!o||typeof o!=='object') return; if('default' in o||Array.isArray(o.reactions)){ (reacted[at]??=[]).push(...(o.reactions||[])); return; } for(const k in o) polWalk(o[k],at+'.'+k); };
const sp=app.statePolicies; polWalk(sp.back,'backLayer'); polWalk(sp.front,'frontLayer'); polWalk(sp.appBar,'appBarPage'); polWalk(app.navigation.statePolicy,'navigation');
const pages=[...app.decks.map(d=>d.page),...app.layers.flatMap(l=>l.pages.set),...Object.values(app.pages||{}),...(app.session?.gates||[]).map(g=>g.page)];
for(const p of pages){ const q=p.statePolicy||{}; polWalk(q.back,'backLayer'); polWalk(q.front,'frontLayer'); polWalk(q.sheet,'pageSheet'); if(q.scroll) polWalk(q.scroll,'appBarPage.scroll'); for(const k in q.params||{}) polWalk(q.params[k],'page.params'); }
for(const l of app.layers) polWalk(l.statePolicy,'layer'); for(const d of app.decks) polWalk(d.statePolicy,'deck');
const everyone=new Set(['BackIntent','NavigateUrlIntent','RestoreIntent']);
const askers=field=>Object.entries(changes).filter(([i,c])=>!everyone.has(i)&&c.fields.includes(field)).flatMap(([,c])=>c.types);
n=0;b=[]; for(const [id,e] of Object.entries(E)) for(const k in e.state){ n++; const fs=reach(id).map(r=>r+'.'+k); const a=fs.flatMap(askers), r=fs.flatMap(x=>reacted[x]||[]); if(!a.length&&!r.length) b.push(`${id}.${k}: nothing says what changes it`); }
rep('2. Every state field has an intent or a reaction that changes it',n,b,'not counting back, navigateUrl and restore, which may change anything');
// 3 intents of the contract ↔ own state
const typeOf=i=>(changes[INTENT_TS[i]]||{fields:[]}).fields; n=0;b=[]; const extra=[];
for(const [id,s] of Object.entries(S)){ for(const i of s.contract.intents){ n++; if(i==='action'){ if(!('action' in E[id].config)) b.push(`${id}: ${i} is not a config field`); continue; }
    const fs=typeOf(i), mine=reach(id); if(!fs.some(x=>mine.includes(x.split('.')[0]))) b.push(`${id} asks for ${i}: changes ${fs.filter(x=>x!=='StateField').join(', ')||'?'}`); }
  for(const k in E[id].state) for(const r of reach(id)) for(const a of askers(r+'.'+k)) if(!s.contract.intents.includes(a)) extra.push(`${id} ← ${a} (${k})`); }
rep('3. What a thing may ask for changes its own state',n,b); console.log('   the other way: '+extra.length+' intents change a thing but are not in its contract'+(V?':\n   '+[...new Set(extra)].join('\n   '):''));
// 4 one name, one part
n=0;b=[]; for(const [id,e] of Object.entries(E)){ const seen={}; for(const p of ['config','data','state','computed','needs']) for(const k in e[p]){ n++; (seen[k]??=[]).push(p); } for(const k in seen) if(seen[k].length>1&&k!=='statePolicy') b.push(`${id}.${k}: ${seen[k].join(' + ')}`); }
rep('4. A name stands in one part only (else "same name" has two answers)',n,b);
// 5 children: config field holding another thing's config
const cfgOf={}; for(const [id,s] of Object.entries(S)) if(s.entity.config) cfgOf[s.entity.config]=id; Object.assign(cfgOf,{DialogConfig:'overlay',MenuConfig:'overlay',SnackbarConfig:'overlay',HeaderItemConfig:'headerItem',BodyItemConfig:'bodyItem',SharedButtonConfig:'button',AnyPageConfig:'page',AnyLayerConfig:'layer',ParamBindConfig:'paramControl',ParamPrefConfig:'paramControl',ItemData:'item',ParamItemConfig:'paramControl',DetailItemConfig:'detail'});
const holds=t=>[...new Set((t.match(/\b[A-Z]\w+\b/g)||[]).filter(x=>x in cfgOf).map(x=>cfgOf[x]))];
n=0;b=[]; const notcfg=[]; for(const [id,s] of Object.entries(S)){ const e=E[id]; for(const p of ['config','data']) for(const k in e[p]) if(holds(e[p][k].text).length){ n++; if(!(k in s.contract.slots)) b.push(`${id}.${p}.${k} holds ${holds(e[p][k].text)}, no child of that name`); }
  for(const [k,sl] of Object.entries(s.contract.slots)) if(!(k in e.config||k in e.data)) notcfg.push(`${id}.${k} ← ${sl.from.join(' + ')}`); }
rep("5. A field that holds another thing's config or data is a child of that name",n,b); console.log('   the other way: '+notcfg.length+' children are in no field of that name:\n   '+notcfg.join('\n   '));
// 6 nested state follows nested config
n=0;b=[]; for(const [id,e] of Object.entries(E)) for(const k in e.state){ const t=e.state[k].text; const m=/^(\w+)State$/.exec(t); if(!m) continue; n++; const c=e.config[k]; if(!c) b.push(`${id}.state.${k} (${t}) has no config field of that name`); else if(c.text!==m[1]+'Config') b.push(`${id}.state.${k}: config is ${c.text}`); }
rep("6. A thing's state stands inside its holder's state where its config stands in the holder's config",n,b);
// 7 state holds only what changes
n=0;b=[]; for(const [id,e] of Object.entries(E)) for(const k in e.state){ n++; if(/Config\b|^ItemData|TemplateId|NodeKey/.test(e.state[k].text)||k==='config') b.push(`${id}.state.${k}: ${e.state[k].text}`); }
rep('7. State holds no config, and nothing that never changes',n,[...new Set(b)]);
// 8 computed: written nowhere
n=0;b=[]; for(const [id,e] of Object.entries(E)) for(const k in e.computed){ n++; for(const p of ['config','data','state']) if(k in e[p]) b.push(`${id}.computed.${k}: also in ${p}${p==='data'?' (words to be worded)':''}`); }
const same=(a,bb)=>a===bb; for(const [id,s] of Object.entries(S)) if(Object.keys(s.entity.computed).length) for(const k in s.entity.computed){ const kk=k.replace('?',''); const used=Object.values(s.contract.props).some(p=>p==='computed.'+kk||p.startsWith('computed.'+kk+'.'))||JSON.stringify(s.contract.slots).includes('computed.'+kk); if(!used) b.push(`${id}.computed.${kk}: nobody reads it in a contract`); }
rep('8. Computed holds only what is written nowhere, and somebody gets it',n,b);
// 9 needs ↔ offers, same name
n=0;b=[]; for(const [id,s] of Object.entries(S)) for(const [k,sl] of Object.entries(s.contract.slots)) for(const [need,p] of Object.entries(sl.gives)){ n++; const last=[].concat(p).map(x=>x.split('.').pop()); if(!last.includes(need)) b.push(`${id}.${k}: ${need} ← ${[].concat(p).join(' | ')}`); }
rep('9. What is offered has the name of what is needed',n,b);
// 10 bases
console.log('\n10. Bases: what "must have" says now'); for(const id of Object.keys(SCHEMAS).filter(x=>SCHEMAS[x].base)) console.log(`   ${id}: config {${Object.keys(fields(SCHEMAS[id].entity.config)).join(', ')}} · contract ${JSON.stringify(SCHEMAS[id].contract.props||{})}`);
// 11 mandatory data fields ↔ dataTypes
n=0;b=[]; const must=Object.entries(E.item.data).filter(([,v])=>!v.opt).map(([k])=>k); for(const [t,d] of Object.entries(app.dataTypes)){ if(!('title' in d)) continue; for(const k of must){ n++; if(!(k in d)) b.push(`${t} has no ${k}`); } for(const k in d){ const x=d[k]; if(!(k in E.item.data)&&V) b.push(`(${t}.${k} is known only to the backend)`);} }
rep('11. A data type listed as items has all an item must have: '+must.join(' '),n,b);
export { E, S, changes, decl, ch, src };
// ── 12. intents: may a thing ask for whatever changes what it has or needs?
const carried={params:['page.params','page.pending'],param:['page.params','page.pending'],expanded:['backLayer.expanded'],activeDeck:['app.activeDeck'],findOpen:['frontLayer.find','appBarPage.find'],progress:['backLayer.scroll','appBarPage.scroll','frontLayer.scroll'],openMore:['backLayer.openMore'],positionMs:['player.positionMs']};
let hit=0,miss=[],sur=0; for(const [id,s] of Object.entries(S)){ const may=new Set(); for(const k in E[id].state) for(const r of reach(id)) askers(r+'.'+k).forEach(x=>may.add(x));
  for(const k in {...E[id].needs,...E[id].computed}) for(const x of carried[k]||[]) askers(x).forEach(y=>may.add(y));
  if('action' in E[id].config||'itemAction' in E[id].needs) may.add('action');
  for(const i of s.contract.intents) if(may.has(i)) hit++; else miss.push(id+': '+i); for(const m of may) if(!s.contract.intents.includes(m)) sur++; }
console.log(`\n12. "A thing may ask for whatever changes a state it has or needs": gives ${hit} of today's ${hit+miss.length}; not ${miss.join(', ')}; and ${sur} more that no contract has today`);
