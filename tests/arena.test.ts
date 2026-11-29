import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm,mkdir,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {loadArena,defaultResponse,validate} from '../packages/engine/src/arena.ts';
import {createRuntime} from '../packages/engine/src/server.ts';
const json=(schema:any,example?:any)=>({description:'Response',content:{'application/json':{schema,...(example===undefined?{}:{example})}}});
const op=(schema:any,example?:any)=>({responses:{'200':json(schema,example)}});
const contract=(paths:any)=>({openapi:'3.0.3',info:{title:'Synthetic',version:'1.0.0'},paths});
async function fixture(doc:any,fn:(dir:string)=>Promise<void>,manifest?:any){
 const dir=await mkdtemp(join(tmpdir(),'virtual-arena-'));
 try{await writeFile(join(dir,'openapi.yaml'),JSON.stringify(doc));if(manifest!==undefined)await writeFile(join(dir,'manifest.json'),JSON.stringify(manifest));await fn(dir)}finally{await rm(dir,{recursive:true,force:true})}
}
test('contract-only arena loads, uses examples first and generates valid constrained defaults',async()=>{
 await fixture(contract({'/example':{get:op({type:'string',minLength:3},'explicit')},'/generated':{get:op({type:'object',required:['count','label','items'],properties:{count:{type:'integer',minimum:4,multipleOf:2},label:{type:'string',minLength:3},items:{type:'array',minItems:2,items:{type:'boolean'}}}})},'/impossible':{get:op({type:'string',pattern:'^[Q]{3}$',minLength:3})}}),async dir=>{
  const a=await loadArena(dir);assert.equal(a.manifest.name,'Synthetic');const get=(p:string)=>a.operations.find(x=>x.path===p);
  assert.equal(defaultResponse(get('/example')).body,'explicit');
  assert.deepEqual(defaultResponse(get('/generated')).body,{count:4,label:'xxx',items:[false,false]});
  assert.throws(()=>defaultResponse(get('/impossible')),(e:any)=>e.status===501);
 });
});
test('existing manifest must be valid; unknown bindings and bad fixtures fail',async()=>{
 const doc=contract({'/items':{get:op({type:'string'})}});
 await fixture(doc,async dir=>{await assert.rejects(loadArena(dir),/Invalid Arena manifest/)},{openapi:'openapi.yaml'});
 await fixture(doc,async dir=>{await assert.rejects(loadArena(dir),/Unknown handler binding/)},{name:'A',version:'1',openapi:'openapi.yaml',bindings:{unknown:'functions/no.mjs'}});
 await fixture(doc,async dir=>{await mkdir(join(dir,'database'));await writeFile(join(dir,'database','items.json'),'[1]');await assert.rejects(loadArena(dir),/JSON objects/)});
});
test('unsupported contracts, external refs and ambiguous routes are rejected',async()=>{
 await fixture({...contract({}),openapi:'3.1.0'},async dir=>{await assert.rejects(loadArena(dir),/Only OpenAPI 3.0/)});
 await fixture(contract({'/x':{get:op({$ref:'https://example.invalid/schema.json'})}}),async dir=>{await assert.rejects(loadArena(dir),/External references/)});
 const param=(name:string)=>({name,in:'path',required:true,schema:{type:'string'}});
 await fixture(contract({'/x/{a}/y':{get:{...op({type:'string'}),parameters:[param('a')]}},'/x/z/{b}':{get:{...op({type:'string'}),parameters:[param('b')]}}}),async dir=>{await assert.rejects(loadArena(dir),/Ambiguous routes/)});
 await fixture(contract({'/x':{get:{responses:{'200':{description:'Unsupported',content:{'image/png':{schema:{type:'string'}}}}}}}}),async dir=>{await assert.rejects(loadArena(dir),/Unsupported media type/)});
});
test('HTTP scalar parameters are accepted as strings but JSON types remain strict',async()=>{
 const p={...op({type:'string'}),parameters:[{name:'id',in:'path',required:true,schema:{type:'integer',minimum:1}},{name:'flag',in:'query',required:true,schema:{type:'boolean'}},{name:'X-Count',in:'header',required:true,schema:{type:'integer'}}],requestBody:{required:true,content:{'application/json':{schema:{type:'object',required:['count'],properties:{count:{type:'integer'}}}}}}};
 await fixture(contract({'/items/{id}':{post:p}}),async dir=>{
  const a=await loadArena(dir),o=a.operations[0],r={params:{id:'2'},query:{flag:'true'},headers:{'x-count':'3','content-type':'application/json'},body:{count:4}};
  assert.doesNotThrow(()=>validate(o,r));assert.throws(()=>validate(o,{...r,body:{count:'4'}}),/Invalid request body/);
  assert.throws(()=>validate(o,{...r,params:{id:'0'}}),/Invalid id/);
  assert.throws(()=>validate(o,{...r,headers:{...r.headers,'content-type':'text/plain'}}),(e:any)=>e.status===415);
 });
});
test('runtime contract-only route returns 501 for unsynthesizable schema and does not modify arena',async()=>{
 await fixture(contract({'/ok':{get:op({type:'integer',minimum:5})},'/no':{get:op({type:'string',pattern:'^[Q]{3}$'})}}),async dir=>{
  const before=await readFile(join(dir,'openapi.yaml'),'utf8'),runtime=await createRuntime(dir),ports=await runtime.start();
  try{const api='http://127.0.0.1:'+ports.apiPort,mgmt='http://127.0.0.1:'+ports.managementPort;assert.equal(await(await fetch(api+'/ok')).json(),5);assert.equal((await fetch(api+'/no')).status,501);assert.equal((await fetch(api+'/endpoints')).status,404);assert.equal((await(await fetch(mgmt+'/endpoints')).json()).length,2)}finally{await runtime.close()}
  assert.equal(await readFile(join(dir,'openapi.yaml'),'utf8'),before);
 });
});

