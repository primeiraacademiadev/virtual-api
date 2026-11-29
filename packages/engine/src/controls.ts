import {randomUUID} from 'node:crypto';
import {validateHeaderName,validateHeaderValue} from 'node:http';
import {fail,matches,clone,jsonValue,jsonEqual} from './state.ts';
import type {Row} from './state.ts';
type HookLimits={maxRules:number;maxRuleBytes:number;maxDelayMs:number;maxPending:number};
const defaults:HookLimits={maxRules:1000,maxRuleBytes:64000,maxDelayMs:60000,maxPending:100};
function object(value:any){return value!==null&&typeof value==='object'&&!Array.isArray(value)}
function selectorMatch(actual:any,filter:Row){return Object.entries(filter).every(([key,value])=>{
 let current=actual;for(const part of key.split('.')){if(current===null||typeof current!=='object'||!Object.hasOwn(current,part))return false;current=current[part]}return jsonEqual(current,value);
})}
export class Controls {
  rules=new Map<string,Row>(); pending=new Map<string,{data:Row,finish:(x:Row)=>void;expire:()=>void;deadline:number}>();
  private interceptionTimeoutMs:number;private limits:HookLimits;
  private log:(event:string,details:Row)=>void;
  constructor(log:(event:string,details:Row)=>void,interceptionTimeoutMs=300000,limits:Partial<HookLimits>={}){
   this.log=log;this.interceptionTimeoutMs=interceptionTimeoutMs;this.limits={...defaults,...limits};
   if(Object.values(this.limits).some(n=>!Number.isSafeInteger(n)||n<1)||this.limits.maxDelayMs>2147483647)fail(400,'Invalid hook limits');
  }
  add(rule:Row){
   if(!object(rule))fail(400,'Invalid rule');jsonValue(rule);
   if(this.rules.size>=this.limits.maxRules)fail(507,'Rule capacity exceeded');
   const virtualHost=rule.virtualHost===undefined?'default':rule.virtualHost;
   if(typeof virtualHost!=='string'||!virtualHost.trim()||virtualHost.length>256)fail(400,'Invalid virtual host');
   if(rule.operationId!==undefined&&(typeof rule.operationId!=='string'||!rule.operationId.trim()))fail(400,'Invalid operation');
   if(!['BEFORE','AFTER'].includes(rule.phase)||!object(rule.action)||!['ERROR','DELAY','DROP','INTERCEPT','RESPONSE'].includes(rule.action.type))fail(400,'Invalid rule');
   if(rule.remainingMatches!==undefined&&(!Number.isSafeInteger(rule.remainingMatches)||rule.remainingMatches<1))fail(400,'Invalid occurrence limit');
   if(rule.priority!==undefined&&!Number.isSafeInteger(rule.priority))fail(400,'Invalid priority');
   const selectors:Row=Object.create(null);
   if(rule.selectors!==undefined){
    if(!object(rule.selectors))fail(400,'Invalid selectors');
    for(const [part,filter] of Object.entries(rule.selectors)){
     if(!['headers','path','params','query','body'].includes(part)||!object(filter))fail(400,'Invalid selectors');
     const normalized=part==='path'?'params':part;
     const target=selectors[normalized]??=Object.create(null);
     for(const [raw,value] of Object.entries(filter as Row)){
      const key=part==='headers'?raw.toLowerCase():raw;
      if(!key||key.split('.').some(x=>!x))fail(400,'Invalid selector path');
      if(Object.hasOwn(target,key)&&!jsonEqual(target[key],value))fail(400,'Conflicting selector');
      target[key]=value;
     }
    }
   }
   const a=rule.action;
   if(a.type==='RESPONSE'&&(!Number.isInteger(a.status)||a.status<200||a.status>599))fail(400,'Invalid response status');
   if(a.type==='ERROR'&&(!Number.isInteger(a.status)||a.status<400||a.status>599))fail(400,'Invalid error status');
   if(a.type==='DELAY'&&(!Number.isInteger(a.delayMs)||a.delayMs<0||a.delayMs>this.limits.maxDelayMs))fail(400,'Invalid delay');
   if(a.type==='INTERCEPT'&&a.timeoutMs!==undefined&&(!Number.isInteger(a.timeoutMs)||a.timeoutMs<1||a.timeoutMs>2147483647))fail(400,'Invalid timeout');
   if(a.headers!==undefined){if(!object(a.headers))fail(400,'Invalid headers');for(const [name,value] of Object.entries(a.headers)){if(typeof value!=='string'||['content-length','transfer-encoding','connection'].includes(name.toLowerCase()))fail(400,'Invalid header');try{validateHeaderName(name);validateHeaderValue(name,value)}catch{fail(400,'Invalid header')}}}
   const id=randomUUID();const item:Row={...clone(rule),virtualHost,selectors:clone(selectors),priority:rule.priority??0,id,matchedCount:0};
   if(Buffer.byteLength(JSON.stringify(item))>this.limits.maxRuleBytes)fail(413,'Rule too large');
   this.rules.set(id,item);this.log('HOOK_REGISTERED',{hookId:id,virtualHost,phase:item.phase});return clone(item);
  }
  remove(id:string){const r=this.rules.get(id);if(!r)fail(404,'Hook not found');this.rules.delete(id);this.log('HOOK_REMOVED',{hookId:id,virtualHost:r.virtualHost,phase:r.phase})}
  clearHost(id:string){for(const [key,r] of this.rules)if(r.virtualHost===id){this.rules.delete(key);this.log('HOOK_REMOVED',{hookId:key,virtualHost:id,reason:'HOST_CLEANUP'})}for(const p of this.pending.values())if(p.data.virtualHost===id)p.finish({type:'DROP'})}
  select(phase:string,ctx:Row){
   const candidates=[...this.rules.values()].filter(r=>r.phase===phase&&r.virtualHost===(ctx.virtualHost??'default')&&(!r.operationId||r.operationId===ctx.operationId)&&Object.entries(r.selectors).every(([part,filter])=>selectorMatch(ctx.request[part],filter as Row)));
   const specificity=(r:Row)=>Number(!!r.operationId)+Object.values(r.selectors).reduce<number>((n,x)=>n+Object.keys(x as object).length,0);
   // Stable sort preserves Map insertion order for equal specificity and priority.
   candidates.sort((a,b)=>specificity(b)-specificity(a)||b.priority-a.priority);
   const r=candidates[0];if(!r)return null;
   r.matchedCount++;if(r.remainingMatches!==undefined&&--r.remainingMatches===0){this.rules.delete(r.id);this.log('HOOK_EXHAUSTED',{...ctx.meta,virtualHost:r.virtualHost,hookId:r.id,phase})}
   this.log('HOOK_MATCHED',{...ctx.meta,virtualHost:r.virtualHost,hookId:r.id,phase,action:r.action.type,matchedCount:r.matchedCount,remainingMatches:r.remainingMatches});return r;
  }
  async apply(phase:string,ctx:Row,response:Row|undefined,signal:AbortSignal):Promise<Row>{
    if(signal.aborted)return {type:'DROP',reason:'CANCELLED'};
    const r=this.select(phase,ctx);if(!r)return {type:'CONTINUE'};ctx.applied.push(r.id);const a=r.action;const decision:Row={hookId:r.id,phase,action:a.type};ctx.hookDecisions?.push(decision);const finish=(result:Row)=>{decision.result=result.type;if(result.status!==undefined)decision.status=result.status;if(result.reason)decision.reason=result.reason;return result};
    if(signal.aborted)return finish({type:'DROP',reason:'CANCELLED'});
    if(a.type==='DELAY'){await new Promise<void>(resolve=>{const done=()=>{clearTimeout(timer);signal.removeEventListener('abort',done);resolve()};const timer=setTimeout(done,a.delayMs);signal.addEventListener('abort',done,{once:true})});return finish({type:signal.aborted?'DROP':'CONTINUE'})}
    if(a.type==='ERROR'||a.type==='RESPONSE')return finish({type:'RESPONSE',status:a.status,headers:a.headers,body:a.body});
    if(a.type==='DROP')return finish(a);
    if(this.pending.size>=this.limits.maxPending)fail(507,'Interception capacity exceeded');
    const id=randomUUID();decision.interceptionId=id;return new Promise(resolve=>{
      const done=(x:Row)=>{if(!this.pending.delete(id))return;clearTimeout(timer);signal.removeEventListener('abort',abort);this.log('INTERCEPTION_RESOLVED',{...ctx.meta,interceptionId:id,result:x.type,reason:x.reason,status:x.status});resolve(finish(x))};
      const abort=()=>done({type:'DROP',reason:'CANCELLED'});const timeout=a.timeoutMs??this.interceptionTimeoutMs;const deadline=performance.now()+timeout;const expire=()=>done({type:'RESPONSE',status:504,reason:'INTERCEPTION_TIMEOUT',body:{error:'Interception timeout'}});const timer=setTimeout(expire,timeout);
      this.pending.set(id,{data:{...ctx.meta,id,operationId:ctx.operationId,phase,request:ctx.request,response,expiresAt:Date.now()+timeout},finish:done,expire,deadline});
      signal.addEventListener('abort',abort,{once:true});this.log('REQUEST_INTERCEPTED',{...ctx.meta,interceptionId:id});
    })
  }
  resolve(id:string,action:Row){
   const p=this.pending.get(id);if(!p)fail(404,'Interception not found');
   if(performance.now()>=p.deadline){p.expire();fail(404,'Interception expired')}
   if(!object(action)||!['CONTINUE','DROP','RESPONSE'].includes(action.type))fail(400,'Invalid resolution');
   jsonValue(action);
   const allowed=action.type==='RESPONSE'?['type','status','headers','body']:['type'];
   if(Object.keys(action).some(k=>!allowed.includes(k)))fail(400,'Unexpected resolution field');
   if(action.type==='RESPONSE'){
    if(!Number.isInteger(action.status)||action.status<200||action.status>599)fail(400,'Invalid status');
    if(action.body!==undefined&&([204,205,304].includes(action.status)||p.data.request.method==='HEAD'))fail(400,'HTTP response cannot contain a body');
    if(action.headers!==undefined){
     if(!object(action.headers))fail(400,'Invalid headers');
     const names=new Set<string>();
     for(const [name,value] of Object.entries(action.headers)){
      const key=name.toLowerCase();if(typeof value!=='string'||names.has(key)||['content-length','transfer-encoding','connection'].includes(key))fail(400,'Invalid header');
      try{validateHeaderName(name);validateHeaderValue(name,value)}catch{fail(400,'Invalid header')}names.add(key);
     }
    }
   }
   p.finish(clone(action));
  }
}
type Counters={requests:number;pending:number;completed:number;totalMs:number;minMs:number|null;maxMs:number|null;drops:number;statuses:Record<string,number>;outcomes:Record<string,number>};
const counters=():Counters=>({requests:0,pending:0,completed:0,totalMs:0,minMs:null,maxMs:null,drops:0,statuses:{},outcomes:{}});
function mergeCounters(target:Counters,source:Counters){
 for(const k of ['requests','pending','completed','totalMs','drops'] as const)target[k]+=source[k];
 if(source.minMs!==null)target.minMs=target.minMs===null?source.minMs:Math.min(target.minMs,source.minMs);
 if(source.maxMs!==null)target.maxMs=target.maxMs===null?source.maxMs:Math.max(target.maxMs,source.maxMs);
 for(const k of ['statuses','outcomes'] as const)for(const [name,n] of Object.entries(source[k]))target[k][name]=(target[k][name]??0)+n;
 return target;
}
const summary=(c:Counters)=>({...clone(c),averageMs:c.completed?c.totalMs/c.completed:null});
export class Statistics {
 private groups=new Map<string,Row&Counters>();private endpoints=new Map<string,Row&Counters>();
 private total=counters();private overflowTotals=counters();private maxGroups:number;private runId:string;
 constructor(maxGroups=10000,runId:string=randomUUID()){if(!Number.isSafeInteger(maxGroups)||maxGroups<1)fail(400,'Invalid statistics capacity');this.maxGroups=maxGroups;this.runId=runId}
 begin(meta:Row){
  const dims={virtualHost:meta.virtualHost??null,virtualClient:meta.virtualClient??null,testUuid:meta.testUuid??null,operationId:meta.operationId??null};
  const key=JSON.stringify(dims);let group=this.groups.get(key);
  if(!group&&this.groups.size<this.maxGroups){group={...dims,...counters()};this.groups.set(key,group)}
  // operationId comes only from the finite loaded Arena, or null for unmatched requests.
  const endpointKey=JSON.stringify(dims.operationId);let endpoint=this.endpoints.get(endpointKey);
  if(!endpoint){endpoint={operationId:dims.operationId,...counters()};this.endpoints.set(endpointKey,endpoint)}
  const targets=[this.total,endpoint,group??this.overflowTotals];
  for(const c of targets){c.requests++;c.pending++}
  let finished=false;
  return (status:number|null,ms:number,outcome='HTTP')=>{
   if(finished)return;finished=true;
   for(const c of targets){c.pending--;c.completed++;c.totalMs+=ms;c.minMs=c.minMs===null?ms:Math.min(c.minMs,ms);c.maxMs=c.maxMs===null?ms:Math.max(c.maxMs,ms);if(status===null)c.drops++;else c.statuses[status]=(c.statuses[status]??0)+1;c.outcomes[outcome]=(c.outcomes[outcome]??0)+1}
  }
 }
 snapshot(filter:Row={}){
  const allowed=['virtualHost','virtualClient','testUuid','operationId'];if(Object.keys(filter).some(k=>!allowed.includes(k)))fail(400,'Invalid statistics filter');
  const groups=[...this.groups.values()].filter(g=>matches(g,filter));
  const keys=Object.keys(filter),global=keys.length===0,endpointOnly=keys.length===1&&keys[0]==='operationId';
  const exact=global||endpointOnly||this.overflowTotals.requests===0;
  const byEndpoint=new Map<string,Row&Counters>();
  for(const g of groups){const key=JSON.stringify(g.operationId);let e=byEndpoint.get(key);if(!e){e={operationId:g.operationId,...counters()};byEndpoint.set(key,e)}mergeCounters(e,g)}
  const endpointRows=global||endpointOnly?[...this.endpoints.values()].filter(e=>matches(e,filter)):[...byEndpoint.values()];
  const total=global?this.total:endpointRows.reduce((c,e)=>mergeCounters(c,e),counters());
  return {runId:this.runId,...summary(total),exact,overflow:this.overflowTotals.requests,overflowTotals:summary(this.overflowTotals),maxGroups:this.maxGroups,retainedGroups:this.groups.size,groups:groups.map(g=>({...g,...summary(g)})),endpoints:endpointRows.map(e=>({...e,...summary(e)}))};
 }
}
