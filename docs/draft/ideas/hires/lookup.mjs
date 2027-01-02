// the whole lookup: what the parent's tree says for this child, else the contract's default. Nothing further out is ever read.
import {readFileSync} from 'node:fs'; import {SCHEMAS} from '/home/user/curly-spoon/api/contracts.js';
export const J=JSON.parse(readFileSync(new URL('hires.json',import.meta.url))); const D=J.defaults;
export const childFields=c=>{const s=SCHEMAS[c]; return s?{...(s.extends?childFields(s.extends):{}),...((s.contract||{}).slots||{})}:{}};
const isMap=v=>v&&typeof v==='object'&&!Array.isArray(v)&&!v.bareComponent&&!v.like&&!v.by&&!v.words&&!v.first&&!v.send;
// → a tree { contract, bareComponent, … } · null: says nothing of this child
export function tree(v,child,log=[]){ if(v==null) return null;
  if(typeof v==='string'){ log.push(v); if(!J[v]) throw Error('no hire '+v); return tree(J[v],child,log); }
  if(v.by){ const k=String(child.of(v.by)); const x=k in v.is?v.is[k]:v.is.otherwise; const t=tree(x,child,log); return t&&v.contract?{...t,contract:v.contract}:t; }
  if(v.like){ const b=tree(v.like,child,log); if(!b) throw Error('like nothing '+v.like); const o={...b}; for(const [k,x] of Object.entries(v)) if(k!=='like'){ if(x===null) delete o[k]; else o[k]=isMap(x)&&isMap(b[k])?{...b[k],...x}:x; } return o; }
  if(v.bareComponent) return v;
  return tree(v[child.name]??v.rest,child,log); }
// a hire for another contract is passed over: two things may share a name
export function lookup(parent,field,child,log=[]){ // parent: its tree
  const t=parent&&field in parent&&!Array.isArray(parent[field])?tree(parent[field],child,log):null;
  if(t&&t.contract===child.contract) return {tree:t,from:'parent'}; log.push('default'); return {tree:tree(D[child.contract],child,log),from:'default'}; }
// what the child itself is
export const childOf=(n,pageId)=>{const a=n.at,p=a.param||{}; return {contract:a.contract,name:a.contract==='paramControl'?a.name??p.name:['backdropPage','appBarPage','playerPage'].includes(a.contract)?pageId(n):a.name,
  of:k=>({width:a.env.layout==='compact'?'narrow':'wide','$navigation.expanded':a.state==='expanded','$name':['backdropPage','appBarPage','playerPage'].includes(a.contract)?pageId(n):a.name,'$presentation':a.presentation,'$layout':a.layout,'$state':a.state,
    '$overlay':a.overlay,'$type':p.type,'$axis':!!p.axis,'$options':!!p.options,'$kind':a.kind||a.contract})[k]}; };
