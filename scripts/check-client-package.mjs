import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createServer} from 'node:http';

const root=process.cwd(),temp=mkdtempSync(join(tmpdir(),'virtual-api-client-'));
const npm=process.platform==='win32'?'npm.cmd':'npm';
const run=(command,args,cwd=temp)=>execFileSync(command,args,{cwd,encoding:'utf8',stdio:['ignore','pipe','inherit'],shell:process.platform==='win32'});
let server;
try{
 const [packed]=JSON.parse(run(npm,['pack','--json','--pack-destination',temp,'--workspace','@virtual-api/client-sdk'],root));
 const files=packed.files.map(f=>f.path).sort((a,b)=>a.localeCompare(b,'en'));
 assert.deepEqual(files,['LICENSE','README.md','dist/index.d.ts','dist/index.js','package.json'].sort((a,b)=>a.localeCompare(b,'en')));
 writeFileSync(join(temp,'package.json'),JSON.stringify({name:'external-consumer',private:true,type:'module'}));
 run(npm,['install','--ignore-scripts','--no-audit','--no-fund','--offline',join(temp,packed.filename)]);
 const manifest=JSON.parse(readFileSync(join(temp,'node_modules/@virtual-api/client-sdk/package.json'),'utf8'));
 assert.equal(manifest.license,'MIT');assert.equal(manifest.version,JSON.parse(readFileSync(join(root,'package.json'),'utf8')).version);
 writeFileSync(join(temp,'consumer.ts'),"import {VirtualApiClient,type Host,type Statistics} from '@virtual-api/client-sdk';\nconst sdk=new VirtualApiClient('http://localhost');\nconst hosts:Promise<Host[]>=sdk.hosts();\nconst stats:Promise<Statistics>=sdk.statistics();\nvoid hosts;void stats;\n");
 run(process.execPath,[resolve(root,'node_modules/typescript/bin/tsc'),'--noEmit','--strict','--target','ES2023','--module','NodeNext','--lib','ES2023,DOM','consumer.ts']);
 // A separate process imports compiled JS from node_modules without strip-types.
 server=createServer((req,res)=>{res.setHeader('content-type','application/json');if(req.url==='/health'){res.end(JSON.stringify({status:'ok',runId:'fixture'}))}else{res.statusCode=404;res.end(JSON.stringify({error:'missing'}))}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const {spawn}=await import('node:child_process');
 writeFileSync(join(temp,'consumer.mjs'),"import assert from 'node:assert/strict';\nimport {VirtualApiClient,ManagementError} from '@virtual-api/client-sdk';\nconst sdk=new VirtualApiClient(process.argv[2]);\nassert.equal((await sdk.health()).runId,'fixture');\nawait assert.rejects(sdk.getHost('missing'),e=>e instanceof ManagementError&&e.status===404);\n");
 await new Promise((resolve,reject)=>{const child=spawn(process.execPath,['consumer.mjs','http://127.0.0.1:'+server.address().port],{cwd:temp,stdio:'inherit'});child.once('error',reject);child.once('exit',code=>code===0?resolve():reject(Error('Consumer exited '+code)))});
 console.log('Client SDK tarball, public exports, declarations and independent JS consumer passed.');
}finally{if(server)await new Promise(resolve=>server.close(resolve));rmSync(temp,{recursive:true,force:true})}