test('structured JSON supports per-media schemas, charset, defaults and explorer',async()=>{
 const vendor='application/vnd.api+json',problem='application/problem+json';
 const content={ [vendor]:{schema:{type:'object',required:['data'],properties:{data:{type:'string'}}}},'application/json':{schema:{type:'object',required:['count'],properties:{count:{type:'integer'}}}}};
 const response={description:'Vendor',content:{[vendor]:{schema:{type:'object',required:['ok'],properties:{ok:{type:'boolean'}}},example:{ok:true}}}};
 await fixture(contract({'/vendor':{post:{operationId:'vendor',requestBody:{required:true,content},responses:{'200':response}}},'/problem':{get:{responses:{'400':{description:'Problem',content:{[problem]:{schema:{type:'object'},example:{title:'test'}}}}}}}}),async dir=>{
  const runtime=await createRuntime(dir),ports=await runtime.start();
  try{
   const api='http://127.0.0.1:'+ports.apiPort,mgmt='http://127.0.0.1:'+ports.managementPort;
   const call=(type:string,body:string)=>fetch(api+'/vendor',{method:'POST',headers:{'content-type':type},body});
   const ok=await call(vendor+'; charset=utf-8','{"data":"test"}');assert.equal(ok.status,200);assert.equal(ok.headers.get('content-type'),vendor);assert.deepEqual(await ok.json(),{ok:true});
   assert.equal((await call(vendor,'{"count":2}')).status,400);
   assert.equal((await call('application/json','{"count":2}')).status,200);
   assert.equal((await call('application/json','{"data":"x"}')).status,400);
   assert.equal((await call('application/other+json','not-json')).status,415);
   assert.equal((await call(vendor,'not-json')).status,400);
   const p=await fetch(api+'/problem');assert.equal(p.status,400);assert.equal(p.headers.get('content-type'),problem);
   const client='vendor-explorer';
   await fetch(mgmt+'/virtual-hosts/default/clients',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({clientId:client})});
   const e=await fetch(mgmt+'/virtual-hosts/default/explore',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({clientId:client,operationId:'vendor',body:{data:'x'},headers:{'Content-Type':vendor}})});
   const result:any=await e.json();assert.equal(result.status,200);assert.equal(result.headers['content-type'],vendor);
  }finally{await runtime.close()}
 });
});

