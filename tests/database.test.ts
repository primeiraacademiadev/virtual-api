import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Database,Hosts} from '../packages/engine/src/state.ts';
import {createRuntime} from '../packages/engine/src/server.ts';
import {VirtualApiClient} from '../packages/client-sdk/index.ts';
const status=(n:number)=>(e:any)=>e.status===n;
test('JSON database validates values and filters consistently',()=>{
 const db=new Database(),c=db.collection('items');
 const cyclic:any={};cyclic.self=cyclic;
 for(const value of [null,[],{x:undefined},{x:NaN},{x:Infinity},{x:new Date()},{x:1n},{x:()=>0},cyclic,{x:Array(2)}])assert.throws(()=>c.insert(value as any),status(400));
 for(const filter of [null,[],{x:undefined},{'a..b':1}]){assert.throws(()=>c.find(filter as any),status(400));assert.throws(()=>c.count(filter as any),status(400));assert.throws(()=>c.findOne(filter as any),status(400));assert.throws(()=>c.delete(filter as any),status(400));assert.throws(()=>c.update(filter as any,{}),status(400))}
 c.insert({id:1,nested:{a:1,b:2},items:[1,2],nil:null});c.insert({id:2});
 assert.equal(c.count({nested:{b:2,a:1}}),1);assert.equal(c.count({'nested.a':1}),1);assert.equal(c.count({'nested.a':'1'}),0);assert.equal(c.count({nil:null}),1);assert.equal(c.count({items:[2,1]}),0);
 assert.equal(c.update({id:1},{nested:{a:3}}),1);assert.deepEqual(c.findOne({id:1})?.nested,{a:3});assert.equal(c.delete({id:2}),1);
});
test('capacity rejection is atomic for insert and bulk update',()=>{
 const db=new Database({items:[{id:1},{id:2}]},100),c=db.collection('items'),before=c.find();
 assert.throws(()=>c.insert({x:'x'.repeat(200)}),status(507));
 assert.throws(()=>c.update({},{x:'x'.repeat(60)}),status(507));
 assert.deepEqual(c.find(),before);assert.ok(db.info().bytes<=100);
 assert.equal(db.collection('unknown').delete({}),0);assert.deepEqual(db.names(),['items']);
});
test('seed and reset remain isolated from mutable values and hosts',()=>{
 const seed={items:[{id:1,nested:{a:2}}]},h=new Hosts(seed,()=>{},60,()=>{},3600,10000,200);
 const a=h.create(),b=h.create('empty',60,true);const c=a.db.collection('items');const row=c.findOne()!;row.nested.a=99;c.insert({id:2});assert.equal(h.resolve().db.collection('items').count(),1);
 a.db.reset();assert.deepEqual(c.find(),seed.items);assert.equal(b.db.info().maxBytes,200);b.db.collection('items').insert({id:3});b.db.reset();assert.equal(b.db.collection('items').count(),0);
});
test('management API concurrent mutations, discovery, count, findOne and database reset',async()=>{
 const r=await createRuntime('arenas/example'),ports=await r.start(),sdk=new VirtualApiClient('http://127.0.0.1:'+ports.managementPort);
 try{
 const h=await sdk.createHost();await sdk.associate(h.id,'db-client');
 await Promise.all(Array.from({length:30},(_,i)=>sdk.insert(h.id,'items',{id:i,group:i%2})));
 assert.equal((await sdk.count(h.id,'items')).count,30);
 assert.deepEqual(await sdk.findOne(h.id,'items',{id:2}),{id:2,group:0});
 await Promise.all([sdk.update(h.id,'items',{group:0},{active:true}),sdk.delete(h.id,'items',{group:1})]);
 assert.equal((await sdk.count(h.id,'items',{active:true})).count,15);
 assert.equal((await sdk.databaseInfo(h.id)).collections.find(x=>x.name==='items')?.count,15);
 const base=sdk.base+'/virtual-hosts/'+h.id+'/database/items';
 assert.equal((await fetch(base+'?filter=null',{method:'DELETE'})).status,400);
 assert.equal((await fetch(base,{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({patch:{bad:true}})})).status,400);
 assert.equal((await sdk.count(h.id,'items')).count,15);
 await sdk.resetDatabase(h.id);assert.equal((await sdk.count(h.id,'items')).count,0);
 assert.ok((await sdk.getHost(h.id)).clients.includes('db-client'));assert.equal((await sdk.count('default','items')).count,0);
 }finally{await r.close()}
});
