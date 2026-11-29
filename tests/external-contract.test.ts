import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRuntime} from '../packages/engine/src/server.ts';
import {boundedTransaction} from '../packages/engine/src/transaction.ts';
test('literal query brackets, temporal expression, duplicate scalar rejection and response headers',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'external-contract-'));
 const filter="documents.updated_at>'2026-01-01T00:00:00Z' AND date<'2026-02-01'::date";
 const keys=['filter[field]','page[number]','filter'];
 const doc={openapi:'3.0.3',info:{title:'External contract',version:'1'},paths:{'/query':{get:{operationId:'query',parameters:keys.map(name=>({name,in:'query',schema:{type:'string'},required:true})),responses:{'200':{description:'Echo'},'401':{description:'Challenge'},'302':{description:'Redirect'}}}}}};
 try{
  await writeFile(join(dir,'openapi.yaml'),JSON.stringify(doc));
  await writeFile(join(dir,'manifest.json'),JSON.stringify({name:'External',version:'1',openapi:'openapi.yaml',bindings:{query:'echo.mjs'}}));
  await writeFile(join(dir,'echo.mjs'),"export default ({request})=>request.query.mode==='challenge'?{status:401,headers:{'WWW-Authenticate':'Bearer realm=\"synthetic\"'}}:request.query.mode==='redirect'?{status:302,headers:{Location:'/callback?code=synthetic-code&state=keep'}}:{status:200,body:request.query};");
  const runtime=await createRuntime(dir),ports=await runtime.start();
  try{
   const api='http://127.0.0.1:'+ports.apiPort,mgmt='http://127.0.0.1:'+ports.managementPort;
   const qs=new URLSearchParams({'filter[field]':'A+B & C','page[number]':'2',filter});qs.append('extra','one');qs.append('extra','two');
   const url=api+'/query?'+qs;
   const response=await fetch(url);assert.equal(response.status,200);assert.deepEqual(await response.json(),{'filter[field]':'A+B & C','page[number]':'2',filter,extra:['one','two']});
   assert.equal((await fetch(url+'&page%5Bnumber%5D=3')).status,400);
   const challenge=await fetch(url+'&mode=challenge',{headers:{Authorization:'Bearer synthetic-auth'}});assert.equal(challenge.status,401);assert.equal(challenge.headers.get('www-authenticate'),'Bearer realm="synthetic"');
   const redirect=await fetch(url+'&mode=redirect&access_token=synthetic-token',{redirect:'manual',headers:{Authorization:'Basic synthetic-basic'}});assert.equal(redirect.status,302);assert.equal(redirect.headers.get('location'),'/callback?code=synthetic-code&state=keep');
   const history:any=await(await fetch(mgmt+'/transactions')).json();const entries=history.entries;const last=entries.at(-1);assert.equal(last.request.query.access_token,'[redacted]');assert.equal(last.request.headers.authorization,'[redacted]');assert.ok(!JSON.stringify(entries).includes('synthetic-code'));assert.ok(!JSON.stringify(entries).includes('synthetic-token'));assert.ok(!JSON.stringify(entries).includes('synthetic-auth'));assert.ok(!JSON.stringify(entries).includes('synthetic-basic'));assert.ok(last.response.headers.location.includes('state=keep'));
   const clientId='query-explorer';assert.equal((await fetch(mgmt+'/virtual-hosts/default/clients',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({clientId})})).status,204);
   const e=await fetch(mgmt+'/virtual-hosts/default/explore',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({clientId,operationId:'query',query:{'filter[field]':'A+B & C','page[number]':2,filter}})});const result:any=await e.json();assert.equal(result.status,200);assert.equal(JSON.parse(result.bodyText).filter,filter);
  }finally{await runtime.close()}
 }finally{await rm(dir,{recursive:true,force:true})}
});
test('history redaction preserves ordinary signed-test paths and filter query values',()=>{
 const row={request:{rawPath:'/synthetic-file/opaque?filter%5Bfield%5D=A%2BB&signature=synthetic',query:{'filter[field]':'A+B',signature:'synthetic'},headers:{}},response:{status:200,headers:{Location:'/plain?state=keep'}},status:200};
 const entry=boundedTransaction(row,10000);assert.equal(entry.request.query['filter[field]'],'A+B');assert.equal(entry.request.query.signature,'[redacted]');assert.ok(entry.request.rawPath.startsWith('/synthetic-file/opaque?'));assert.equal(entry.response.headers.Location,'/plain?state=keep');assert.equal(row.request.query.signature,'synthetic');
});
