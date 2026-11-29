export type Json= null|boolean|number|string|Json[]|{[key:string]:Json};
export type Filter=Record<string,Json>;
export interface Host {id:string;name:string;expiresAt:number|null;clients:string[]}
export interface Rule {phase:'BEFORE'|'AFTER';virtualHost?:string;operationId?:string;selectors?:Record<string,Filter>;priority?:number;remainingMatches?:number;action:{type:'ERROR'|'DELAY'|'DROP'|'INTERCEPT'|'RESPONSE';status?:number;body?:Json;headers?:Record<string,string>;delayMs?:number;timeoutMs?:number}}
export type RegisteredRule=Rule&{id:string;virtualHost:string;matchedCount:number;priority:number};
export type Resolution={type:'CONTINUE'|'DROP'}|{type:'RESPONSE';status:number;body?:Json;headers?:Record<string,string>};
export interface Page<T=Record<string,Json>> {runId:string;first:number;last:number;cursor:number;gap:boolean;reset:boolean;missing:{from:number;to:number}|null;bytes:number;maxBytes:number;entries:T[]}
export interface Endpoint {id:string;method:string;path:string;definition:Filter;hasHandler:boolean}
export interface Project {manifest:Filter;runId:string;timeouts:{handlerTimeoutMs:number;interceptionTimeoutMs:number;consoleTimeoutMs:number}}
export interface Correlation {transactionId:string;virtualHost:string|null;virtualClient:string|null;testUuid:string|null;operationId:string|null}
export interface RequestData {method?:string;path?:string;rawPath?:string;params?:Filter;query?:Filter;headers?:Filter;body?:Json}
export interface ResponseData {status:number;headers?:Filter;body?:Json}
export type Outcome='HTTP'|'REJECTED'|'HANDLER_ERROR'|'HANDLER_TIMEOUT'|'HOOK_DROP'|'CLIENT_DISCONNECTED'|'HOST_CANCELLED'|'INTERCEPTION_TIMEOUT'|'ENGINE_CANCELLED'|'ENGINE_ERROR';
export interface Transaction extends Partial<Correlation> {id:number;runId:string;timestamp:string;transactionId:string;status:number|null;outcome:Outcome;durationMs:number;request?:RequestData;response?:ResponseData|null;hooks?:string[]|null;hookDecisions?:Filter[]|null;truncation?:{omitted:string[];originalBytes:number}}
export interface LogEntry extends Partial<Correlation> {logId:number;runId:string;timestamp:string;level:string;component:string;event:string;[key:string]:Json|undefined}
export interface Interception extends Correlation {id:string;phase:'BEFORE'|'AFTER';request:RequestData;response?:ResponseData;expiresAt:number}
export interface Counters {requests:number;pending:number;completed:number;totalMs:number;minMs:number|null;maxMs:number|null;averageMs:number|null;drops:number;statuses:Record<string,number>;outcomes:Record<string,number>}
export type StatisticsFilter=Partial<Pick<Correlation,'virtualHost'|'virtualClient'|'testUuid'|'operationId'>>;
export interface Statistics extends Counters {runId:string;exact:boolean;overflow:number;overflowTotals:Counters;maxGroups:number;retainedGroups:number;groups:(Counters&StatisticsFilter)[];endpoints:(Counters&{operationId:string|null})[]}
export interface ExplorerRequest {clientId:string;operationId:string;params?:Record<string,string|number|boolean>;query?:Record<string,string|number|boolean>;headers?:Record<string,string>;body?:Json}
export type ExplorerResult={status:number;headers:Filter;bodyText:string;bodyBase64?:string;truncated:boolean}|{status:null;transportError:string};
export interface EventResources {logs:Page<LogEntry>;transactions:Page<Transaction>;statistics:Statistics;interceptions:Interception[]}
export interface StreamOptions {after?:number;runId?:string;limit?:number;signal?:AbortSignal;reconnect?:boolean;retryMs?:number}
export class ManagementError extends Error {
 readonly status:number;readonly responseText:string;
 constructor(status:number,responseText:string){super('HTTP '+status+': '+responseText);this.name='ManagementError';this.status=status;this.responseText=responseText}
}
const enc=encodeURIComponent;
export class VirtualApiClient {
 readonly base:string;
 constructor(base:string){this.base=base.replace(/\/$/,'')}
 async request<T=Json>(path:string,method='GET',data?:unknown,signal?:AbortSignal):Promise<T>{const r=await fetch(this.base+path,{method,signal,headers:data===undefined?{}:{'content-type':'application/json'},body:data===undefined?undefined:JSON.stringify(data)});if(!r.ok)throw new ManagementError(r.status,await r.text());return (r.status===204?undefined:await r.json()) as T}
 private host(id:string){return '/virtual-hosts/'+enc(id)}
 private q(filter:Filter={},after?:number){return '?filter='+enc(JSON.stringify(filter))+(after===undefined?'':'&after='+after)}
 health(){return this.request<{runId:string;status:'ok'}>('/health')}
 project(){return this.request<Project>('/project')}
 clients(id:string){return this.request<string[]>(this.host(id)+'/clients')}
 explore(id:string,input:ExplorerRequest,signal?:AbortSignal){return this.request<ExplorerResult>(this.host(id)+'/explore','POST',input,signal)}
 hosts(){return this.request<Host[]>('/virtual-hosts')}
 createHost(options:{name?:string;ttlSeconds?:number;empty?:boolean}={}){return this.request<Host>('/virtual-hosts','POST',options)}
 getHost(id:string){return this.request<Host>(this.host(id))}
 removeHost(id:string){return this.request<void>(this.host(id),'DELETE')}
 resetHost(id:string){return this.request<void>(this.host(id)+'/reset','POST')}
 extendTTL(id:string,durationSeconds:number){return this.request<Host>(this.host(id)+'/extend-ttl','POST',{durationSeconds})}
 associate(id:string,clientId:string){return this.request<void>(this.host(id)+'/clients','POST',{clientId})}
 detach(id:string,clientId:string){return this.request<void>(this.host(id)+'/clients/'+enc(clientId),'DELETE')}
 endpoints(){return this.request<Endpoint[]>('/endpoints')}
 functions(){return this.request<Endpoint[]>('/functions')}
 databaseInfo(id:string){return this.request<{bytes:number;maxBytes:number;collections:{name:string;count:number}[]}>(this.host(id)+'/database/@info')}
 resetDatabase(id:string){return this.request<void>(this.host(id)+'/database','POST')}
 findOne(id:string,collection:string,filter:Filter={}){return this.request<Json>(this.host(id)+'/database/'+enc(collection)+'/one'+this.q(filter))}
 count(id:string,collection:string,filter:Filter={}){return this.request<{count:number}>(this.host(id)+'/database/'+enc(collection)+'/count'+this.q(filter))}
 collections(id:string){return this.request<string[]>(this.host(id)+'/database')}
 find(id:string,collection:string,filter:Filter={}){return this.request<Json[]>(this.host(id)+'/database/'+enc(collection)+this.q(filter))}
 insert(id:string,collection:string,data:Filter){return this.request<Filter>(this.host(id)+'/database/'+enc(collection),'POST',data)}
 update(id:string,collection:string,filter:Filter,patch:Filter){return this.request<{count:number}>(this.host(id)+'/database/'+enc(collection),'PATCH',{filter,patch})}
 delete(id:string,collection:string,filter:Filter){return this.request<{count:number}>(this.host(id)+'/database/'+enc(collection)+this.q(filter),'DELETE')}
 addHook(rule:Rule){return this.request<RegisteredRule>('/hooks','POST',rule)}
 hooks(filter:Filter={}){return this.request<RegisteredRule[]>('/hooks'+this.q(filter))}
 removeHook(id:string){return this.request<void>('/hooks/'+enc(id),'DELETE')}
 interceptions(filter:Filter={}){return this.request<Interception[]>('/interceptions'+this.q(filter))}
 resolve(id:string,resolution:Resolution){return this.request<void>('/interceptions/'+enc(id),'POST',resolution)}
 logs(filter:Filter={},after=0,runId?:string,limit=100){return this.request<Page<LogEntry>>('/logs'+this.q(filter,after)+'&limit='+limit+(runId?'&runId='+enc(runId):''))}
 transactions(filter:Filter={},after=0,runId?:string,limit=100){return this.request<Page<Transaction>>('/transactions'+this.q(filter,after)+'&limit='+limit+(runId?'&runId='+enc(runId):''))}
 transaction(transactionId:string){return this.request<Transaction>('/transactions/'+enc(transactionId))}
 statistics(filter:Filter={}){return this.request<Statistics>('/statistics'+this.q(filter))}
 /** Backwards-compatible positional arguments; options support resumable streams. */
 async *events<K extends keyof EventResources>(resource:K,filter:Filter={},afterOrOptions:number|StreamOptions=0,signal?:AbortSignal):AsyncGenerator<EventResources[K]>{
  const options=typeof afterOrOptions==='number'?{after:afterOrOptions,signal}:afterOrOptions;
  let after=options.after??0,runId=options.runId;const stop=options.signal;const journal=resource==='logs'||resource==='transactions';
  while(!stop?.aborted){
   let reader:ReadableStreamDefaultReader<Uint8Array>|undefined;
   try{
    const url=this.base+'/'+resource+'/stream'+this.q(filter,after)+(runId?'&runId='+enc(runId):'')+(options.limit===undefined?'':'&limit='+options.limit);
    const r=await fetch(url,{signal:stop});if(!r.ok)throw new ManagementError(r.status,await r.text());if(!r.body)throw Error('SSE body missing');
    reader=r.body.getReader();const decoder=new TextDecoder();let buffer='';
    while(!stop?.aborted){const part=await reader.read();if(part.done)break;buffer+=decoder.decode(part.value,{stream:true});let i;
     while((i=buffer.indexOf('\n\n'))>=0){const frame=buffer.slice(0,i);buffer=buffer.slice(i+2);const data=frame.split('\n').filter(line=>line.startsWith('data: ')).map(line=>line.slice(6)).join('\n');if(!data)continue;
      const value=JSON.parse(data) as EventResources[K];if(journal){const page=value as Page;after=page.cursor;runId=page.runId}yield value;
     }
    }
   }catch(e){if(stop?.aborted)return;if(!options.reconnect||e instanceof ManagementError&&e.status<500)throw e}
   finally{if(reader){await reader.cancel().catch(()=>{});reader.releaseLock()}}
   if(!options.reconnect||stop?.aborted)return;
   await new Promise<void>(resolve=>{const done=()=>{clearTimeout(timer);stop?.removeEventListener('abort',done);resolve()};const timer=setTimeout(done,Math.max(100,options.retryMs??500));stop?.addEventListener('abort',done,{once:true});if(stop?.aborted)done()});
  }
 }
}
