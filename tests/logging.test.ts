import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Journal,Database} from '../packages/engine/src/state.ts';
import {createRuntime} from '../packages/engine/src/server.ts';
import {mergeHistory} from '../packages/console/src/history.mjs';
test('logId sequence is independent from transaction IDs and survives eviction',()=>{
 const logs=new Journal(500,'00000000-0000-4000-8000-000000000001','logId'),transactions=new Journal(500,'00000000-0000-4000-8000-000000000001');
 for(let i=0;i<20;i++)logs.add({event:'TEST',i});
 assert.equal(transactions.add({event:'TX'}).id,1);
 const page=logs.read();assert.equal(page.last,20);assert.equal(page.entries.at(-1)?.logId,20);assert.equal(page.entries.at(-1)?.id,undefined);
 assert.equal(page.gap,true);assert.deepEqual(page.missing,{from:1,to:page.first-1});assert.ok(page.bytes<=page.maxBytes);
});
test('filtered entries never generate gaps and pagination scans correctly',()=>{
 const j=new Journal(10000,'00000000-0000-4000-8000-000000000001','logId');
 for(let i=1;i<=6;i++)j.add({event:i%2?'OTHER':'MATCH'});
 const first=j.read(0,{event:'MATCH'},2);assert.deepEqual(first.entries.map(x=>x.logId),[2,4]);assert.equal(first.cursor,4);assert.equal(first.gap,false);
 const next=j.read(first.cursor,{event:'MATCH'},2);assert.deepEqual(next.entries.map(x=>x.logId),[6]);assert.equal(next.cursor,6);assert.equal(next.gap,false);
 assert.equal(j.read(0,{event:'NONE'}).cursor,6);
});
test('restart resets cursor even when new sequence has surpassed old cursor',()=>{
 const a=new Journal(10000,'00000000-0000-4000-8000-000000000002','logId'),b=new Journal(10000,'00000000-0000-4000-8000-000000000003','logId');
 a.add({event:'OLD'});b.add({event:'NEW'});b.add({event:'NEW'});
 const page=b.read(a.read().cursor,{},100,'00000000-0000-4000-8000-000000000002');assert.equal(page.reset,true);assert.equal(page.runId,'00000000-0000-4000-8000-000000000003');assert.deepEqual(page.entries.map(x=>x.logId),[1,2]);
 assert.equal(b.read(99).reset,true);
});
test('shared console history merges pages, deduplicates, displays gaps and restarts',()=>{
 const j=new Journal(10000,'00000000-0000-4000-8000-000000000002','logId');j.add({event:'ONE'});j.add({event:'TWO'});
 let h=mergeHistory({runId:null,cursor:0,entries:[]},j.read(0,{},1),4);
 h=mergeHistory(h,j.read(0),4);assert.deepEqual(h.entries.map(x=>x.logId),[1,2]);
 j.add({body:'x'.repeat(11000)});j.add({event:'FOUR'});
 h=mergeHistory(h,j.read(h.cursor),4);assert.equal(h.entries[2].message,'Missing from log_id 3 to 3');assert.equal(h.entries[3].logId,4);
 const b=new Journal(10000,'00000000-0000-4000-8000-000000000003','logId');b.add({event:'NEW'});
 h=mergeHistory(h,b.read(h.cursor,{},100,h.runId),4);assert.equal(h.entries[0].reset,true);assert.equal(h.entries[1].logId,1);assert.equal(h.entries.length,2);
 b.add({event:'NEXT'});h=mergeHistory(h,b.read(h.cursor),1);assert.equal(h.entries.length,1);assert.equal(h.entries[0].logId,2);
});
test('observed database operations log counts and metadata without data payloads',()=>{
 const db=new Database(),events:any[]=[];const c=db.observed((event,details)=>events.push({event,...details})).collection('items');
 c.insert({name:'synthetic-value'});c.find();c.findOne();c.count();c.update({name:'synthetic-value'},{name:'updated'});c.delete({});
 assert.deepEqual(events.map(x=>x.event),['DATABASE_INSERT','DATABASE_FIND','DATABASE_FIND_ONE','DATABASE_COUNT','DATABASE_UPDATE','DATABASE_DELETE']);
 assert.ok(events.every(x=>x.collection==='items'&&x.count===1));assert.ok(!JSON.stringify(events).includes('synthetic-value'));
});
test('HTTP logs correlate handler database events and reset polling after restart',async()=>{
 const a=await createRuntime('arenas/example');const ports=await a.start();let old:any;
 try{
  a.hosts.associate('default','synthetic-client');
  const res=await fetch('http://127.0.0.1:'+ports.apiPort+'/items',{method:'POST',headers:{'content-type':'application/json','virtual-client':'synthetic-client','test-uuid':'synthetic-test'},body:JSON.stringify({name:'synthetic-item'})});assert.equal(res.status,201);
  old=await(await fetch('http://127.0.0.1:'+ports.managementPort+'/logs')).json();
  const event=old.entries.find((x:any)=>x.event==='DATABASE_INSERT');assert.equal(event.source,'handler');assert.equal(event.virtualHost,'default');assert.equal(event.virtualClient,'synthetic-client');assert.equal(event.testUuid,'synthetic-test');assert.ok(event.transactionId);assert.equal(typeof event.logId,'number');assert.ok(!JSON.stringify(event).includes('synthetic-item'));
  assert.ok(old.entries.some((x:any)=>x.event==='REQUEST_FINISHED'&&x.transactionId===event.transactionId));
 }finally{await a.close()}
 const b=await createRuntime('arenas/example');const next=await b.start();
 try{const p=await(await fetch('http://127.0.0.1:'+next.managementPort+'/logs?after='+old.cursor+'&runId='+old.runId)).json();assert.equal(p.reset,true);assert.notEqual(p.runId,old.runId);assert.equal(p.entries[0].logId,1)}finally{await b.close()}
});
