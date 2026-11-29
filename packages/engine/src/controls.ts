import {randomUUID} from 'node:crypto';
import {fail,matches,clone} from './state.ts';
import type {Row} from './state.ts';
export class Controls {
  rules=new Map<string,Row>(); pending=new Map<string,{data:Row,finish:(x:Row)=>void}>();
  private interceptionTimeoutMs:number;
  private log:(event:string,details:Row)=>void;
  constructor(log:(event:string,details:Row)=>void,interceptionTimeoutMs=300000){this.log=log;this.interceptionTimeoutMs=interceptionTimeoutMs}
  add(rule:Row){
    if(this.rules.size>=1000)fail(507,'Rule capacity exceeded');
    if(!['BEFORE','AFTER'].includes(rule.phase)||!['ERROR','DELAY','DROP','INTERCEPT','RESPONSE'].includes(rule.action?.type))fail(400,'Invalid rule');
    if(rule.remainingMatches!==undefined&&(!Number.isSafeInteger(rule.remainingMatches)||rule.remainingMatches<1))fail(400,'Invalid occurrence limit');
    if(rule.selectors!==undefined&&(!rule.selectors||typeof rule.selectors!=='object'||Array.isArray(rule.selectors)||Object.entries(rule.selectors).some(([k,v])=>!['headers','path','params','query','body'].includes(k)||!v||typeof v!=='object'||Array.isArray(v))))fail(400,'Invalid selectors');if(rule.priority!==undefined&&!Number.isSafeInteger(rule.priority))fail(400,'Invalid priority');if(Buffer.byteLength(JSON.stringify(rule))>64000)fail(413,'Rule too large');const a=rule.action;if(a.type==='RESPONSE'&&(!Number.isInteger(a.status)||a.status<200||a.status>599))fail(400,'Invalid response status');if(a.type==='ERROR'&&(!Number.isInteger(a.status)||a.status<400||a.status>599))fail(400,'Invalid error status');
    if(a.type==='DELAY'&&(!Number.isInteger(a.delayMs)||a.delayMs<0||a.delayMs>60000))fail(400,'Invalid delay');
    if(a.type==='INTERCEPT'&&a.timeoutMs!==undefined&&(!Number.isInteger(a.timeoutMs)||a.timeoutMs<1||a.timeoutMs>2147483647))fail(400,'Invalid timeout');
    const id=randomUUID();const item:Row={...clone(rule),id};this.rules.set(id,item);this.log('HOOK_REGISTERED',{hookId:id,virtualHost:item.virtualHost});return item;
  }
  remove(id:string){if(!this.rules.delete(id))fail(404,'Hook not found');this.log('HOOK_REMOVED',{hookId:id})}
  clearHost(id:string){for(const [key,r] of this.rules)if(r.virtualHost===id)this.rules.delete(key);for(const p of this.pending.values())if(p.data.virtualHost===id)p.finish({type:'DROP'})}
  select(phase:string,ctx:Row){const candidates=[...this.rules.values()].filter(r=>r.phase===phase&&(!r.virtualHost||r.virtualHost===ctx.virtualHost)&&(!r.operationId||r.operationId===ctx.operationId)&&(!r.selectors||Object.entries(r.selectors).every(([part,filter])=>matches(ctx.request[part==='path'?'params':part],part==='headers'?Object.fromEntries(Object.entries(filter as Row).map(([k,v])=>[k.toLowerCase(),v])):filter as Row))));
    const specificity=(r:Row)=>Number(!!r.virtualHost)+Number(!!r.operationId)+Object.values(r.selectors??{}).reduce<number>((n,x)=>n+Object.keys(x as object).length,0);
    candidates.sort((a,b)=>specificity(b)-specificity(a)||(b.priority??0)-(a.priority??0));
    const r=candidates[0];if(r){if(r.remainingMatches!==undefined&&--r.remainingMatches===0)this.rules.delete(r.id);this.log('HOOK_MATCHED',{...ctx.meta,hookId:r.id});return r}return null
  }
  async apply(phase:string,ctx:Row,response:Row|undefined,signal:AbortSignal):Promise<Row>{
    const r=this.select(phase,ctx);if(!r)return {type:'CONTINUE'};ctx.applied.push(r.id);const a=r.action;const decision:Row={hookId:r.id,phase,action:a.type};ctx.hookDecisions?.push(decision);const finish=(result:Row)=>{decision.result=result.type;if(result.status!==undefined)decision.status=result.status;if(result.reason)decision.reason=result.reason;return result};
    if(signal.aborted)return finish({type:'DROP',reason:'CANCELLED'});
    if(a.type==='DELAY'){await new Promise<void>(resolve=>{const done=()=>{clearTimeout(timer);signal.removeEventListener('abort',done);resolve()};const timer=setTimeout(done,a.delayMs);signal.addEventListener('abort',done,{once:true})});return finish({type:signal.aborted?'DROP':'CONTINUE'})}
    if(a.type==='ERROR'||a.type==='RESPONSE')return finish({type:'RESPONSE',status:a.status,headers:a.headers,body:a.body});
    if(a.type==='DROP')return finish(a);
    if(this.pending.size>=100)fail(507,'Interception capacity exceeded');
    const id=randomUUID();decision.interceptionId=id;return new Promise(resolve=>{
      const done=(x:Row)=>{if(!this.pending.delete(id))return;clearTimeout(timer);signal.removeEventListener('abort',abort);this.log('INTERCEPTION_RESOLVED',{...ctx.meta,interceptionId:id,result:x.type});resolve(finish(x))};
      const abort=()=>done({type:'DROP'});const timeout=a.timeoutMs??this.interceptionTimeoutMs;const timer=setTimeout(()=>done({type:'RESPONSE',status:504,reason:'INTERCEPTION_TIMEOUT',body:{error:'Interception timeout'}}),timeout);
      this.pending.set(id,{data:{...ctx.meta,id,operationId:ctx.operationId,phase,request:ctx.request,response,expiresAt:Date.now()+timeout},finish:done});
      signal.addEventListener('abort',abort,{once:true});this.log('REQUEST_INTERCEPTED',{...ctx.meta,interceptionId:id});
    })
  }
  resolve(id:string,action:Row){const p=this.pending.get(id);if(!p)fail(404,'Interception not found');if(!['CONTINUE','DROP','RESPONSE'].includes(action.type))fail(400,'Invalid resolution');if(action.type==='RESPONSE'&&(!Number.isInteger(action.status)||action.status<200||action.status>599))fail(400,'Invalid status');p.finish(action)}
}
export class Statistics {
  groups=new Map<string,Row>(); overflow=0;
  begin(meta:Row){const dims={virtualHost:meta.virtualHost,virtualClient:meta.virtualClient,testUuid:meta.testUuid,operationId:meta.operationId};const key=JSON.stringify(dims);let group=this.groups.get(key);if(!group){if(this.groups.size>=10000){this.overflow++;return ()=>{}}group={...dims,requests:0,pending:0,completed:0,totalMs:0,drops:0,statuses:{}};this.groups.set(key,group)}group.requests++;group.pending++;return (status:number|null,ms:number)=>{group.pending--;group.completed++;group.totalMs+=ms;if(status===null)group.drops++;else group.statuses[status]=(group.statuses[status]??0)+1}}
  snapshot(filter:Row={}){const groups=[...this.groups.values()].filter(g=>matches(g,filter));return {groups:clone(groups),overflow:this.overflow,requests:groups.reduce((n,g)=>n+g.requests,0),pending:groups.reduce((n,g)=>n+g.pending,0)}}
}
