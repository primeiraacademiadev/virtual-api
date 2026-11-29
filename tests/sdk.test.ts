import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
import {randomUUID} from 'node:crypto';
import {createRuntime} from '../packages/engine/src/server.ts';
import {VirtualApiClient,ManagementError} from '../packages/client-sdk/index.ts';

test('SDK standalone orchestration isolates parallel hosts and tears down even on failure',async()=>{
 const runtime=await createRuntime('arenas/example');
 try{
 const ports=await runtime.start(),sdk=new VirtualApiClient('http://127.0.0.1:'+ports.managementPort);
 const url='http://127.0.0.1:'+ports.apiPort+'/items';
 assert.equal((await sdk.health()).status,'ok');assert.equal((await sdk.project()).runId,(await sdk.health()).runId);
 assert.ok((await sdk.endpoints()).some(e=>e.id==='createItem'));assert.ok((await sdk.functions()).length);
 const worker=async(index:number)=>{
  const host=await sdk.createHost({name:'worker-'+index,ttlSeconds:60}),client=randomUUID(),testUuid=randomUUID();
  const filter={virtualHost:host.id};
  const call=(method='GET',data?:unknown)=>fetch(url,{method,signal:AbortSignal.timeout(10000),headers:{'virtual-client':client,'test-uuid':testUuid,'content-type':'application/json'},body:data===undefined?undefined:JSON.stringify(data)});
  try{
   await sdk.associate(host.id,client);assert.deepEqual(await sdk.clients(host.id),[client]);
   assert.equal((await sdk.extendTTL(host.id,10)).expiresAt,host.expiresAt!+10000);
   await sdk.insert(host.id,'items',{name:'seed-'+index});
   assert.equal((await sdk.count(host.id,'items')).count,1);
   assert.deepEqual(await sdk.findOne(host.id,'items'),{name:'seed-'+index});
   assert.equal((await sdk.update(host.id,'items',{name:'seed-'+index},{name:'updated-'+index})).count,1);
   const hook=await sdk.addHook({virtualHost:host.id,phase:'BEFORE',operationId:'createItem',remainingMatches:1,action:{type:'ERROR',status:503}});
   assert.equal((await sdk.hooks(filter))[0].id,hook.id);
   assert.equal((await call('POST',{name:'blocked'})).status,503);
   assert.equal((await sdk.explore(host.id,{clientId:client,operationId:'createItem',body:{name:'accepted-'+index},headers:{'test-uuid':testUuid}})).status,201);
   assert.deepEqual(await (await call()).json(),[{name:'updated-'+index},{name:'accepted-'+index}]);
   await sdk.addHook({virtualHost:host.id,phase:'BEFORE',operationId:'listItems',remainingMatches:1,action:{type:'INTERCEPT',timeoutMs:5000}});
   const pending=call();try{
    let items=await sdk.interceptions(filter);for(let i=0;!items.length&&i<100;i++){await wait(10);items=await sdk.interceptions(filter)}
    assert.equal(items.length,1);await sdk.resolve(items[0].id,{type:'CONTINUE'});assert.equal((await pending).status,200);
   }finally{await pending.catch(()=>{})}
   const page=await sdk.transactions(filter,0,undefined,2);assert.equal(page.entries.length,2);
   assert.equal((await sdk.transaction(page.entries[0].transactionId)).id,page.entries[0].id);
   const next=await sdk.transactions(filter,page.cursor,page.runId);assert.ok(next.entries.every(e=>e.id>page.cursor));
   const logs=await sdk.logs(filter,0,undefined,1000);assert.ok(logs.entries.some(e=>e.event==='REQUEST_FINISHED'));
   const stats=await sdk.statistics(filter);assert.equal(stats.requests,4);assert.equal(stats.completed,4);assert.equal(stats.statuses['503'],1);
   const stream=sdk.events('statistics',filter,{signal:AbortSignal.timeout(5000)});try{assert.deepEqual((await stream.next()).value,stats)}finally{await stream.return(undefined)}
   assert.equal((await sdk.delete(host.id,'items',{name:'updated-'+index})).count,1);
   await sdk.resetDatabase(host.id);assert.equal((await sdk.count(host.id,'items')).count,0);
   await sdk.resetHost(host.id);assert.deepEqual(await sdk.clients(host.id),[client]);
   if(index===2)throw Error('intentional test failure');
  }finally{await sdk.removeHost(host.id)}
  return client;
 };
 const results=await Promise.allSettled([0,1,2].map(worker));
 assert.equal(results[0].status,'fulfilled');assert.equal(results[1].status,'fulfilled');assert.equal(results[2].status,'rejected');
 if(results[2].status==='rejected')assert.equal(results[2].reason.message,'intentional test failure');
 assert.deepEqual((await sdk.hosts()).map(h=>h.id),['default']);assert.deepEqual(await sdk.find('default','items'),[]);
 for(const result of results)if(result.status==='fulfilled')assert.equal((await fetch(url,{headers:{'virtual-client':result.value}})).status,410);
 await assert.rejects(sdk.getHost('missing'),(e:unknown)=>e instanceof ManagementError&&e.status===404);
 }finally{await runtime.close()}
});

test('typed SDK journal resume, automatic reconnect, restart reset and cancellation',async()=>{
 const runtime=await createRuntime('arenas/example');
 try{
 const ports=await runtime.start(),sdk=new VirtualApiClient('http://127.0.0.1:'+ports.managementPort);
 const page=await sdk.logs();runtime.logs.add({event:'SDK_RESUME'});
 const ac=new AbortController();const stream=sdk.events('logs',{}, {after:page.cursor,runId:page.runId,signal:ac.signal,reconnect:true});
 try{
 const first=await stream.next();assert.equal(first.done,false);if(first.done)throw Error('stream ended');
 assert.ok(first.value.entries.some(e=>e.event==='SDK_RESUME'));
 // Close only the stream's socket, not the listener, to force a reconnect.
 runtime.management.closeAllConnections();runtime.logs.add({event:'SDK_RECONNECT'});
 const resumed=await stream.next();assert.equal(resumed.done,false);if(resumed.done)throw Error('stream ended');
 assert.ok(resumed.value.entries.some(e=>e.event==='SDK_RECONNECT'));assert.ok(resumed.value.entries.every(e=>e.logId>first.value.cursor));
 ac.abort();assert.equal((await stream.next()).done,true);
 }finally{ac.abort();await stream.return(undefined)}
 const reset=sdk.events('logs',{}, {after:page.cursor,runId:'previous-engine',signal:AbortSignal.timeout(5000)});
 try{const frame=await reset.next();assert.equal(frame.done,false);if(!frame.done)assert.equal(frame.value.reset,true)}finally{await reset.return(undefined)}
 }finally{await runtime.close()}
});
