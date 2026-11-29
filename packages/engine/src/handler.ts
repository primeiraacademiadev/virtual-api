import {validateHeaderName,validateHeaderValue} from 'node:http';
import {HttpError,fail,clone,jsonValue} from './state.ts';
import type {Database,Row} from './state.ts';

export interface HandlerContext {
 request:Row;
 database:ReturnType<Database['observed']>;
 operation:Row;
 client:{virtualClient:string|null;testUuid:string|null};
 virtualHost:string;transactionId:string;operationId:string;
 signal:AbortSignal;
 logger:(event:string,details?:Row)=>void;
}
export interface HandlerResponse {status:number;headers?:Record<string,string>;body?:unknown}
export type Handler=(context:HandlerContext)=>HandlerResponse|Promise<HandlerResponse>;
export function validateHandlerResponse(value:any,maxBytes=1_000_000):HandlerResponse {
 if(!value||typeof value!=='object'||Array.isArray(value)||!Number.isInteger(value.status)||value.status<200||value.status>599)fail(500,'Invalid handler response status');
 const headers:Record<string,string>=Object.create(null);
 if(value.headers!==undefined){
  if(!value.headers||typeof value.headers!=='object'||Array.isArray(value.headers))fail(500,'Invalid handler response headers');
  for(const [name,v] of Object.entries(value.headers)){
   if(typeof v!=='string'||['content-length','transfer-encoding','connection'].includes(name.toLowerCase()))fail(500,'Invalid handler response header');
   try{validateHeaderName(name);validateHeaderValue(name,v)}catch{fail(500,'Invalid handler response header')}
   headers[name]=v;
  }
 }
 if(value.body!==undefined){
  if(value.status===204||value.status===205||value.status===304)fail(500,'Handler status forbids body');
  try{jsonValue(value.body)}catch{fail(500,'Invalid handler response JSON')}
  if(Buffer.byteLength(JSON.stringify(value.body))>maxBytes)fail(500,'Handler response too large');
 }
 return {status:value.status,headers,body:value.body===undefined?undefined:clone(value.body)};
}
export async function runHandler(options:{handler:Handler;request:Row;db:Database;operation:Row;meta:Row;signal:AbortSignal;guard:()=>void;timeoutMs:number;maxResponseBytes?:number;log:(event:string,details:Row)=>void}):Promise<HandlerResponse>{
 const {handler,request,db,operation,meta,signal,guard,timeoutMs,log}=options;
 const local=new AbortController();let open=true,timedOut=false;const started=performance.now(),deadline=started+timeoutMs;
 const close=()=>{open=false;local.abort()};
 const timeout=()=>{timedOut=true;close();return new HttpError(504,'Handler timeout')};
 const check=()=>{if(!open||signal.aborted)fail(410,'Handler context closed');if(performance.now()>=deadline)throw timeout();guard()};
 let timer:ReturnType<typeof setTimeout>|undefined;let cancel=()=>{};
 log('FUNCTION_STARTED',meta);
 try{
  const stop=new Promise<never>((_,reject)=>{
   timer=setTimeout(()=>reject(timeout()),timeoutMs);
   cancel=()=>{close();reject(new HttpError(410,'Request cancelled'))};
   signal.addEventListener('abort',cancel,{once:true});if(signal.aborted)cancel();
  });
  const work=Promise.resolve().then(()=>{
   check();
   return handler({request:clone(request),database:db.observed((event,details)=>log(event,{...details,...meta,source:'handler'}),check),operation:clone(operation),client:{virtualClient:meta.virtualClient,testUuid:meta.testUuid},virtualHost:meta.virtualHost,transactionId:meta.transactionId,operationId:meta.operationId,signal:local.signal,logger:(event,details={})=>{check();log(event,{...details,...meta})}});
  }).then(value=>{check();return validateHandlerResponse(value,options.maxResponseBytes)});
  const result=await Promise.race([stop,work]);
  log('FUNCTION_FINISHED',{...meta,outcome:'SUCCESS',durationMs:performance.now()-started});
  return result;
 }catch(error){
  const e=timedOut?new HttpError(504,'Handler timeout'):error;
  log(timedOut?'FUNCTION_TIMEOUT':signal.aborted?'FUNCTION_CANCELLED':'FUNCTION_ERROR',{...meta,level:signal.aborted?'WARN':'ERROR',durationMs:performance.now()-started,status:e instanceof HttpError?e.status:500});
  log('FUNCTION_FINISHED',{...meta,outcome:timedOut?'TIMEOUT':signal.aborted?'CANCELLED':'ERROR',durationMs:performance.now()-started});
  throw e;
 }finally{close();clearTimeout(timer);signal.removeEventListener('abort',cancel)}
}
