// library.json, written out as today's config → is it the same?
import {readFileSync} from 'node:fs'; import {imp,read} from './scenes.mjs';
const N=JSON.parse(readFileSync(new URL('library.json',import.meta.url))), C=JSON.parse(await read('app/app-config.json')), {writtenOut}=await imp('core/config.js');
const old=writtenOut(C).decks.find(d=>d.id==='library').page;
const P='params.', isP=k=>k in N.params;
const T=x=>typeof x==='string'?{text:x}:x;
const val=v=>v&&v.pref?{bind:'$prefs.'+v.pref}:typeof v==='string'&&isP(v)?{bind:P+v}:v;
const test=(k,v)=>k==='is'?cond(N.conditions[v]):k==='back'?{path:'back.expanded',equals:v==='open'}:k==='changed'?{any:v.map(x=>({derived:'changed',of:P+x,equals:true}))}:k==='filters'?{derived:'filters',equals:v}:k==='layout'?{env:'layout',equals:v==='narrow'?'compact':v}:{path:P+k,equals:v};
function cond(w){ if(w===undefined)return; if(typeof w==='string')w=N.conditions[w]; const l=[]; for(const [k,v] of Object.entries(w)) if(k==='not') for(const [a,b] of Object.entries(v)) for(const x of [].concat(b)) l.push({not:test(a,x)}); else l.push(test(k,v)); return l.length===1?l[0]:{all:l}; }
const text=x=>{ if(typeof x==='string')return{text:x}; if(x.if)return{if:cond(x.if),then:text(x.then),else:text(x.else)}; if(x.chosen)return{derived:'summary',of:P+x.chosen}; const{text:t,...args}=x; return Object.keys(args).length?{text:t,args:Object.fromEntries(Object.entries(args).map(([k,v])=>[k,val(v)]))}:{text:t}; };
const params={},pol={}; for(const [k,p] of Object.entries(N.params)){ const type=p.type||(p.many?'choices':'choice'); const o={type}; const def=p.default&&p.default.pref;
  if(p.options)o.options=typeof p.options==='string'?{dataSource:'options:'+p.options,params:{tab:{bind:'params.tab'}}}:Object.entries(p.options).map(([value,l])=>({value,label:T(l)}));
  if(p.label)o.label=text(p.label); if(p.inOrder)o.axis=true; o.motion=p.inOrder?'slide':'swap'; o.url=p.url??true; if(p.filter)o.filter=true; if(p.asks===false)o.data=false; if(def)o.defaultPref=def; if(p.apply)o.apply='onApply';
  if(p.range){o.range=true; if(Array.isArray(p.range)){[o.min,o.max]=p.range;o.step=1}} params[k]=o;
  pol[k]={default:def?null:p.many?[]:p.default,reactions:[],...(p.per?{scope:P+p.per}:{})}; }
const acts=d=>typeof d==='string'?{nav:{type:d}}:d.resetParams?{nav:{type:'resetParams',names:d.resetParams,page:{bind:'$here.page'}}}:{nav:{type:'switchDeck',deck:d.switchDeck,focus:d.focus}};
const W=c=>c?{when:c}:{};
const app={search:{label:'deck.search',do:{switchDeck:'search',focus:'q'},when:{back:'closed'}}};   // the same on Browse: one of the app's own
const ren={tabName:'tab',filterCount:'text'};
const item=n=>N.texts[n]?{kind:'text',name:ren[n],text:text(N.texts[n].text),...W(cond(N.texts[n].when))}:(b=>b?{kind:'button',name:n,label:text(b.label),action:acts(b.do),...W(cond(b.when))}:writtenOut({...C,decks:[],pages:{x:{kind:'appBar',header:{items:[{kind:'shared',name:n}]}}}}).pages.x.header.items[0])(N.buttons[n]||app[n]);
const row=n=>({controls:[{bind:n,...(N.params[n].more?{more:{}}:{})}],...W(cond(N.params[n].when))});
const F=N.front,c=F.content, by=g=>Object.entries(g.sort).map(([v,x])=>({by:'$item.'+x.by,key:x.as,when:{path:'params.sort',equals:v},...(x.index?{index:true}:{})}));
const play={player:{type:'playQueue',tracks:[{bind:'$item.track'}]}};
const S=C.statePolicies;
const mine={ id:'library',kind:'backdrop',title:T(N.title),params,
 back:{header:{items:N.back.header.map(item)},controls:N.back.controls.map(row),panel:N.back.panel.filter(isP).map(row),panelActions:N.back.panel.filter(n=>!isP(n)).map(item)},
 front:{header:{title:text(F.title),items:F.header.map(item)},collapse:{...F.opens,if:cond(F.opens.if)},content:{dataSource:'content:'+c.source,view:'view',params:Object.entries(c.with).map(([name,v])=>({name,value:val(v)})),
  presentations:[...['grid','list'].map(key=>({key,groups:by(c.group),itemAction:play})),...c.view.filter(v=>v.as).map(v=>({key:v.as,when:cond(v.when),groups:[{by:'$item.'+v.group,key:'value'}]}))],empty:text(c.empty),emptyAction:item(c.emptyAction)}},
 statePolicy:{params:pol,back:{...S.back,expanded:{default:false,reactions:[{on:{type:'paramReselect',name:N.back.toggledBy},set:'toggle'},...S.back.expanded.reactions]}},front:S.front}};
// the same however its keys and conditions are ordered; a nested `all` counts as one list
const flat=x=>x&&x.all?x.all.flatMap(flat):[x]; const canon=x=>Array.isArray(x)?x.map(canon):x&&typeof x==='object'?(x.all?{all:flat(x).map(y=>JSON.stringify(canon(y))).sort()}:Object.fromEntries(Object.entries(x).filter(([k,v])=>v!==undefined&&!(k==='scope'&&v===null)).sort(([a],[b])=>a<b?-1:1).map(([k,v])=>[k,k==='reactions'?v.map(y=>JSON.stringify(canon(y))).sort():canon(v)]))):x;
let d=0; const diff=(a,b,p)=>{ if(JSON.stringify(a)===JSON.stringify(b))return; if(a&&b&&typeof a==='object'&&typeof b==='object'){for(const k of new Set([...Object.keys(a),...Object.keys(b)]))diff(a[k],b[k],p+'.'+k)} else {d++;console.log(p,'NEW',JSON.stringify(a),'TODAY',JSON.stringify(b))}};
diff(canon(mine),canon(old),''); console.log(d,'differences');
