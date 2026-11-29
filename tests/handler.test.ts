import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
import {Database} from '../packages/engine/src/state.ts';
import {runHandler,validateHandlerResponse} from '../packages/engine/src/handler.ts';
import type {Handler,HandlerContext} from '../packages/engine/src/handler.ts';
import {Controls} from '../packages/engine/src/controls.ts';
import {createRuntime} from '../packages/engine/src/server.ts';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const status=(n:number)=>(e:any)=>e.status===n;
function fixture(timeoutMs=1000){
 const db=new Database(),events:any[]=[],controller=new AbortController();
 const run=(handler:Handler)=>runHandler({handler,request:{method:'POST',path:'/items',rawPath:'/items',params:{},query:{},headers:{},body:{name:'synthetic'}},db,operation:{operationId:'create'},meta:{virtualHost:'host',virtualClient:'client',testUuid:'test',transactionId:'tx',operationId:'create'},signal:controller.signal,guard:()=>{},timeoutMs,log:(event,details)=>events.push({event,...details})});
 return {db,events,controller,run};
}
test('async handler receives correlated context and CRUD; context closes on success',async()=>{
 const f=fixture();let saved!:HandlerContext;
 const response=await f.run(async ctx=>{saved=ctx;assert.equal(ctx.virtualHost,'host');assert.equal(ctx.client.testUuid,'test');assert.equal(ctx.transactionId,'tx');await wait(1);const c=ctx.database.collection('items');c.insert(ctx.request.body as {name:string});c.update({name:'synthetic'},{active:true});ctx.logger('CUSTOM_EVENT');return {status:201,headers:{'x-test':'ok'},body:c.findOne()}});
 assert.equal(response.status,201);assert.deepEqual(response.body,{name:'synthetic',active:true});assert.equal(saved.signal.aborted,true);
 assert.throws(()=>saved.database.collection('items').insert({late:true}),status(410));assert.throws(()=>saved.logger('LATE'),status(410));
 assert.ok(f.events.some(x=>x.event==='CUSTOM_EVENT'&&x.transactionId==='tx'));
});
test('timeout revokes retained collection and preserves already committed writes',async()=>{
 const f=fixture(30);let late:any;let observedSignal:AbortSignal|undefined;
 await assert.rejects(f.run(async ctx=>{observedSignal=ctx.signal;const c=ctx.database.collection('items');c.insert({early:true});await wait(80);try{c.insert({late:true})}catch(e){late=e}return {status:200}}),status(504));
 await wait(100);assert.equal(late?.status,410);assert.equal(observedSignal?.aborted,true);assert.deepEqual(f.db.collection('items').find(),[{early:true}]);assert.ok(f.events.some(x=>x.event==='FUNCTION_TIMEOUT'));
});
test('exception and cancellation revoke context and log outcomes',async()=>{
 const f=fixture();let saved!:HandlerContext;
 await assert.rejects(f.run(ctx=>{saved=ctx;throw Error('synthetic exception')}),/synthetic exception/);
 assert.throws(()=>saved.database.reset(),status(410));assert.ok(f.events.some(x=>x.event==='FUNCTION_ERROR'));
 const p=f.run(async ctx=>{await wait(50);return {status:200}});await wait(1);f.controller.abort();await assert.rejects(p,status(410));assert.ok(f.events.some(x=>x.event==='FUNCTION_CANCELLED'));
});
test('handler response validation rejects malformed status, header and body',()=>{
 for(const value of [null,{}, {status:101},{status:600},{status:200,headers:{'x-test':'bad\nvalue'}},{status:200,headers:{'content-length':'1'}},{status:200,headers:{x:1}},{status:204,body:{}},{status:200,body:{bad:NaN}},{status:200,body:{bad:undefined}}])assert.throws(()=>validateHandlerResponse(value),status(500));
 assert.equal(validateHandlerResponse({status:204}).status,204);
});
test('interactive interception has independent default five-minute budget',async()=>{
 const controls=new Controls(()=>{});const signal=new AbortController();controls.add({phase:'BEFORE',action:{type:'INTERCEPT'}});
 const ctx={meta:{},request:{},applied:[]};const start=Date.now();const pending=controls.apply('BEFORE',ctx,undefined,signal.signal);const item=[...controls.pending.values()][0].data;
 assert.ok(item.expiresAt-start>=299000);controls.resolve(item.id,{type:'CONTINUE'});assert.equal((await pending).type,'CONTINUE');
 controls.add({phase:'AFTER',action:{type:'INTERCEPT',timeoutMs:300000}});
});
test('HTTP handler timeout returns 504; BEFORE interception does not consume handler budget',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'virtual-handler-'));const previous=process.env.HANDLER_TIMEOUT_MS;process.env.HANDLER_TIMEOUT_MS='40';
 try{
 await writeFile(join(dir,'openapi.yaml'),JSON.stringify({openapi:'3.0.3',info:{title:'Synthetic',version:'1'},paths:{'/fast':{get:{operationId:'fast',responses:{'200':{description:'OK'}}}},'/slow':{get:{operationId:'slow',responses:{'200':{description:'OK'}}}}}}));
 await writeFile(join(dir,'manifest.json'),JSON.stringify({name:'Synthetic',version:'1',openapi:'openapi.yaml',bindings:{'GET /fast':'fast.mjs',slow:'slow.mjs'}}));
 await writeFile(join(dir,'fast.mjs'),'export default async () => ({status:200})');
 await writeFile(join(dir,'slow.mjs'),'export default async ({database}) => {await new Promise(r=>setTimeout(r,100));database.collection("items").insert({late:true});return {status:200}}');
 const r=await createRuntime(dir),ports=await r.start();const url='http://127.0.0.1:'+ports.apiPort;
 try{
 const project=await(await fetch('http://127.0.0.1:'+ports.managementPort+'/project')).json();assert.equal(project.timeouts.handlerTimeoutMs,40);assert.equal(project.timeouts.interceptionTimeoutMs,300000);assert.equal(project.timeouts.consoleTimeoutMs,360000);
 r.controls.add({phase:'BEFORE',operationId:'fast',action:{type:'INTERCEPT',timeoutMs:1000}});
 const call=fetch(url+'/fast');for(let i=0;i<100&&!r.controls.pending.size;i++)await wait(5);assert.equal(r.controls.pending.size,1);await wait(80);const id=[...r.controls.pending.keys()][0];r.controls.resolve(id,{type:'CONTINUE'});assert.equal((await call).status,200);
 assert.equal((await fetch(url+'/slow')).status,504);await wait(120);assert.equal(r.hosts.get('default').db.collection('items').count(),0);
 }finally{await r.close()}
 }finally{if(previous===undefined)delete process.env.HANDLER_TIMEOUT_MS;else process.env.HANDLER_TIMEOUT_MS=previous;await rm(dir,{recursive:true,force:true})}
});
