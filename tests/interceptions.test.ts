import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
import {Controls} from '../packages/engine/src/controls.ts';
import {createRuntime} from '../packages/engine/src/server.ts';
const status=(n:number)=>(e:any)=>e.status===n;
const ctx=()=>({virtualHost:'default',operationId:'createItem',request:{method:'POST'},meta:{virtualHost:'default'},applied:[],hookDecisions:[]});
test('invalid resolutions leave interception pending; valid resolution wins exactly once',async()=>{
 const c=new Controls(()=>{});c.add({phase:'BEFORE',action:{type:'INTERCEPT'}});
 const call=c.apply('BEFORE',ctx(),undefined,new AbortController().signal);const id=[...c.pending.keys()][0];
 for(const action of [null,{}, {type:'RESPONSE',status:101},{type:'RESPONSE',status:200,headers:{'x-test':'bad\nvalue'}},{type:'RESPONSE',status:200,headers:{'content-length':'1'}},{type:'RESPONSE',status:204,body:{}},{type:'CONTINUE',body:{}},{type:'RESPONSE',status:200,reason:'INTERCEPTION_TIMEOUT'}])assert.throws(()=>c.resolve(id,action as any),status(400));
 assert.equal(c.pending.size,1);c.resolve(id,{type:'RESPONSE',status:418,headers:{'x-test':'yes'},body:{unexpected:true}});
 assert.throws(()=>c.resolve(id,{type:'DROP'}),status(404));assert.deepEqual(await call,{type:'RESPONSE',status:418,headers:{'x-test':'yes'},body:{unexpected:true}});
});
test('pending capacity, timeout and disconnect release slots',async()=>{
 const c=new Controls(()=>{},30,{maxPending:1});c.add({phase:'BEFORE',action:{type:'INTERCEPT'}});
 const call=c.apply('BEFORE',ctx(),undefined,new AbortController().signal);const id=[...c.pending.keys()][0];
 await assert.rejects(c.apply('BEFORE',ctx(),undefined,new AbortController().signal),status(507));
 assert.equal((await call).reason,'INTERCEPTION_TIMEOUT');assert.equal(c.pending.size,0);assert.throws(()=>c.resolve(id,{type:'CONTINUE'}),status(404));
 const controller=new AbortController();const next=c.apply('BEFORE',ctx(),undefined,controller.signal);controller.abort();assert.equal((await next).type,'DROP');assert.equal(c.pending.size,0);
});
test('HTTP interception SSE, concurrent resolution, negative response and AFTER committed mutation',async()=>{
 const r=await createRuntime('arenas/example'),ports=await r.start(),url='http://127.0.0.1:'+ports.apiPort+'/items',m='http://127.0.0.1:'+ports.managementPort;
 const call=()=>fetch(url,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name:'synthetic'})});
 const pending=async()=>{for(let i=0;i<100&&!r.controls.pending.size;i++)await wait(10);assert.equal(r.controls.pending.size,1);return [...r.controls.pending.keys()][0]};
 const resolve=(id:string,body:any)=>fetch(m+'/interceptions/'+id,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
 try{
 r.controls.add({phase:'BEFORE',remainingMatches:1,action:{type:'INTERCEPT'}});
 const a=call(),id=await pending();const ac=new AbortController();const stream=await fetch(m+'/interceptions/stream?virtualHost=default',{signal:ac.signal});const reader=stream.body!.getReader();
 try{const frame=await reader.read();assert.ok(new TextDecoder().decode(frame.value).includes(id))}finally{ac.abort();await reader.cancel().catch(()=>{})}
 const resolution={type:'RESPONSE',status:418,headers:{'x-test':'synthetic'},body:{unexpected:7}};
 const results=await Promise.all([resolve(id,resolution),resolve(id,resolution)]);assert.deepEqual(results.map(x=>x.status).sort(),[204,404]);const response=await a;assert.equal(response.status,418);assert.equal(response.headers.get('x-test'),'synthetic');assert.deepEqual(await response.json(),{unexpected:7});assert.equal(r.hosts.get('default').db.collection('items').count(),0);
 r.controls.add({phase:'AFTER',remainingMatches:1,action:{type:'INTERCEPT'}});
 const b=call().then(()=>false,()=>true);const after=await pending();assert.equal(r.hosts.get('default').db.collection('items').count(),1);
 assert.equal((await resolve(after,{type:'DROP'})).status,204);assert.equal(await b,true);assert.equal(r.hosts.get('default').db.collection('items').count(),1);
 assert.ok(r.transactions.read().entries.some(x=>x.outcome==='HOOK_DROP'&&x.hookDecisions[0].phase==='AFTER'));
 }finally{await r.close()}
});
