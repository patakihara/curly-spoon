// more than the 58 scenes: what they never draw. Every overlay the config holds, every settings page, a shelf's own page, each choice's More
import * as E from '/home/user/curly-spoon/platforms/web/examples.js'; import {walk} from '/home/user/curly-spoon/core/contracts.js'; import {readFileSync} from 'node:fs';
export const failed=[];
export function more(mods){ const out={}, app=JSON.parse(readFileSync('/home/user/curly-spoon/app/app-config.json'));
  const env={mods,design:mods.design,dark:{matches:false,addEventListener(){}},comp:mods.comp,own:()=>null};
  const go=(id,base,f)=>{ try{ const h=E.runScene(base,env).host; f(h); const ns=[]; walk(h.tree(),n=>ns.push(n)); out[id]=ns; }catch(e){ failed.push(id+': '+e.message); } };
  const over=[]; (function w(o){ if(!o||typeof o!=='object')return; if(o.type==='openOverlay'&&o.overlay) over.push(o.overlay); Object.values(o).forEach(w); })(app);
  (function w(o){ if(!o||typeof o!=='object')return; if(['menu','dialog','snackbar'].includes(o.kind)&&o.blocking!==undefined) over.push(o); Object.values(o).forEach(w); })(app);
  over.forEach((o,i)=>{ for(const b of ['album','d:album','player']) go('+overlay '+(o.id||o.kind)+i+b,b,h=>h.model.dispatch({type:'openOverlay',overlay:o})); });
  for(const b of ['browse','d:rail']) go('+shelfPage '+b,b,h=>h.model.dispatch({type:'open',item:{id:'x1',title:'A shelf',subtitle:null,image:null,shape:'square',current:false,opens:{kind:'page',template:'shelfPage'}},origin:{deck:'browse'}}));
  for(const L of app.layers) for(const p of (L.pages.set||[])) for(const b of ['browse','d:rail']) go('+'+L.id+'/'+p.id+b,b,h=>{h.model.dispatch({type:'openLayer',layer:L.id}); if(p.id!==L.pages.base) h.model.dispatch({type:'openLayerPage',layer:L.id,page:p.id});});
  for(const [b,ps] of [['libraryOpen',['genre','kind','year','sort']],['d:libraryOpen',['genre','kind','year','sort']],['search',['q','in','view']]]) for(const n of ps) go('+more '+b+n,b,h=>h.model.dispatch({type:'openMore',name:n}));
  return out; }
