import {createServer} from 'node:http';
import type {IncomingMessage,ServerResponse} from 'node:http';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {loadArena,validate,defaultResponse} from './arena.ts';
import {Journal,Hosts,HttpError,fail,matches} from './state.ts';
import type {Row} from './state.ts';
import {Controls,Statistics} from './controls.ts';

const envNumber=(key:string,fallback:number)=>{const n=Number(process.env[key]??fallback);if(!Number.isSafeInteger(n)||n<1)throw Error('Invalid '+key);return n};
async function body(req:IncomingMessage){let size=0;const chunks:Buffer[]=[];for await(const c of req){const b=Buffer.from(c);size+=b.length;if(size>1_000_000)fail(413,'Request too large');chunks.push(b)}if(!size)return undefined;try{return JSON.parse(Buffer.concat(chunks).toString())}catch{fail(400,'Invalid JSON')}}
function send(res:ServerResponse,status:number,data?:any,headers:Row={}){if(!Number.isInteger(status)||status<200||status>599)fail(500,'Invalid response status');const payload=data===undefined?undefined:JSON.stringify(data);for(const [k,v] of Object.entries(headers)){if(!['content-length','transfer-encoding','connection'].includes(k.toLowerCase()))res.setHeader(k,String(v))}if(payload!==undefined&&!res.hasHeader('content-type'))res.setHeader('content-type','application/json');res.statusCode=status;res.end(payload)}
const errorResponse=(error:unknown)=>({status:error instanceof HttpError?error.status:500,body:{error:error instanceof HttpError?error.message:'Internal simulation error'}});
const queryObject=(url:URL)=>Object.fromEntries(url.searchParams);
function filters(url:URL){let f:Row={};const raw=url.searchParams.get('filter');if(raw){try{f=JSON.parse(raw)}catch{fail(400,'Invalid filter')}if(!f||typeof f!=='object'||Array.isArray(f))fail(400,'Invalid filter')}for(const k of ['virtualHost','virtualClient','testUuid','operationId','level','component','event']){const v=url.searchParams.get(k);if(v!==null)f[k]=v}return f}
const readNumber=(url:URL,key:string,fallback:number,max:number)=>{const n=Number(url.searchParams.get(key)??fallback);if(!Number.isSafeInteger(n)||n<0||n>max)fail(400,'Invalid '+key);return n};
const safeHeaders=(headers:Row)=>Object.fromEntries(Object.entries(headers).map(([k,v])=>[k,/^(authorization|cookie|set-cookie|proxy-authorization|x-api-key)$/i.test(k)?'[redacted]':v]));
function safeRequest(r:Row){return {...r,headers:safeHeaders(r.headers??{})}}
export async function createRuntime(directory:string){
 const arena=await loadArena(directory);const runId=randomUUID();
 const logs=new Journal(envNumber('LOG_BYTES',2_000_000),runId,'logId'),transactions=new Journal(envNumber('TRANSACTION_BYTES',5_000_000),runId);
 const log=(event:string,details:Row={})=>logs.add({level:'INFO',component:event.split('_')[0].toLowerCase(),event,...details});
 const controls=new Controls(log),stats=new Statistics(),active=new Map<string,{host:string,controller:AbortController}>();
 const hosts=new Hosts(arena.seed,log,envNumber('HOST_TTL_SECONDS',3600),id=>{controls.clearHost(id);for(const x of active.values())if(x.host===id)x.controller.abort()},envNumber('CLIENT_TOMBSTONE_TTL_SECONDS',3600),envNumber('CLIENT_TOMBSTONE_CAPACITY',10000),envNumber('DATABASE_BYTES',5_000_000));
 const sweep=setInterval(()=>hosts.sweep(),250);sweep.unref();
 for(const rule of arena.manifest.hooks??[])controls.add(rule);
 log('ENGINE_STARTED',{arena:arena.manifest.name??'arena',endpoints:arena.operations.length});
 const endpoints=()=>arena.operations.map(({id,method,path,op,handler})=>({id,method,path,definition:op,hasHandler:!!handler}));
 const api=createServer(async(req,res)=>{
  const start=performance.now(),transactionId=randomUUID(),controller=new AbortController();const abort=()=>{if(!res.writableFinished)controller.abort()};res.on('close',abort);
  let meta:Row={transactionId,virtualHost:null,virtualClient:req.headers['virtual-client']??null,testUuid:req.headers['test-uuid']??null,operationId:null};
  let request:Row={method:req.method,path:req.url,headers:req.headers},response:Row|undefined;let status:number|null=null;let finishStats:((s:number|null,ms:number)=>void)|undefined;const applied:string[]=[];
  try{
   if(active.size>=200)fail(503,'Concurrent request limit reached');
   const url=new URL(req.url??'/','http://localhost');const op=arena.operations.find(x=>x.method===req.method&&x.regex.test(url.pathname));
   const supplied=req.headers['virtual-client'];if(supplied!==undefined&&(typeof supplied!=='string'||supplied.includes(',')))fail(400,'Invalid virtual-client header');const client=typeof supplied==='string'?supplied:undefined;
   const host=hosts.resolve(client),db=host.db;const guard=()=>{hosts.assertCurrent(host,db);if(controller.signal.aborted)fail(410,'Request cancelled')};meta={...meta,virtualHost:host.id,operationId:op?.id??null};finishStats=stats.begin(meta);active.set(transactionId,{host:host.id,controller});
   log('REQUEST_STARTED',meta);if(!op)fail(404,'Endpoint not found');
   const parts=op.regex.exec(url.pathname)!;request={method:req.method,path:url.pathname,params:Object.fromEntries(op.names.map((k:string,i:number)=>[k,decodeURIComponent(parts[i+1])])),query:queryObject(url),headers:req.headers,body:await body(req)};
   if(controller.signal.aborted){res.destroy();return}guard();validate(op,request);const ctx={...meta,meta,request,applied};
   const before=await controls.apply('BEFORE',ctx,undefined,controller.signal);
   if(before.type==='DROP'||controller.signal.aborted){res.destroy();return}guard();
   if(before.type==='RESPONSE')response=before;
   else {
    if(op.handler){
     log('FUNCTION_STARTED',meta);
     let timer:ReturnType<typeof setTimeout>|undefined;let cancel:()=>void=()=>{};
     try{response=await Promise.race([Promise.resolve().then(()=>op.handler({request,database:db.observed((event,details)=>log(event,{...details,...meta,source:'handler'}),guard),operation:op.op,client:{virtualClient:meta.virtualClient,testUuid:meta.testUuid},signal:controller.signal,logger:(event:string,details:Row={})=>log(event,{...details,...meta})})),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new HttpError(504,'Handler timeout')),10000);cancel=()=>reject(new HttpError(410,'Request cancelled'));controller.signal.addEventListener('abort',cancel,{once:true})})]) as Row}finally{clearTimeout(timer);controller.signal.removeEventListener('abort',cancel);log('FUNCTION_FINISHED',meta)}
    }else response=defaultResponse(op);
    if(!response||typeof response!=='object')fail(500,'Handler must return response');
    if(controller.signal.aborted){res.destroy();return}
    const after=await controls.apply('AFTER',ctx,response,controller.signal);if(after.type==='DROP'||controller.signal.aborted){res.destroy();return}if(after.type==='RESPONSE')response=after;
   }
   guard();status=response.status;send(res,response.status,response.body,response.headers);
  }catch(e){if(controller.signal.aborted||res.destroyed){res.destroy();status=null}else{response=errorResponse(e);status=response.status;try{send(res,status,response.body)}catch{res.destroy();status=null}log('REQUEST_ERROR',{...meta,level:status!==null&&status>=500?'ERROR':'WARN',message:e instanceof Error?e.message:String(e)})}}
  finally{active.delete(transactionId);res.off('close',abort);const durationMs=performance.now()-start;finishStats?.(status,durationMs);transactions.add({...meta,request:safeRequest(request),response:status===null?null:{...response,headers:safeHeaders(response?.headers??{})},status,durationMs,outcome:status===null?'DROP':'HTTP',hooks:applied});log('REQUEST_FINISHED',{...meta,status,durationMs})}
 });
 const streams=new Set<ServerResponse>();
 function stream(req:IncomingMessage,res:ServerResponse,snapshot:()=>any){if(streams.size>=100)fail(503,'SSE capacity exceeded');res.writeHead(200,{'content-type':'text/event-stream','cache-control':'no-cache','connection':'keep-alive'});streams.add(res);let timer:ReturnType<typeof setInterval>;const stop=()=>{clearInterval(timer);streams.delete(res)};const tick=()=>{try{if(!res.write((()=>{const data=snapshot();return (data.runId&&Number.isSafeInteger(data.cursor)?'id: '+data.runId+':'+data.cursor+'\n':'')+'data: '+JSON.stringify(data)+'\n\n'})())){stop();res.end()}}catch{stop();res.end()}};timer=setInterval(tick,500);res.on('close',stop);tick()}
 const management=createServer(async(req,res)=>{
  try{
   hosts.sweep();const url=new URL(req.url??'/','http://localhost');const p=url.pathname.split('/').filter(Boolean).map(decodeURIComponent);const method=req.method;
   if(method==='GET'&&p[0]==='health')return send(res,200,{runId,status:'ok'});
   if(method==='GET'&&p[0]==='project')return send(res,200,{manifest:arena.manifest,runId});
   if(method==='GET'&&p[0]==='endpoints')return send(res,200,endpoints());
   if(method==='GET'&&p[0]==='functions')return send(res,200,endpoints().filter(e=>e.hasHandler));
   if(method==='GET'&&['logs','transactions','statistics','interceptions'].includes(p[0])){
    const filter=filters(url);let cursor=readNumber(url,'after',0,Number.MAX_SAFE_INTEGER);let previousRunId=url.searchParams.get('runId')??undefined;const lastEvent=req.headers['last-event-id'];if(typeof lastEvent==='string'&&p[1]==='stream'&&['logs','transactions'].includes(p[0])){const [previousRun,previousCursor]=lastEvent.split(':');if(/^\d+$/.test(previousCursor)&&Number.isSafeInteger(Number(previousCursor))){previousRunId=previousRun;cursor=Number(previousCursor);}}const limit=Math.max(1,readNumber(url,'limit',100,1000));const journal=p[0]==='logs'?logs:transactions;
    const snapshot=()=>{if(p[0]==='statistics')return stats.snapshot(filter);if(p[0]==='interceptions')return [...controls.pending.values()].map(x=>x.data).filter(x=>matches(x,filter));const result=journal.read(cursor,filter,limit,previousRunId);cursor=result.cursor;previousRunId=result.runId;return result};
    if(p[1]==='stream')return stream(req,res,snapshot);if(p[1]==='info'&&p[0]==='logs')return send(res,200,logs.read(0,{},1));return send(res,200,snapshot());
   }
   if(p[0]==='interceptions'&&p[1]&&method==='POST'){const resolution=await body(req)??{};hosts.sweep();controls.resolve(p[1],resolution);return send(res,204)}
   if(p[0]==='hooks'){
    if(method==='GET')return send(res,200,[...controls.rules.values()].filter(r=>matches(r,filters(url))));
    if(method==='POST'){const rule=await body(req)??{};if(rule.virtualHost)hosts.get(rule.virtualHost);if(rule.operationId&&!arena.operations.some(o=>o.id===rule.operationId))fail(400,'Unknown operation');return send(res,201,controls.add(rule))}
    if(method==='DELETE'&&p[1]){controls.remove(p[1]);return send(res,204)}
   }
   if(p[0]==='virtual-hosts'){
    if(!p[1]&&method==='GET')return send(res,200,hosts.list());
    if(!p[1]&&method==='POST'){const b=await body(req)??{};return send(res,201,hosts.describe(hosts.create(b.name,b.ttlSeconds,b.empty)))}
    const h=hosts.get(p[1]);
    if(!p[2]&&method==='GET')return send(res,200,hosts.describe(h));
    if(!p[2]&&method==='DELETE'){hosts.remove(h.id);return send(res,204)}
    if(p[2]==='extend-ttl'&&method==='POST')return send(res,200,hosts.extend(h.id,(await body(req))?.durationSeconds));
    if(p[2]==='reset'&&method==='POST'){hosts.reset(h.id);return send(res,204)}
    if(p[2]==='clients'){
     if(method==='GET')return send(res,200,[...h.clients]);
     if(method==='POST'){hosts.associate(h.id,(await body(req))?.clientId);return send(res,204)}
     if(method==='DELETE'&&p[3]){hosts.detach(h.id,p[3]);return send(res,204)}
    }
    if(p[2]==='database'){
     const input=['POST','PATCH'].includes(method??'')?await body(req):undefined;
     const current=hosts.get(h.id),db=current.db;
     const observed=db.observed((event,details)=>log(event,{...details,virtualHost:h.id,source:'management'}),()=>hosts.assertCurrent(current,db));
     if(!p[3]&&method==='GET')return send(res,200,observed.names());
     if(!p[3]&&method==='POST'){if(input!==undefined)fail(400,'Database reset expects no body');observed.reset();return send(res,204)}
     if(p[3]==='@info'&&!p[4]&&method==='GET')return send(res,200,observed.info());
     if(!p[3]||p.length>5)fail(404,'Database endpoint not found');
     let q:Row={};const raw=url.searchParams.get('filter');if(raw!==null){try{q=JSON.parse(raw)}catch{fail(400,'Invalid filter JSON')}}
     const c=observed.collection(p[3]);
     if(method==='GET'&&(!p[4]||p[4]==='count'||p[4]==='one'))return send(res,200,p[4]==='count'?{count:c.count(q)}:p[4]==='one'?c.findOne(q):c.find(q));
     if(!p[4]&&method==='POST')return send(res,201,c.insert(input));
     if(!p[4]&&method==='PATCH'){if(!input||typeof input!=='object'||Array.isArray(input)||!Object.hasOwn(input,'filter')||!Object.hasOwn(input,'patch'))fail(400,'Expected filter and patch');return send(res,200,{count:c.update(input.filter,input.patch)})}
     if(!p[4]&&method==='DELETE')return send(res,200,{count:c.delete(q)});
     fail(404,'Database endpoint not found');
    }
   }
   if(method==='GET'&&(url.pathname==='/'||url.pathname.startsWith('/assets/'))){const filename=url.pathname==='/'?'index.html':url.pathname.slice(1);if(!/^(index\.html|assets\/[\w.-]+)$/.test(filename))fail(404,'Not found');try{const data=await readFile(resolve('packages/console/dist',filename));res.setHeader('content-type',filename.endsWith('.js')?'text/javascript':filename.endsWith('.css')?'text/css':'text/html');return res.end(data)}catch{fail(404,'Console not built')}}
   fail(404,'Management endpoint not found');
  }catch(e){const r=errorResponse(e);if(!res.headersSent)send(res,r.status,r.body);else res.end()}
 });
 api.requestTimeout=30000;management.requestTimeout=30000;
 const listen=(server:ReturnType<typeof createServer>,port:number,bind:string)=>new Promise<number>((ok,reject)=>{server.once('error',reject);server.listen(port,bind,()=>{server.off('error',reject);ok((server.address() as any).port)})});
 return {api,management,hosts,logs,transactions,controls,stats,async start(apiPort=0,managementPort=0,bind='127.0.0.1'){const a=await listen(api,apiPort,bind);try{return {apiPort:a,managementPort:await listen(management,managementPort,bind)}}catch(e){api.close();throw e}},async close(){log('ENGINE_STOPPING');clearInterval(sweep);for(const x of active.values())x.controller.abort();for(const s of streams)s.end();await Promise.all([api,management].map(s=>new Promise<void>(ok=>{s.close(()=>ok());s.closeAllConnections()})))}};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){const runtime=await createRuntime(process.env.ARENA_DIR??'arenas/example');const ports=await runtime.start(envNumber('API_PORT',8080),envNumber('MANAGEMENT_PORT',3000),process.env.BIND_ADDRESS??'127.0.0.1');console.log(JSON.stringify(ports));for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>{void runtime.close().then(()=>process.exit(0))})}
