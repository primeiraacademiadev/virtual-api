import {createServer,request as httpRequest,validateHeaderName,validateHeaderValue} from 'node:http';
import type {IncomingMessage,ServerResponse} from 'node:http';
import {randomUUID} from 'node:crypto';
import {readFile,readdir,realpath} from 'node:fs/promises';
import {resolve,dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {loadArena,validate,defaultResponse,mediaType,preferredJsonMedia,responseHeaders,FORM_MEDIA} from './arena.ts';
import {Database,Journal,Hosts,HttpError,fail,matches} from './state.ts';
import {OperationGate,SnapshotStore,persistenceConfig} from './persistence.ts';
import type {Row} from './state.ts';
import {boundedTransaction} from './transaction.ts';
import type {Outcome} from './transaction.ts';
import {runHandler} from './handler.ts';
import type {HandlerRequest} from '../../arena-sdk/index.ts';
import {isBinaryMedia,responsePayload} from './representation.ts';
import {decodeForm,encodeForm} from './form.ts';
import {Controls,Statistics} from './controls.ts';

const envNumber=(key:string,fallback:number)=>{const n=Number(process.env[key]??fallback);if(!Number.isSafeInteger(n)||n<1)throw Error('Invalid '+key);return n};
async function body(req:IncomingMessage,maxBytes:number,allowed?:Record<string,unknown>){let size=0;const chunks:Buffer[]=[];for await(const c of req){const b=Buffer.from(c);size+=b.length;if(size>maxBytes)fail(413,'Request too large');chunks.push(b)}if(!size)return undefined;if(allowed&&!Object.hasOwn(allowed,mediaType(req.headers['content-type'])))fail(415,'Unsupported request media type');if(allowed&&mediaType(req.headers['content-type'])===FORM_MEDIA)return decodeForm(Buffer.concat(chunks));try{return JSON.parse(Buffer.concat(chunks).toString())}catch{fail(400,'Invalid JSON')}}
function sendSimulation(res:ServerResponse,status:number,data?:any,headers:Row={},maxBytes=Number.MAX_SAFE_INTEGER){if(!Number.isInteger(status)||status<200||status>599)fail(500,'Invalid response status');const type=mediaType(Object.entries(headers).find(([k])=>k.toLowerCase()==='content-type')?.[1]??'application/json');const payload=responsePayload(type,data,maxBytes);for(const [k,v] of Object.entries(headers)){if(!['content-length','transfer-encoding','connection'].includes(k.toLowerCase()))res.setHeader(k,String(v))}if(payload!==undefined&&!res.hasHeader('content-type'))res.setHeader('content-type','application/json');res.statusCode=status;res.end(payload)}
// The management API never emits an upstream response as executable markup.
function send(res:ServerResponse,status:number,data?:unknown){
 if(!Number.isInteger(status)||status<200||status>599)fail(500,'Invalid response status');
 res.statusCode=status;
 res.setHeader('Content-Type','application/json; charset=utf-8');
 res.setHeader('X-Content-Type-Options','nosniff');
 res.end(data===undefined?undefined:JSON.stringify(data));
}
const errorResponse=(error:unknown)=>({status:error instanceof HttpError?error.status:500,body:{error:error instanceof HttpError?error.message:'Internal simulation error'}});
// Load only built console artifacts from a trusted directory; request URLs never reach the filesystem.
async function consoleAssets(){
 const assets=new Map<string,{data:Buffer,type:string}>();
 try{
  const root=await realpath(resolve('packages/console/dist'));
  const index=await realpath(join(root,'index.html'));
  if(dirname(index)===root)assets.set('/',{data:await readFile(index),type:'text/html'});
  const dir=await realpath(join(root,'assets'));
  if(dirname(dir)!==root)return assets;
  for(const file of await readdir(dir,{withFileTypes:true})){
   if(!file.isFile()||!/^[-\w.]+\.(js|css)$/.test(file.name))continue;
   const path=join(dir,file.name);
   assets.set('/assets/'+file.name,{data:await readFile(path),type:file.name.endsWith('.js')?'text/javascript':'text/css'});
  }
 }catch{/* Console is optional for contract-only runtime. */}
 return assets;
}
const queryObject=(url:URL)=>{const result:Record<string,string|string[]>=Object.create(null);for(const [key,value] of url.searchParams){const prior=result[key];result[key]=prior===undefined?value:Array.isArray(prior)?[...prior,value]:[prior,value]}return result};
function filters(url:URL){let f:Row={};const raw=url.searchParams.get('filter');if(raw){try{f=JSON.parse(raw)}catch{fail(400,'Invalid filter')}if(!f||typeof f!=='object'||Array.isArray(f))fail(400,'Invalid filter')}for(const k of ['virtualHost','virtualClient','testUuid','operationId','level','component','event','transactionId','outcome','request.method','request.path']){const v=url.searchParams.get(k);if(v!==null)f[k]=v}const status=url.searchParams.get('status');if(status!==null){if(status==='null')f.status=null;else if(/^\d{3}$/.test(status)&&Number(status)>=200&&Number(status)<=599)f.status=Number(status);else fail(400,'Invalid status filter')}return f}
const readNumber=(url:URL,key:string,fallback:number,max:number)=>{const n=Number(url.searchParams.get(key)??fallback);if(!Number.isSafeInteger(n)||n<0||n>max)fail(400,'Invalid '+key);return n};
export async function createRuntime(directory:string){
 const arena=await loadArena(directory);const runId=randomUUID();const staticAssets=await consoleAssets();
 const requestBodyBytes=envNumber('REQUEST_BODY_BYTES',1_000_000),handlerResponseBytes=envNumber('HANDLER_RESPONSE_BYTES',1_000_000);
 const transactionBytes=envNumber('TRANSACTION_BYTES',100_000_000),transactionEntryBytes=Math.min(transactionBytes,envNumber('TRANSACTION_ENTRY_BYTES',5_000_000));
 if(transactionEntryBytes<1024)throw Error('Transaction capacity must be at least 1024 bytes');
 const logs=new Journal(envNumber('LOG_BYTES',2_000_000),runId,'logId'),transactions=new Journal(transactionBytes,runId);
 const log=(event:string,details:Row={})=>logs.add({level:'INFO',component:event.split('_')[0].toLowerCase(),event,...details});
 const handlerTimeoutMs=envNumber('HANDLER_TIMEOUT_MS',30000),interceptionTimeoutMs=envNumber('INTERCEPTION_TIMEOUT_MS',300000),consoleTimeoutMs=envNumber('CONSOLE_TIMEOUT_MS',360000);
 if([handlerTimeoutMs,interceptionTimeoutMs,consoleTimeoutMs].some(n=>n>2147483647))throw Error('Timeout exceeds timer limit');
 const controls=new Controls(log,interceptionTimeoutMs,{maxRules:envNumber('HOOK_CAPACITY',1000),maxRuleBytes:envNumber('HOOK_RULE_BYTES',64000),maxDelayMs:envNumber('HOOK_MAX_DELAY_MS',60000),maxPending:envNumber('INTERCEPTION_CAPACITY',100)}),stats=new Statistics(envNumber('STATISTICS_GROUP_CAPACITY',10000),runId),active=new Map<string,{host:string,controller:AbortController}>();
 const hosts=new Hosts(arena.seed,log,envNumber('HOST_TTL_SECONDS',3600),id=>{controls.clearHost(id);for(const x of active.values())if(x.host===id)x.controller.abort('HOST_CANCELLED')},envNumber('CLIENT_TOMBSTONE_TTL_SECONDS',3600),envNumber('CLIENT_TOMBSTONE_CAPACITY',10000),envNumber('DATABASE_BYTES',5_000_000));
 const persistenceSettings=persistenceConfig();
 const declaration=arena.manifest.persistence;
 if(persistenceSettings.mode!=='ephemeral'&&!declaration)throw Error('Arena does not declare persistent collections');
 const persistence=persistenceSettings.mode==='ephemeral'?null:new SnapshotStore(persistenceSettings,declaration!,arena.manifest.name,arena.stateValidator,envNumber('DATABASE_BYTES',5_000_000));
 const gate=new OperationGate();
 let lifecycle:'STARTING'|'RESTORING'|'READY'|'FAILED'|'STOPPING'='STARTING',restoreError:string|null=null;
 const withHost=<T,>(id:string,fn:()=>T|Promise<T>):Promise<T>=>persistence&&id==='default'?gate.run(fn):Promise.resolve().then(fn);
 const capture=()=>gate.snapshot(()=>{const db=hosts.get('default').db;return Object.fromEntries(db.names().map(n=>[n,db.collection(n).find()]))});
 const sweep=setInterval(()=>hosts.sweep(),250);sweep.unref();
 const registerHook=(rule:Row)=>{if(!rule||typeof rule!=='object'||Array.isArray(rule))fail(400,'Invalid rule');const id=rule.virtualHost===undefined?'default':rule.virtualHost;if(typeof id!=='string'||!id.trim())fail(400,'Invalid virtual host');hosts.get(id);if(rule.operationId!==undefined&&!arena.operations.some(o=>o.id===rule.operationId))fail(400,'Unknown operation');return controls.add(rule)};
 for(const rule of arena.manifest.hooks??[])registerHook(rule);
 log('ENGINE_STARTED',{arena:arena.manifest.name??'arena',endpoints:arena.operations.length});
 const endpoints=()=>arena.operations.map(({id,method,path,op,handler})=>({id,method,path,definition:op,hasHandler:!!handler}));
 const explorerAdmissions=new Map<string,string>();
 const api=createServer(async(req,res)=>{
  const start=performance.now(),transactionId=randomUUID(),controller=new AbortController();const abort=()=>{if(!res.writableFinished)controller.abort('CLIENT_DISCONNECTED')};res.on('close',abort);
  let meta:Row={transactionId,virtualHost:null,virtualClient:req.headers['virtual-client']??null,testUuid:req.headers['test-uuid']??null,operationId:null};
  let request:Row={method:req.method,path:req.url,headers:req.headers},response:Row|undefined;let status:number|null=null;let finishStats:((s:number|null,ms:number,outcome:string)=>void)|undefined;const applied:string[]=[],hookDecisions:Row[]=[];let outcome:Outcome='REJECTED',stage='admission';
  const cancelled=():Outcome=>controller.signal.reason==='HOST_CANCELLED'?'HOST_CANCELLED':controller.signal.reason==='ENGINE_CANCELLED'?'ENGINE_CANCELLED':'CLIENT_DISCONNECTED';
  const drop=()=>{outcome=controller.signal.aborted?cancelled():'HOOK_DROP';res.destroy()};
  log('REQUEST_STARTED',meta);
  try{
   if(lifecycle!=='READY')fail(503,'Simulation engine not ready');
   if(active.size>=200)fail(503,'Concurrent request limit reached');
   const url=new URL(req.url??'/','http://localhost');const op=arena.operations.find(x=>x.method===req.method&&x.regex.test(url.pathname));
   request={...request,rawPath:req.url,path:url.pathname,query:queryObject(url)};meta={...meta,operationId:op?.id??null};
   const supplied=req.headers['virtual-client'];if(supplied!==undefined&&(typeof supplied!=='string'||supplied.includes(',')))fail(400,'Invalid virtual-client header');const client=typeof supplied==='string'?supplied:undefined;
   const host=hosts.resolve(client),expected=req.headers['x-virtual-api-explorer-ticket'];if(typeof expected==='string'){const bound=explorerAdmissions.get(expected);explorerAdmissions.delete(expected);if(!bound||bound!==host.id)fail(409,'Explorer context changed');delete req.headers['x-virtual-api-explorer-ticket'];delete request.headers['x-virtual-api-explorer-ticket']}const db=host.db;const guard=()=>{hosts.assertCurrent(host,db);if(controller.signal.aborted)fail(410,'Request cancelled')};meta={...meta,virtualHost:host.id,operationId:op?.id??null};finishStats=stats.begin(meta);active.set(transactionId,{host:host.id,controller});
   log('REQUEST_ADMITTED',meta);if(!op)fail(404,'Endpoint not found');
   const parts=op.regex.exec(url.pathname)!;request={...request,method:req.method,path:url.pathname,params:Object.fromEntries(op.names.map((k:string,i:number)=>[k,decodeURIComponent(parts[i+1])])),query:queryObject(url),headers:req.headers};request.body=await body(req,requestBodyBytes,op.op.requestBody?op.bodyChecks:undefined);
   if(controller.signal.aborted){drop();return}guard();validate(op,request);const ctx={...meta,meta,request,applied,hookDecisions};stage='before';
   const before=await controls.apply('BEFORE',ctx,undefined,controller.signal);
   if(before.type==='DROP'||controller.signal.aborted){drop();return}guard();
   if(before.type==='RESPONSE'){response=before;if(before.reason==='INTERCEPTION_TIMEOUT')outcome='INTERCEPTION_TIMEOUT';}
   else {
    if(op.handler){
     stage='handler';response=await withHost(host.id,()=>{guard();return runHandler({handler:op.handler,request:request as HandlerRequest,db,operation:op.op,meta,signal:controller.signal,guard,timeoutMs:handlerTimeoutMs,maxResponseBytes:handlerResponseBytes,log})});
    }else{stage='default';response=defaultResponse(op);}
    if(!response||typeof response!=='object')fail(500,'Handler must return response');
    if(controller.signal.aborted){drop();return}
    stage='after';const after=await controls.apply('AFTER',ctx,response,controller.signal);if(after.type==='DROP'||controller.signal.aborted){drop();return}if(after.type==='RESPONSE'){response=after;if(after.reason==='INTERCEPTION_TIMEOUT')outcome='INTERCEPTION_TIMEOUT';}
   }
   guard();stage='send';status=response.status;const headers=responseHeaders(op,response.status,response.body,response.headers);for(const key of Object.keys(headers))if(['content-security-policy','x-content-type-options'].includes(key.toLowerCase()))delete headers[key];headers['content-security-policy']="sandbox; default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";headers['x-content-type-options']='nosniff';sendSimulation(res,response.status,response.body,headers,handlerResponseBytes);if(outcome!=='INTERCEPTION_TIMEOUT')outcome='HTTP';
  }catch(e){if(controller.signal.aborted||res.destroyed){outcome=cancelled();res.destroy();status=null}else{outcome=stage==='handler'?(e instanceof HttpError&&e.status===504&&e.message==='Handler timeout'?'HANDLER_TIMEOUT':'HANDLER_ERROR'):stage==='admission'?'REJECTED':'ENGINE_ERROR';response=errorResponse(e);status=response.status;try{if(!res.headersSent){for(const name of res.getHeaderNames())res.removeHeader(name);send(res,status,response.body)}else{res.destroy();status=null}}catch{res.destroy();status=null}log('REQUEST_ERROR',{...meta,level:status!==null&&status>=500?'ERROR':'WARN',message:stage==='handler'?'Handler failed':e instanceof HttpError?e.message:'Simulation error'})}}
  finally{active.delete(transactionId);res.off('close',abort);const durationMs=performance.now()-start;(finishStats??stats.begin(meta))(status,durationMs,outcome);transactions.add(boundedTransaction({...meta,request,response:status===null?null:{status,body:request.method==='HEAD'||[204,205,304].includes(status)?undefined:response?.body,headers:res.getHeaders()},status,durationMs,outcome,hooks:applied,hookDecisions},transactionEntryBytes));log('REQUEST_FINISHED',{...meta,status,durationMs,outcome})}
 });
 const streams=new Set<ServerResponse>();
 function stream(req:IncomingMessage,res:ServerResponse,snapshot:()=>any){if(streams.size>=100)fail(503,'SSE capacity exceeded');res.writeHead(200,{'content-type':'text/event-stream','cache-control':'no-cache','connection':'keep-alive'});streams.add(res);let timer:ReturnType<typeof setInterval>;const stop=()=>{clearInterval(timer);streams.delete(res)};const tick=()=>{try{if(!res.write((()=>{const data=snapshot();return (data.runId&&Number.isSafeInteger(data.cursor)?'id: '+data.runId+':'+data.cursor+'\n':'')+'data: '+JSON.stringify(data)+'\n\n'})())){stop();res.end()}}catch{stop();res.end()}};timer=setInterval(tick,500);res.on('close',stop);tick()}
 const management=createServer(async(req,res)=>{
  try{
   hosts.sweep();const url=new URL(req.url??'/','http://localhost');const p=url.pathname.split('/').filter(Boolean).map(decodeURIComponent);const method=req.method;
   if(method==='GET'&&p[0]==='health')return send(res,200,{runId,status:'ok'});
   if(method==='GET'&&p[0]==='ready')return send(res,lifecycle==='READY'?200:503,{runId,status:lifecycle,openForRequests:lifecycle==='READY'});
   if(method==='GET'&&p[0]==='persistence'&&p[1]==='status'&&p.length===2){
    const status=persistence?.status()??{mode:'ephemeral'};
    return send(res,200,{...status,lifecycle,restoreError,dirty:persistence&&lifecycle==='READY'?await persistence.dirty(capture):null});
   }
   if(p[0]==='persistence'&&p[1]==='dumps'&&method==='GET'&&p.length<=3){
    if(!persistence)fail(409,'Persistence disabled');
    if(!p[2])return send(res,200,await persistence.list());
    if(!/^dump-\d{16}\.json$/.test(p[2])||!(await persistence.list()).includes(p[2]))fail(404,'Dump not found');
    return send(res,200,await persistence.read(p[2]));
   }
   if(p[0]==='persistence'&&p[1]==='save'&&method==='POST'&&p.length===2){
    if(!persistence)fail(409,'Persistence disabled');if(lifecycle!=='READY')fail(503,'Simulation engine not ready');
    if(persistence.status().saving)fail(409,'Save already in progress');
    const dump=await persistence.save(capture,true);return send(res,201,{revision:dump!.revision,savedAt:dump!.savedAt});
   }
   if(lifecycle!=='READY'&&!(method==='GET'&&(url.pathname==='/'||url.pathname.startsWith('/assets/')||['logs','project'].includes(p[0]))))fail(503,'Simulation engine not ready');
   if(method==='GET'&&p[0]==='project')return send(res,200,{manifest:arena.manifest,runId,timeouts:{handlerTimeoutMs,interceptionTimeoutMs,consoleTimeoutMs}});
   if(method==='GET'&&p[0]==='endpoints')return send(res,200,endpoints());
   // Public same-origin explorer gateway: only a loaded operation on the local simulation listener.
   if(method==='POST'&&p[0]==='virtual-hosts'&&p[2]==='explore'&&p.length===3){
    const input=await body(req,requestBodyBytes);const h=hosts.get(p[1]);
    if(!input||typeof input!=='object'||Array.isArray(input)||typeof input.clientId!=='string'||!h.clients.has(input.clientId))fail(409,'Console client is not associated with selected host');
    const op=arena.operations.find(x=>x.id===input.operationId);if(!op)fail(404,'Operation not found');
    const params=input.params??{},query=input.query??{},headers=input.headers??{};
    for(const v of [params,query,headers])if(!v||typeof v!=='object'||Array.isArray(v))fail(400,'Expected parameter object');
    const target=op.path.split('/').map((segment:string)=>{if(!segment.startsWith('{')||!segment.endsWith('}'))return segment;const key=segment.slice(1,-1);if(!Object.hasOwn(params,key)||!['string','number','boolean'].includes(typeof params[key]))fail(400,'Missing path parameter '+key);const value=String(params[key]);if(!value||value==='.'||value==='..')fail(400,'Invalid path parameter');return encodeURIComponent(value)}).join('/');
    if(!target.startsWith('/')||target.startsWith('//')||!op.regex.test(target))fail(400,'Invalid operation path');
    const qs=new URLSearchParams();for(const [key,value] of Object.entries(query)){if(!['string','number','boolean'].includes(typeof value))fail(400,'Expected scalar query parameter');qs.set(key,String(value))}
    const forwarded:Record<string,string>={};for(const [key,value] of Object.entries(headers)){const name=key.toLowerCase();if(typeof value!=='string'||['host','virtual-client','connection','content-length','transfer-encoding','upgrade','expect','trailer','te','x-virtual-api-explorer-ticket'].includes(name)||Object.hasOwn(forwarded,name))fail(400,'Invalid explorer header');try{validateHeaderName(key);validateHeaderValue(key,value)}catch{fail(400,'Invalid explorer header')}forwarded[name]=value}
    forwarded['virtual-client']=input.clientId;let payload:string|undefined;if(input.body!==undefined){forwarded['content-type']??=preferredJsonMedia(op.op.requestBody?.content)??'application/json';payload=mediaType(forwarded['content-type'])===FORM_MEDIA?encodeForm(input.body):JSON.stringify(input.body);forwarded['content-length']=String(Buffer.byteLength(payload))}
    const address=api.address();if(!address||typeof address==='string')fail(503,'Simulation listener unavailable');
    const ticket=randomUUID();explorerAdmissions.set(ticket,h.id);forwarded['x-virtual-api-explorer-ticket']=ticket;
    const result=await new Promise<Row>((ok)=>{
     let done=false;const finish=(result:Row)=>{if(done)return;done=true;explorerAdmissions.delete(ticket);clearTimeout(timer);res.off('close',cancel);ok(result)};
     const outbound=httpRequest({hostname:address.address==='0.0.0.0'?'127.0.0.1':address.address==='::'?'::1':address.address,port:address.port,method:op.method,path:target+(qs.size?'?'+qs:''),headers:forwarded},incoming=>{
      let bytes=0;const chunks:Buffer[]=[];incoming.on('data',chunk=>{bytes+=chunk.length;if(bytes<=requestBodyBytes)chunks.push(chunk)});incoming.on('end',()=>{const binary=isBinaryMedia(mediaType(incoming.headers['content-type'])),buffer=Buffer.concat(chunks);finish({status:incoming.statusCode,headers:incoming.headers,bodyText:binary?'':buffer.toString(),...(binary?{bodyBase64:buffer.toString('base64')}:{}),truncated:bytes>requestBodyBytes})});incoming.on('aborted',()=>finish({status:null,transportError:'Response interrupted'}));incoming.on('error',()=>finish({status:null,transportError:'Response interrupted'}));
     });
     const cancel=()=>{outbound.destroy();finish({status:null,transportError:'Console disconnected'})};const timer=setTimeout(()=>{outbound.destroy();finish({status:null,transportError:'Explorer timeout'})},consoleTimeoutMs);
     res.on('close',cancel);outbound.on('error',()=>finish({status:null,transportError:'Simulation connection closed'}));outbound.end(payload);
    });
    if(!res.destroyed)return send(res,200,result);return;
   }
   if(method==='GET'&&p[0]==='functions')return send(res,200,endpoints().filter(e=>e.hasHandler));
   if(method==='GET'&&['logs','transactions','statistics','interceptions'].includes(p[0])){
    const filter=filters(url);let cursor=readNumber(url,'after',0,Number.MAX_SAFE_INTEGER);let previousRunId=url.searchParams.get('runId')??undefined;const lastEvent=req.headers['last-event-id'];if(typeof lastEvent==='string'&&p[1]==='stream'&&['logs','transactions'].includes(p[0])){const [previousRun,previousCursor]=lastEvent.split(':');if(/^\d+$/.test(previousCursor)&&Number.isSafeInteger(Number(previousCursor))){previousRunId=previousRun;cursor=Number(previousCursor);}}const limit=Math.max(1,readNumber(url,'limit',100,1000));const journal=p[0]==='logs'?logs:transactions;
    const snapshot=()=>{if(p[0]==='statistics')return stats.snapshot(filter);if(p[0]==='interceptions')return [...controls.pending.values()].map(x=>x.data).filter(x=>matches(x,filter));const result=journal.read(cursor,filter,limit,previousRunId);cursor=result.cursor;previousRunId=result.runId;return result};
    if(p[0]==='transactions'&&p[1]&&p[1]!=='stream'){const entry=transactions.read(0,{transactionId:p[1]},1).entries[0];if(!entry)fail(404,'Transaction not retained');return send(res,200,entry)}
    if(p[1]==='stream')return stream(req,res,snapshot);if(p[1]==='info'&&p[0]==='logs')return send(res,200,logs.read(0,{},1));return send(res,200,snapshot());
   }
   if(p[0]==='interceptions'&&p[1]&&p.length===2&&method==='POST'){const resolution=await body(req,requestBodyBytes)??{};hosts.sweep();controls.resolve(p[1],resolution);return send(res,204)}
   if(p[0]==='hooks'){
    if(method==='GET'){const filter=filters(url);return send(res,200,[...controls.rules.values()].filter(r=>matches(r,filter)))}
    if(method==='POST'){const rule=await body(req,requestBodyBytes);return send(res,201,registerHook(rule))}
    if(method==='DELETE'&&p[1]){controls.remove(p[1]);return send(res,204)}
   }
   if(p[0]==='virtual-hosts'){
    if(!p[1]&&method==='GET')return send(res,200,hosts.list());
    if(!p[1]&&method==='POST'){const b=await body(req,requestBodyBytes)??{};return send(res,201,hosts.describe(hosts.create(b.name,b.ttlSeconds,b.empty)))}
    const h=hosts.get(p[1]);
    if(!p[2]&&method==='GET')return send(res,200,hosts.describe(h));
    if(!p[2]&&method==='DELETE'){hosts.remove(h.id);return send(res,204)}
    if(p[2]==='extend-ttl'&&method==='POST')return send(res,200,hosts.extend(h.id,(await body(req,requestBodyBytes))?.durationSeconds));
    if(p[2]==='reset'&&method==='POST'){if(persistence&&h.id==='default')fail(409,'Reset disabled for persistent host');hosts.reset(h.id);return send(res,204)}
    if(p[2]==='clients'){
     if(method==='GET')return send(res,200,[...h.clients]);
     if(method==='POST'){hosts.associate(h.id,(await body(req,requestBodyBytes))?.clientId);return send(res,204)}
     if(method==='DELETE'&&p[3]){hosts.detach(h.id,p[3]);return send(res,204)}
    }
    if(p[2]==='database'){
     const input=['POST','PATCH'].includes(method??'')?await body(req,requestBodyBytes):undefined;
     return await withHost(h.id,()=>{
     if(lifecycle!=='READY')fail(503,'Simulation engine not ready');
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
     });
    }
   }
   if(method==='GET'&&(url.pathname==='/'||url.pathname.startsWith('/assets/'))){const asset=staticAssets.get(url.pathname);if(!asset)fail(404,'Console asset not found');res.setHeader('content-type',asset.type);res.setHeader('x-content-type-options','nosniff');return res.end(asset.data)}
   fail(404,'Management endpoint not found');
  }catch(e){const r=errorResponse(e);if(!res.headersSent)send(res,r.status,r.body);else res.end()}
 });
 api.requestTimeout=30000;management.requestTimeout=30000;
 const listen=(server:ReturnType<typeof createServer>,port:number,bind:string)=>new Promise<number>((ok,reject)=>{server.once('error',reject);server.listen(port,bind,()=>{server.off('error',reject);ok((server.address() as any).port)})});
 return {api,management,hosts,logs,transactions,controls,stats,async start(apiPort=0,managementPort=0,bind='127.0.0.1'){
  const a=await listen(api,apiPort,bind);let m:number;try{m=await listen(management,managementPort,bind)}catch(e){api.close();throw e}
  if(persistence){lifecycle='RESTORING';try{const restored=await persistence.restore(arena.seed);const db=new Database(restored,envNumber('DATABASE_BYTES',5_000_000));db.blockReset();hosts.get('default').db=db;
   lifecycle='READY';persistence.start(capture,()=>log('PERSISTENCE_SAVE_FAILED',{level:'ERROR'}));
  }catch(e){restoreError=e instanceof Error?e.message:String(e);lifecycle='FAILED';log('PERSISTENCE_RESTORE_FAILED',{level:'ERROR'})}}
  else lifecycle='READY';
  return {apiPort:a,managementPort:m};
 },async close(){lifecycle='STOPPING';log('ENGINE_STOPPING');clearInterval(sweep);for(const x of active.values())x.controller.abort('ENGINE_CANCELLED');for(const s of streams)s.end();await persistence?.stop();await Promise.all([api,management].map(s=>new Promise<void>(ok=>{s.close(()=>ok());s.closeAllConnections()})))}};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){const runtime=await createRuntime(process.env.ARENA_DIR??'arenas/example');const ports=await runtime.start(envNumber('API_PORT',8080),envNumber('MANAGEMENT_PORT',3000),process.env.BIND_ADDRESS??'127.0.0.1');console.log(JSON.stringify(ports));for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>{void runtime.close().then(()=>process.exit(0))})}
