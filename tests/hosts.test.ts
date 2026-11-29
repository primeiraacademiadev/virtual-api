import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Hosts} from '../packages/engine/src/state.ts';
import {createRuntime} from '../packages/engine/src/server.ts';
import {VirtualApiClient} from '../packages/client-sdk/index.ts';
const status=(n:number)=>(e:any)=>e.status===n;
test('explicit association, detach, expiry and bounded tombstones never fall back',()=>{
 const h=new Hosts({},()=>{},60,()=>{},1,2);
 assert.equal(h.resolve().id,'default');assert.throws(()=>h.resolve('unknown'),status(409));assert.throws(()=>h.resolve(''),status(400));
 const a=h.create(),b=h.create();h.associate(a.id,'a');h.associate(a.id,'b');assert.equal(h.resolve('a').id,a.id);
 h.associate(b.id,'a');assert.equal(h.resolve('a').id,b.id);assert.deepEqual([...a.clients],['b']);
 h.detach(b.id,'a');assert.throws(()=>h.resolve('a'),status(410));
 h.remove(a.id);assert.throws(()=>h.resolve('b'),status(410));
 h.associate('default','c');assert.equal(h.resolve('c').id,'default');h.detach('default','c');
 assert.equal(h.expired.size,2);assert.throws(()=>h.resolve('a'),status(409));
 h.expired.set('b',Date.now()-1);assert.throws(()=>h.resolve('b'),status(409));
 h.associate(b.id,'c');assert.equal(h.resolve('c').id,b.id);assert.equal(h.expired.has('c'),false);
});
test('seeded and empty hosts are isolated; reset invalidates stale database handles',()=>{
 const seed={items:[{name:'seed'}]},h=new Hosts(seed,()=>{});seed.items[0].name='changed';
 const a=h.create(),b=h.create('empty',60,true),db=a.db;
 const stale=db.observed(()=>{},()=>h.assertCurrent(a,db)).collection('items');
 assert.equal(a.db.collection('items').findOne()?.name,'seed');assert.equal(b.db.collection('items').count(),0);
 stale.insert({name:'private'});assert.equal(h.resolve().db.collection('items').count(),1);
 h.reset(a.id);assert.equal(a.db.collection('items').count(),1);assert.throws(()=>stale.insert({name:'late'}),status(410));
});
test('concurrent HTTP calls isolate hosts and explicit association is required',async()=>{
 const r=await createRuntime('arenas/example'),ports=await r.start(),sdk=new VirtualApiClient('http://127.0.0.1:'+ports.managementPort),url='http://127.0.0.1:'+ports.apiPort+'/items';
 const call=(id?:string,name?:string)=>fetch(url,{method:name?'POST':'GET',headers:{'content-type':'application/json','test-uuid':'same-test',...(id===undefined?{}:{'virtual-client':id})},body:name?JSON.stringify({name}):undefined});
 try{
  assert.equal((await call('unknown','no')).status,409);assert.equal((await call('')).status,400);
  const a=await sdk.createHost(),b=await sdk.createHost();await Promise.all([sdk.associate(a.id,'a'),sdk.associate(b.id,'b')]);
  const results=await Promise.all(Array.from({length:20},(_,i)=>call(i%2?'a':'b','item-'+i)));assert.ok(results.every(x=>x.status===201));
  assert.equal((await sdk.find(a.id,'items')).length,10);assert.equal((await sdk.find(b.id,'items')).length,10);assert.deepEqual(await(await call()).json(),[]);
  const before=(await sdk.getHost(a.id)).expiresAt!;await Promise.all([sdk.extendTTL(a.id,1),sdk.extendTTL(a.id,2)]);assert.equal((await sdk.getHost(a.id)).expiresAt,before+3000);
  await sdk.detach(a.id,'a');assert.equal((await call('a','no')).status,410);await sdk.associate(b.id,'a');assert.equal((await call('a')).status,200);
  assert.deepEqual(await(await call()).json(),[]);
 }finally{await r.close()}
});
test('expiry cancels pending interceptions, clears scoped hooks and prevents revival',async()=>{
 const r=await createRuntime('arenas/example'),ports=await r.start(),sdk=new VirtualApiClient('http://127.0.0.1:'+ports.managementPort),url='http://127.0.0.1:'+ports.apiPort+'/items';
 try{
  const a=await sdk.createHost({ttlSeconds:60});await sdk.associate(a.id,'a');
  await sdk.addHook({phase:'BEFORE',virtualHost:a.id,operationId:'createItem',action:{type:'INTERCEPT',timeoutMs:5000}});
  const pending=fetch(url,{method:'POST',headers:{'virtual-client':'a','content-type':'application/json'},body:JSON.stringify({name:'blocked'})}).then(()=>false,()=>true);
  for(let i=0;i<100&&!r.controls.pending.size;i++)await new Promise(resolve=>setTimeout(resolve,20));
  assert.equal(r.controls.pending.size,1);
  r.hosts.get(a.id).expiresAt=Date.now()-1;
  const results=await Promise.allSettled([sdk.extendTTL(a.id,30),sdk.getHost(a.id)]);
  assert.ok(results.every(x=>x.status==='rejected'));assert.equal(await pending,true);
  assert.equal(r.controls.pending.size,0);assert.equal(r.controls.rules.size,0);assert.equal(r.hosts.hosts.has(a.id),false);
  assert.equal((await fetch(url,{headers:{'virtual-client':'a'}})).status,410);assert.deepEqual(await(await fetch(url)).json(),[]);
  assert.ok(r.logs.read().entries.some(e=>e.event==='HOST_EXPIRED'&&e.virtualHost===a.id));
 }finally{await r.close()}
});
