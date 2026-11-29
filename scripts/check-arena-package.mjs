import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {mkdtempSync,writeFileSync,readFileSync,rmSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';

const root=process.cwd(),temp=mkdtempSync(join(tmpdir(),'virtual-api-arena-'));
const npm=process.platform==='win32'?'npm.cmd':'npm';
const run=(command,args,cwd=temp)=>execFileSync(command,args,{cwd,encoding:'utf8',stdio:['ignore','pipe','inherit'],shell:process.platform==='win32'});
try{
 const [packed]=JSON.parse(run(npm,['pack','--json','--pack-destination',temp,'--workspace','@virtual-api/arena-sdk'],root));
 assert.deepEqual(packed.files.map(f=>f.path).sort((a,b)=>a.localeCompare(b,'en')),['LICENSE','README.md','dist/index.d.ts','dist/index.js','package.json'].sort((a,b)=>a.localeCompare(b,'en')));
 writeFileSync(join(temp,'package.json'),JSON.stringify({name:'external-arena',private:true,type:'module'}));
 run(npm,['install','--offline','--ignore-scripts','--no-audit','--no-fund',join(temp,packed.filename)]);
 const manifest=JSON.parse(readFileSync(join(temp,'node_modules/@virtual-api/arena-sdk/package.json'),'utf8'));
 assert.equal(manifest.license,'MIT');assert.equal(manifest.version,JSON.parse(readFileSync(join(root,'package.json'),'utf8')).version);
 mkdirSync(join(temp,'src'));
 writeFileSync(join(temp,'src/create.mts'),`import type {Handler,ArenaManifest} from '@virtual-api/arena-sdk';
 const config:ArenaManifest={name:'External',version:'1',openapi:'openapi.yaml',bindings:{create:'functions/create.mjs'}};
 void config;
 const handler:Handler=({request,database,logger,client,signal})=>{
  if(signal.aborted)return {status:503};
  const body=request.body;
  if(!body||typeof body!=='object'||Array.isArray(body))return {status:400};
  const item=database.collection('items').insert(body);
  logger('EXTERNAL_CREATED',{client:client.virtualClient});
  return {status:201,body:item};
 };
 export default handler;
 `);
 run(process.execPath,[resolve(root,'node_modules/typescript/bin/tsc'),'--strict','--target','ES2023','--module','NodeNext','--lib','ES2023,DOM','--outDir','functions','src/create.mts']);
 assert.ok(!readFileSync(join(temp,'functions/create.mjs'),'utf8').includes('@virtual-api/arena-sdk'));
 writeFileSync(join(temp,'manifest.json'),JSON.stringify({name:'External',version:'1',openapi:'openapi.yaml',bindings:{create:'functions/create.mjs'}}));
 writeFileSync(join(temp,'openapi.yaml'),JSON.stringify({openapi:'3.0.3',info:{title:'External',version:'1'},paths:{'/items':{post:{operationId:'create',requestBody:{required:true,content:{'application/json':{schema:{type:'object'}}}},responses:{'201':{description:'Created'}}}}}}));
 // The external Arena is compiled outside the engine tree and loaded through its manifest.
 const engine=resolve(root,'packages/engine/src/server.ts');
 const runner=join(temp,'accept.mjs');
 writeFileSync(runner,`import assert from 'node:assert/strict';
 import {createRuntime} from ${JSON.stringify(new URL('file://'+engine.replaceAll('\\\\','/')).href)};
 const r=await createRuntime(process.cwd());
 try{const p=await r.start();const response=await fetch('http://127.0.0.1:'+p.apiPort+'/items',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name:'synthetic'})});assert.equal(response.status,201);assert.deepEqual(await response.json(),{name:'synthetic'});assert.equal(r.hosts.get('default').db.collection('items').count(),1)}finally{await r.close()}`);
 await new Promise((resolve,reject)=>{const child=spawn(process.execPath,['--experimental-strip-types',runner],{cwd:temp,stdio:'inherit'});child.once('error',reject);child.once('exit',code=>code===0?resolve():reject(Error('External Arena exited '+code)))});
 console.log('Arena SDK tarball, external TypeScript compile and real handler acceptance passed.');
}finally{rmSync(temp,{recursive:true,force:true})}