test('form requests decode UTF-8, coerce scalars, reject duplicates and redact history',async()=>{
 const form='application/x-www-form-urlencoded';
 const doc=contract({'/token':{post:{operationId:'token',requestBody:{required:true,content:{[form]:{schema:{type:'object',required:['code','count'],properties:{code:{type:'string',enum:['a b+c&é']},count:{type:'integer'}},additionalProperties:false}}}},responses:{'200':json({type:'object'},{access_token:'synthetic-secret'})}}}});
 await fixture(doc,async dir=>{
  const runtime=await createRuntime(dir),ports=await runtime.start();
  try{
   const api='http://127.0.0.1:'+ports.apiPort,mgmt='http://127.0.0.1:'+ports.managementPort;
   const call=(body:string,type=form)=>fetch(api+'/token',{method:'POST',headers:{'content-type':type},body});
   const ok=await call('code=a+b%2Bc%26%C3%A9&count=2',form+'; charset=UTF-8');assert.equal(ok.status,200);assert.deepEqual(await ok.json(),{access_token:'synthetic-secret'});
   for(const body of ['code=%ZZ&count=2','code=%FF&count=2','code=x&code=y&count=2','code=x&count=no','__proto__=x','count=2'])assert.equal((await call(body)).status,400);
   assert.equal((await call('code=x','text/plain')).status,415);
   const history:any=await(await fetch(mgmt+'/transactions')).json();const entry=history.entries.find((e:any)=>e.status===200);
   assert.equal(entry.request.body,'[redacted]');assert.equal(entry.response.body,'[redacted]');
   const clientId='form-explorer';
   const associated=await fetch(mgmt+'/virtual-hosts/default/clients',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({clientId})});assert.equal(associated.status,204);
   const e=await fetch(mgmt+'/virtual-hosts/default/explore',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({clientId,operationId:'token',body:{code:'a b+c&é',count:2}})});
   assert.equal((await e.json()).status,200);
  }finally{await runtime.close()}
 });
});
test('structured media suffix requires concrete valid token',async()=>{
 const {isJsonMedia}=await import('../packages/engine/src/arena.ts');
 for(const m of ['application/vnd.api+json','application/problem+json','application/x-custom$test+json'])assert.equal(isJsonMedia(m),true);
 for(const m of ['application/+json','application/foo bar+json','application/*+json','text/foo+json'])assert.equal(isJsonMedia(m),false);
});

test('HTML, redirect header examples and binary response bytes',async()=>{
 const pdf=Buffer.from('%PDF-1.4\nsynthetic\n%%EOF','utf8');
 const doc=contract({
 '/login':{get:{responses:{'200':{description:'Login',content:{'text/html':{schema:{type:'string'},example:'<html>login</html>'}}}}}},
 '/redirect':{get:{responses:{'302':{description:'Redirect',headers:{Location:{schema:{type:'string'},example:'/login'}}}}}},
 '/pdf':{get:{responses:{'200':{description:'PDF',content:{'application/pdf':{schema:{type:'string',format:'binary'},example:pdf.toString('base64')}}}}}},
 '/unconfigured':{get:{responses:{'200':{description:'Binary',content:{'application/octet-stream':{schema:{type:'string',format:'binary'}}}}}}}
 });
 await fixture(doc,async dir=>{
  const runtime=await createRuntime(dir),ports=await runtime.start();
  try{
   const api='http://127.0.0.1:'+ports.apiPort,mgmt='http://127.0.0.1:'+ports.managementPort;
   const login=await fetch(api+'/login');assert.equal(login.headers.get('content-type'),'text/html');assert.match(login.headers.get('content-security-policy')??'',/sandbox/);assert.equal(login.headers.get('x-content-type-options'),'nosniff');assert.equal(await login.text(),'<html>login</html>');
   const redirect=await fetch(api+'/redirect',{redirect:'manual'});assert.equal(redirect.status,302);assert.equal(redirect.headers.get('location'),'/login');assert.equal(await redirect.text(),'');
   const response=await fetch(api+'/pdf');assert.equal(response.headers.get('content-type'),'application/pdf');assert.deepEqual(Buffer.from(await response.arrayBuffer()),pdf);
   assert.equal((await fetch(api+'/unconfigured')).status,501);
   const clientId='binary-explorer';assert.equal((await fetch(mgmt+'/virtual-hosts/default/clients',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({clientId})})).status,204);
   const e=await fetch(mgmt+'/virtual-hosts/default/explore',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({clientId,operationId:'GET /pdf'})});
   const result:any=await e.json();assert.equal(result.status,200);assert.equal(result.bodyBase64,pdf.toString('base64'));assert.equal(result.bodyText,'');
  }finally{await runtime.close()}
 });
});
test('response transport validates binary representation and enforces decoded limit',async()=>{
 const {responsePayload}=await import('../packages/engine/src/representation.ts');
 assert.deepEqual(responsePayload('application/pdf','AAEC',3),Buffer.from([0,1,2]));
 assert.throws(()=>responsePayload('application/pdf','AAEC',2),/Response too large/);
 assert.throws(()=>responsePayload('application/pdf','bad!',100),/Invalid Base64/);
 assert.throws(()=>responsePayload('text/html',{value:'x'},100),/Text response must be a string/);
});
