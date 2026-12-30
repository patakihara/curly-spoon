// the whole lookup: from the innermost thing outwards, a name before its kind
const split=o=>Object.fromEntries(Object.entries(o||{}).flatMap(([k,v])=>k.split(', ').map(x=>[x,v])));
const BASE={playerPage:'appBarPage',sheetLayer:'layer',drawerLayer:'layer',fullscreenLayer:'layer'};
const holds=(w,env)=>!w||Object.entries(w).every(([k,v])=>env[k]===v);
const pick=(e,env)=>{const x=[].concat(e).map(y=>typeof y==='string'?{as:y}:y).find(y=>holds(y.when,env)); return x||null};
// words: what a thing is called, then what sort it is
function own(e,words,env){ const x=e===undefined?null:pick(e,env); if(!x)return []; const but=split(x.but), w=words.find(w=>w in but); const {but:_,when,...base}=x; return w?[base,{...base,inside:undefined,...pick(but[w],env)}]:[base]; }
export function lookup(draws,path,env){ // path: [{is:[contract…base last], words}] outermost first
  const scopes=[draws]; let at=null;
  path.forEach((t,i)=>{ const last=i===path.length-1;
    if(last){ for(let s=scopes.length-1;s>=0&&!at;s--) for(const c of t.is){ const l=own(scopes[s][c],t.words,env).pop(); if(l&&l.as){at=l;break;} } return; }
    const found=[]; for(const s of scopes) for(const c of [...t.is].reverse()) for(const e of own(s[c],t.words,env)) if(e.inside) found.push(e.inside);
    scopes.push(...found); });
  return at; }
const is=c=>BASE[c]?[c,BASE[c]]:[c];
export const envOf=at=>({layout:(at.env||{}).layout==='compact'?'narrow':'wide',navigation:at.state==='expanded'?'expanded':'folded'});
const pg=['backdropPage','appBarPage','playerPage'];
export function pathOf(at,pages){ const page=at.page;
  const wordsOf=c=>pg.includes(c)?[page]:c==='content'?[at.presentation||'?']:c==='item'?[at.layout]:c==='overlay'?[]:[];
  const p=at.param, kinds=p?[p.name,...(p.options&&p.type==='text'?['suggestions']:[]),...(p.axis?['tabs']:[]),p.type]:null;
  const mine={content:[at.presentation],item:[at.layout],contentState:[at.state],overlay:[at.name==='menu'?'rowMenu':at.name,at.overlay],paramControl:kinds||[]}[at.contract]||(pg.includes(at.contract)?[page]:[at.name]);
  return [...[...(at.within||[])].reverse().map(c=>({is:is(c),words:wordsOf(c).filter(Boolean)})),{is:is(at.contract),words:mine.filter(Boolean)}]; }
export {split,pick};
