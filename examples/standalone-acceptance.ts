import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {VirtualApiClient} from '../packages/client-sdk/index.ts';

const sdk=new VirtualApiClient(process.env.MANAGEMENT_URL??'http://127.0.0.1:3000');
const api=process.env.SIMULATION_URL??'http://127.0.0.1:8080';
async function scenario(name:string){
 const host=await sdk.createHost({name,ttlSeconds:60,empty:true});
 const clientId=randomUUID(),testUuid=randomUUID();
 try{
  await sdk.associate(host.id,clientId);
  const headers={'virtual-client':clientId,'test-uuid':testUuid,'content-type':'application/json'};
  const call=(method='GET',body?:unknown)=>fetch(api+'/items',{method,headers,signal:AbortSignal.timeout(10000),body:body===undefined?undefined:JSON.stringify(body)});
  await sdk.addHook({virtualHost:host.id,phase:'BEFORE',operationId:'createItem',remainingMatches:1,action:{type:'ERROR',status:503}});
  assert.equal((await call('POST',{name})).status,503);
  assert.equal((await call('POST',{name})).status,201);
  assert.deepEqual(await(await call()).json(),[{name}]);
  const stats=await sdk.statistics({virtualHost:host.id,testUuid});
  assert.equal(stats.requests,3);assert.equal(stats.statuses['503'],1);
  const tx=await sdk.transactions({virtualHost:host.id,testUuid});
  assert.equal(tx.entries.length,3);
  return clientId;
 }finally{await sdk.removeHost(host.id)}
}
const ready=await sdk.health();assert.equal(ready.status,'ok');
const before=(await sdk.hosts()).map(h=>h.id).sort((a,b)=>a.localeCompare(b,'en'));
const results=await Promise.allSettled([scenario('synthetic-a'),scenario('synthetic-b')]);
assert.deepEqual((await sdk.hosts()).map(h=>h.id).sort((a,b)=>a.localeCompare(b,'en')),before);
for(const result of results){if(result.status==='rejected')throw result.reason;assert.equal((await fetch(api+'/items',{headers:{'virtual-client':result.value},signal:AbortSignal.timeout(10000)})).status,410)}
console.log('Standalone acceptance passed: parallel isolation, injected failure, journal, statistics and teardown.');
