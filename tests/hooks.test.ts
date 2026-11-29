import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Controls} from '../packages/engine/src/controls.ts';
import {createRuntime} from '../packages/engine/src/server.ts';
const ctx=(virtualHost='default',request:any={headers:{'test-uuid':'t'},params:{id:'1'},query:{x:'1'},body:{nested:{a:1,b:2}}})=>({virtualHost,operationId:'createItem',request,meta:{virtualHost},applied:[],hookDecisions:[]});
const rule={phase:'BEFORE',action:{type:'ERROR',status:503}};
test('hooks belong exclusively to their host; specificity, priority and insertion order',()=>{
 const c=new Controls(()=>{});
 const base=c.add({...rule,priority:100});assert.equal(base.virtualHost,'default');
 assert.equal(c.select('BEFORE',ctx('other')),null);
 const a=c.add({...rule,virtualHost:'other'});assert.equal(c.select('BEFORE',ctx('other'))?.id,a.id);
 const b=c.add({...rule,operationId:'createItem'});assert.equal(c.select('BEFORE',ctx())?.id,b.id);
 const d=c.add({...rule,operationId:'createItem',priority:2});const e=c.add({...rule,operationId:'createItem',priority:2});
 assert.equal(c.select('BEFORE',ctx())?.id,d.id);c.remove(d.id);assert.equal(c.select('BEFORE',ctx())?.id,e.id);
 c.clearHost('default');assert.equal(c.select('BEFORE',ctx()),null);assert.equal(c.select('BEFORE',ctx('other'))?.id,a.id);
});
test('selectors are AND, normalized, type strict, order independent; missing differs from null',()=>{
 const c=new Controls(()=>{});
 const r=c.add({...rule,selectors:{headers:{'TEST-UUID':'t'},path:{id:'1'},query:{x:'1'},body:{nested:{b:2,a:1}}}});
 assert.equal(c.select('BEFORE',ctx())?.id,r.id);
 assert.equal(c.select('BEFORE',ctx('default',{headers:{'test-uuid':'t'},params:{id:'1'},query:{x:1},body:{nested:{a:1,b:2}}})),null);
 assert.equal(c.select('BEFORE',ctx('default',{})),null);
 for(const selectors of [{headers:{'TEST-UUID':'a','test-uuid':'b'}},{path:{id:1},params:{id:2}},{body:{'a..b':1}}])assert.throws(()=>c.add({...rule,selectors}),/selector/i);
});
test('limits and validation; concurrent occurrence consumption is atomic',async()=>{
 const c=new Controls(()=>{},300000,{maxRules:1,maxRuleBytes:1000,maxDelayMs:10});
 assert.throws(()=>c.add({...rule,virtualHost:null}),/host/i);
 assert.throws(()=>c.add({phase:'BEFORE',action:{type:'DELAY',delayMs:11}}),/delay/i);
 assert.throws(()=>c.add({...rule,action:{type:'ERROR',status:503,body:'x'.repeat(2000)}}),/large/i);
 const r=c.add({...rule,remainingMatches:3});
 assert.throws(()=>c.add(rule),/capacity/i);
 const signal=new AbortController().signal;
 const results=await Promise.all(Array.from({length:20},()=>c.apply('BEFORE',ctx(),undefined,signal)));
 assert.equal(results.filter(x=>x.type==='RESPONSE').length,3);assert.equal(c.rules.has(r.id),false);
});
test('HTTP hooks isolate hosts, BEFORE prevents mutation and AFTER preserves it',async()=>{
 const r=await createRuntime('arenas/example'),ports=await r.start(),url='http://127.0.0.1:'+ports.apiPort+'/items',m='http://127.0.0.1:'+ports.managementPort;
 const post=(path:string,body:any)=>fetch(m+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
 const call=(client?:string)=>fetch(url,{method:'POST',headers:{'content-type':'application/json',...(client?{'virtual-client':client}:{})},body:JSON.stringify({name:'synthetic'})});
 try{
 const h=r.hosts.create();r.hosts.associate(h.id,'other');
 assert.equal((await post('/hooks',{...rule,virtualHost:'missing'})).status,404);
 const registered=await(await post('/hooks',rule)).json();assert.equal(registered.virtualHost,'default');
 assert.equal((await call()).status,503);assert.equal((await call('other')).status,201);
 assert.equal(r.hosts.get('default').db.collection('items').count(),0);
 assert.equal((await post('/hooks',{phase:'AFTER',virtualHost:h.id,action:{type:'ERROR',status:502},remainingMatches:1})).status,201);
 assert.equal((await call('other')).status,502);assert.equal(h.db.collection('items').count(),2);
 const list=await(await fetch(m+'/hooks?virtualHost=default')).json();assert.equal(list.length,1);assert.equal(list[0].matchedCount,1);
 r.hosts.reset('default');assert.equal(r.controls.rules.size,0);assert.equal((await call()).status,201);
 }finally{await r.close()}
});
