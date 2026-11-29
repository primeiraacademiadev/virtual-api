import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Statistics} from '../packages/engine/src/controls.ts';
import {createRuntime} from '../packages/engine/src/server.ts';
test('statistics exact totals and endpoint totals survive detail overflow',()=>{
 const s=new Statistics(1,'run');
 const a=s.begin({virtualHost:'a',operationId:'items',virtualClient:'a',testUuid:'one'});
 const b=s.begin({virtualHost:'b',operationId:'items',virtualClient:'b',testUuid:'two'});
 const c=s.begin({virtualHost:'b',operationId:'other'});
 assert.equal(s.snapshot().pending,3);a(200,10,'HTTP');a(500,100,'ENGINE_ERROR');b(null,20,'HOOK_DROP');c(409,30,'REJECTED');
 const p=s.snapshot();assert.equal(p.requests,3);assert.equal(p.completed,3);assert.equal(p.pending,0);assert.equal(p.overflow,2);assert.equal(p.groups.length,1);assert.equal(p.exact,true);assert.equal(p.averageMs,20);assert.equal(p.minMs,10);assert.equal(p.maxMs,30);assert.equal(p.drops,1);assert.deepEqual(p.statuses,{200:1,409:1});assert.deepEqual(p.outcomes,{HTTP:1,HOOK_DROP:1,REJECTED:1});
 const e=s.snapshot({operationId:'items'});assert.equal(e.exact,true);assert.equal(e.requests,2);assert.equal(e.averageMs,15);
 const h=s.snapshot({virtualHost:'a'});assert.equal(h.requests,1);assert.equal(h.exact,false);assert.equal(h.endpoints.length,1);
 assert.equal(s.snapshot({virtualHost:'b'}).requests,0);assert.equal(s.snapshot({virtualHost:'b'}).exact,false);
});
test('HTTP statistics include rejected calls, match SSE and survive reconnect',async()=>{
 const r=await createRuntime('arenas/example'),ports=await r.start(),url='http://127.0.0.1:'+ports.apiPort,m='http://127.0.0.1:'+ports.managementPort;
 const get=async(path:string)=>await(await fetch(m+path)).json();
 const frame=async(path:string)=>{const abort=new AbortController();const res=await fetch(m+path,{signal:abort.signal});const reader=res.body!.getReader();try{const decoder=new TextDecoder();let b='';while(!b.includes('\n\n')){const part=await reader.read();assert.equal(part.done,false);b+=decoder.decode(part.value,{stream:true})}return JSON.parse(b.split('\n\n')[0].split('\n').find(x=>x.startsWith('data: '))!.slice(6))}finally{abort.abort();await reader.cancel().catch(()=>{})}};
 try{
 assert.equal((await fetch(url+'/items')).status,200);
 assert.equal((await fetch(url+'/items',{headers:{'virtual-client':'unknown'}})).status,409);
 assert.equal((await fetch(url+'/missing')).status,404);
 const p=await get('/statistics');assert.equal(p.requests,3);assert.equal(p.completed,3);assert.equal(p.outcomes.REJECTED,2);assert.equal(p.statuses[409],1);
 const filter='?operationId=listItems';assert.deepEqual(await frame('/statistics/stream'+filter),await get('/statistics'+filter));
 assert.equal((await fetch(url+'/items')).status,200);
 const next=await frame('/statistics/stream'+filter);assert.equal(next.requests,3);assert.deepEqual(next,await get('/statistics'+filter));assert.equal(next.runId,p.runId);
 }finally{await r.close()}
});
