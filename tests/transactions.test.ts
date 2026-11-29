import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
import {boundedTransaction} from '../packages/engine/src/transaction.ts';
import {Journal} from '../packages/engine/src/state.ts';
import {createRuntime} from '../packages/engine/src/server.ts';
test('large transactions retain bounded metadata without clearing history',()=>{
 const j=new Journal(10000,'00000000-0000-4000-8000-000000000007');
 j.add({transactionId:'previous'});
 const entry=boundedTransaction({transactionId:'large',virtualHost:'default',outcome:'HTTP',status:200,durationMs:1,request:{method:'POST',path:'/items',headers:{authorization:'synthetic-secret'},body:'x'.repeat(20000)},response:{status:200,body:'y'.repeat(20000),headers:{'set-cookie':'synthetic-cookie'}}},1024);
 j.add(entry);const p=j.read();assert.equal(p.entries.length,2);assert.ok(p.entries[1].truncation.omitted.includes('request.body'));assert.ok(p.entries[1].truncation.omitted.includes('response.body'));assert.ok(Buffer.byteLength(JSON.stringify(p.entries[1]))<=1024);assert.ok(!JSON.stringify(p).includes('synthetic-secret'));assert.ok(!JSON.stringify(p).includes('synthetic-cookie'));assert.equal(p.gap,false);
});
test('journal records successful and rejected calls and supports correlated lookup',async()=>{
 const r=await createRuntime('arenas/example'),ports=await r.start(),base='http://127.0.0.1:'+ports.apiPort,m='http://127.0.0.1:'+ports.managementPort;
 try{
 assert.equal((await fetch(base+'/items',{method:'POST',headers:{'content-type':'application/json',authorization:'synthetic-secret','test-uuid':'synthetic-test'},body:JSON.stringify({name:'synthetic-item'})})).status,201);
 assert.equal((await fetch(base+'/items',{headers:{'virtual-client':'unknown'}})).status,409);
 assert.equal((await fetch(base+'/missing?foo=bar')).status,404);
 assert.equal((await fetch(base+'/items',{method:'POST',headers:{'content-type':'application/json'},body:'{'})).status,400);
 const p=await(await fetch(m+'/transactions')).json();assert.equal(p.entries.length,4);const [ok,unknown,missing,invalid]=p.entries;
 assert.equal(ok.outcome,'HTTP');assert.equal(ok.request.headers.authorization,'[redacted]');assert.equal(ok.response.status,201);assert.equal(ok.request.body.name,'synthetic-item');assert.equal(unknown.outcome,'REJECTED');assert.equal(unknown.virtualClient,'unknown');assert.equal(missing.request.query.foo,'bar');assert.equal(invalid.request.path,'/items');assert.equal(invalid.outcome,'REJECTED');
 const detail=await(await fetch(m+'/transactions/'+ok.transactionId)).json();assert.equal(detail.id,ok.id);
 const logs=await(await fetch(m+'/logs?transactionId='+ok.transactionId)).json();assert.ok(logs.entries.some((e:any)=>e.event==='REQUEST_FINISHED'));assert.ok(logs.entries.every((e:any)=>e.transactionId===ok.transactionId));assert.ok(!JSON.stringify(logs).includes('synthetic-item'));
 const filtered=await(await fetch(m+'/transactions?outcome=REJECTED&status=409')).json();assert.equal(filtered.entries.length,1);assert.equal(filtered.entries[0].transactionId,unknown.transactionId);
 }finally{await r.close()}
});
test('journal distinguishes hook drop, interception timeout, client disconnect and host cancellation',async()=>{
 const r=await createRuntime('arenas/example'),ports=await r.start(),url='http://127.0.0.1:'+ports.apiPort+'/items';
 try{
 r.controls.add({phase:'BEFORE',remainingMatches:1,action:{type:'DROP'}});
 await assert.rejects(fetch(url));
 r.controls.add({phase:'BEFORE',remainingMatches:1,action:{type:'INTERCEPT',timeoutMs:20}});
 assert.equal((await fetch(url)).status,504);
 const host=r.hosts.create();r.hosts.associate(host.id,'synthetic-client');
 r.controls.add({phase:'BEFORE',virtualHost:host.id,action:{type:'INTERCEPT'}});
 const abort=new AbortController();const call=fetch(url,{signal:abort.signal,headers:{'virtual-client':'synthetic-client'}}).catch(()=>null);
 for(let i=0;i<100&&!r.controls.pending.size;i++)await wait(10);assert.equal(r.controls.pending.size,1);abort.abort();await call;
 for(let i=0;i<100&&r.controls.pending.size;i++)await wait(10);
 const call2=fetch(url,{headers:{'virtual-client':'synthetic-client'}}).catch(()=>null);
 for(let i=0;i<100&&!r.controls.pending.size;i++)await wait(10);assert.equal(r.controls.pending.size,1);r.hosts.remove(host.id);await call2;
 const p=r.transactions.read().entries;assert.deepEqual(p.map(e=>e.outcome),['HOOK_DROP','INTERCEPTION_TIMEOUT','CLIENT_DISCONNECTED','HOST_CANCELLED']);assert.equal(p[0].hookDecisions[0].action,'DROP');assert.equal(p[1].hookDecisions[0].reason,'INTERCEPTION_TIMEOUT');assert.equal(p[3].virtualHost,host.id);assert.equal(p[3].response,null);
 }finally{await r.close()}
});

test('configured request and handler response limits are independent of journal retention',async()=>{
 const keys=['REQUEST_BODY_BYTES','HANDLER_RESPONSE_BYTES','TRANSACTION_BYTES','TRANSACTION_ENTRY_BYTES'];const previous=keys.map(k=>process.env[k]);
 process.env.REQUEST_BODY_BYTES='64';process.env.HANDLER_RESPONSE_BYTES='16';process.env.TRANSACTION_BYTES='10000';process.env.TRANSACTION_ENTRY_BYTES='2000';
 try{const r=await createRuntime('arenas/example'),ports=await r.start(),url='http://127.0.0.1:'+ports.apiPort+'/items';
 try{assert.equal((await fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name:'x'.repeat(100)})})).status,413);
 assert.equal((await fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name:'x'.repeat(30)})})).status,500);
 assert.equal(r.transactions.read().maxBytes,10000);assert.equal(r.transactions.read().entries.length,2);
 }finally{await r.close()}
 }finally{keys.forEach((k,i)=>{if(previous[i]===undefined)delete process.env[k];else process.env[k]=previous[i]})}
});
