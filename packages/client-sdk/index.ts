export type Json= null|boolean|number|string|Json[]|{[key:string]:Json};
export type Filter=Record<string,Json>;
export interface Host {id:string;name:string;expiresAt:number|null;clients:string[]}
export interface Rule {phase:'BEFORE'|'AFTER';virtualHost?:string;operationId?:string;selectors?:Record<string,Filter>;priority?:number;remainingMatches?:number;action:{type:'ERROR'|'DELAY'|'DROP'|'INTERCEPT'|'RESPONSE';status?:number;body?:Json;headers?:Record<string,string>;delayMs?:number;timeoutMs?:number}}
export type RegisteredRule=Rule&{id:string;virtualHost:string;matchedCount:number;priority:number};
export type Resolution={type:'CONTINUE'|'DROP'}|{type:'RESPONSE';status:number;body?:Json;headers?:Record<string,string>};
export interface Page {runId:string;first:number;last:number;cursor:number;gap:boolean;reset:boolean;missing:{from:number;to:number}|null;bytes:number;maxBytes:number;entries:Record<string,Json>[]}
const enc=encodeURIComponent;
export class VirtualApiClient {
 readonly base:string;
 constructor(base:string){this.base=base.replace(/\/$/,'')}
 async request<T=Json>(path:string,method='GET',data?:unknown):Promise<T>{const r=await fetch(this.base+path,{method,headers:data===undefined?{}:{'content-type':'application/json'},body:data===undefined?undefined:JSON.stringify(data)});if(!r.ok)throw Error('HTTP '+r.status+': '+await r.text());return (r.status===204?undefined:await r.json()) as T}
 private host(id:string){return '/virtual-hosts/'+enc(id)}
 private q(filter:Filter={},after?:number){return '?filter='+enc(JSON.stringify(filter))+(after===undefined?'':'&after='+after)}
 hosts(){return this.request<Host[]>('/virtual-hosts')}
 createHost(options:{name?:string;ttlSeconds?:number;empty?:boolean}={}){return this.request<Host>('/virtual-hosts','POST',options)}
 getHost(id:string){return this.request<Host>(this.host(id))}
 removeHost(id:string){return this.request(this.host(id),'DELETE')}
 resetHost(id:string){return this.request(this.host(id)+'/reset','POST')}
 extendTTL(id:string,durationSeconds:number){return this.request<Host>(this.host(id)+'/extend-ttl','POST',{durationSeconds})}
 associate(id:string,clientId:string){return this.request(this.host(id)+'/clients','POST',{clientId})}
 detach(id:string,clientId:string){return this.request(this.host(id)+'/clients/'+enc(clientId),'DELETE')}
 endpoints(){return this.request('/endpoints')}
 functions(){return this.request('/functions')}
 databaseInfo(id:string){return this.request<{bytes:number;maxBytes:number;collections:{name:string;count:number}[]}>(this.host(id)+'/database/@info')}
 resetDatabase(id:string){return this.request(this.host(id)+'/database','POST')}
 findOne(id:string,collection:string,filter:Filter={}){return this.request<Json>(this.host(id)+'/database/'+enc(collection)+'/one'+this.q(filter))}
 count(id:string,collection:string,filter:Filter={}){return this.request<{count:number}>(this.host(id)+'/database/'+enc(collection)+'/count'+this.q(filter))}
 collections(id:string){return this.request<string[]>(this.host(id)+'/database')}
 find(id:string,collection:string,filter:Filter={}){return this.request<Json[]>(this.host(id)+'/database/'+enc(collection)+this.q(filter))}
 insert(id:string,collection:string,data:Filter){return this.request(this.host(id)+'/database/'+enc(collection),'POST',data)}
 update(id:string,collection:string,filter:Filter,patch:Filter){return this.request(this.host(id)+'/database/'+enc(collection),'PATCH',{filter,patch})}
 delete(id:string,collection:string,filter:Filter){return this.request(this.host(id)+'/database/'+enc(collection)+this.q(filter),'DELETE')}
 addHook(rule:Rule){return this.request<RegisteredRule>('/hooks','POST',rule)}
 hooks(filter:Filter={}){return this.request<RegisteredRule[]>('/hooks'+this.q(filter))}
 removeHook(id:string){return this.request('/hooks/'+enc(id),'DELETE')}
 interceptions(filter:Filter={}){return this.request('/interceptions'+this.q(filter))}
 resolve(id:string,resolution:Resolution){return this.request('/interceptions/'+enc(id),'POST',resolution)}
 logs(filter:Filter={},after=0,runId?:string){return this.request<Page>('/logs'+this.q(filter,after)+(runId?'&runId='+enc(runId):''))}
 transactions(filter:Filter={},after=0,runId?:string){return this.request<Page>('/transactions'+this.q(filter,after)+(runId?'&runId='+enc(runId):''))}
 transaction(transactionId:string){return this.request<Record<string,Json>>('/transactions/'+enc(transactionId))}
 statistics(filter:Filter={}){return this.request('/statistics'+this.q(filter))}
 async *events(resource:'logs'|'transactions'|'statistics'|'interceptions',filter:Filter={},after=0,signal?:AbortSignal):AsyncGenerator<Json>{const r=await fetch(this.base+'/'+resource+'/stream'+this.q(filter,after),{signal});if(!r.ok||!r.body)throw Error('SSE connection failed');const reader=r.body.getReader(),decoder=new TextDecoder();let buffer='';try{while(true){const x=await reader.read();if(x.done)break;buffer+=decoder.decode(x.value,{stream:true});let i;while((i=buffer.indexOf('\n\n'))>=0){const frame=buffer.slice(0,i);buffer=buffer.slice(i+2);for(const line of frame.split('\n'))if(line.startsWith('data: '))yield JSON.parse(line.slice(6))}}}finally{await reader.cancel().catch(()=>{});reader.releaseLock()}}
}
