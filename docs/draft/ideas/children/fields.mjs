// Every child field of flutter/api/schemas.ts, by where the child comes from. node fields.mjs
import {readFileSync} from 'node:fs';
const s=readFileSync(new URL('../../flutter/api/schemas.ts',import.meta.url),'utf8'), rows=[]; let thing='';
for(const l of s.split('\n')){ const t=/interface (\w+)/.exec(l); if(t) thing=t[1]; for(const m of l.matchAll(/(\w+)(\?)?: Child<(\w+), '([^']+)'>(\[\])?/g)) rows.push([thing,m[1],m[3],m[4]]); }
const sort=p=>p.startsWith('config.')?'config':/^\w+\.config\./.test(p)&&!p.startsWith('computed')?'config of something around':p.startsWith('data.')?'data':p.startsWith('state.')?'state':'computed';
const by={}; for(const r of rows) (by[sort(r[3])]??=[]).push(r);
console.log(rows.length,'child fields'); for(const [k,v] of Object.entries(by)) console.log(v.length,k+':',v.map(r=>`${r[0]}.${r[1]} (${r[3]})`).join(', '));
