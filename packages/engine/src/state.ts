import { randomUUID } from 'node:crypto';
export type Json = any;
export type Row = Record<string, Json>;
export const clone = <T>(x:T):T => structuredClone(x);
export class HttpError extends Error { status:number; constructor(status:number, message:string){super(message);this.status=status} }
export function fail(status:number,message:string):never { throw new HttpError(status,message) }
export function matches(row:any, query:Row={}):boolean {
  return Object.entries(query).every(([key,value])=>{
    const actual=key.split('.').reduce((o,k)=>o!=null&&Object.hasOwn(Object(o),k)?o[k]:undefined,row);
    return JSON.stringify(actual)===JSON.stringify(value);
  });
}
export class Journal {
  private rows:Row[]=[]; private bytes=0; private next=1;
  maxBytes:number;runId:string;private idKey:string;constructor(maxBytes=2_000_000,runId=randomUUID(),idKey='id'){this.maxBytes=maxBytes;this.runId=runId;this.idKey=idKey}
  add(row:Row){const entry={...clone(row),[this.idKey]:this.next++,runId:this.runId,timestamp:new Date().toISOString()}; const size=Buffer.byteLength(JSON.stringify(entry)); if(size>this.maxBytes){this.rows=[];this.bytes=0;return entry;}if(size<=this.maxBytes){this.rows.push(entry);this.bytes+=size;while(this.bytes>this.maxBytes){this.bytes-=Buffer.byteLength(JSON.stringify(this.rows.shift()));}}return entry;}
  read(after=0,filter:Row={},limit=100,previousRunId?:string){const reset=previousRunId!==undefined&&previousRunId!==this.runId||after>this.next-1;if(reset)after=0;const first=this.rows[0]?.[this.idKey]??this.next;const candidates=this.rows.filter(r=>r[this.idKey]>after);const selected=candidates.filter(r=>matches(r,filter)).slice(0,limit);const cursor=selected.length===limit?selected.at(-1)![this.idKey]:this.next-1;return {runId:this.runId,reset,first,last:this.next-1,cursor,gap:after<first-1,missing:after<first-1?{from:after+1,to:first-1}:null,bytes:this.bytes,maxBytes:this.maxBytes,entries:clone(selected)};}
}
export class Database {
  private data:Record<string,Row[]>;
  private maxBytes:number;constructor(seed:Record<string,Row[]>={},maxBytes=5_000_000){this.maxBytes=maxBytes;this.data=Object.assign(Object.create(null),clone(seed));this.check(this.data)}
  private check(data:any){if(Buffer.byteLength(JSON.stringify(data))>this.maxBytes)fail(507,'Database capacity exceeded')}
  names(){return Object.keys(this.data)}
  observed(log:(event:string,details:Row)=>void,guard:()=>void=()=>{}){const db=this;return {names(){guard();const result=db.names();log('DATABASE_LIST',{count:result.length});return result},collection(name:string){guard();const c=db.collection(name);const invoke=<T>(event:string,fn:()=>T,count:(result:T)=>number):T=>{try{guard();const result=fn();log(event,{collection:name,count:count(result)});return result}catch(e){log('DATABASE_ERROR',{collection:name,operation:event,level:'WARN',status:e instanceof HttpError?e.status:500});throw e}};return {find:(q:Row={})=>invoke('DATABASE_FIND',()=>c.find(q),r=>r.length),findOne:(q:Row={})=>invoke('DATABASE_FIND_ONE',()=>c.findOne(q),r=>r===null?0:1),count:(q:Row={})=>invoke('DATABASE_COUNT',()=>c.count(q),r=>r),insert:(row:Row)=>invoke('DATABASE_INSERT',()=>c.insert(row),()=>1),update:(q:Row,p:Row)=>invoke('DATABASE_UPDATE',()=>c.update(q,p),r=>r),delete:(q:Row)=>invoke('DATABASE_DELETE',()=>c.delete(q),r=>r)}}}}
  collection(name:string){
    if(!/^[\w-]{1,100}$/.test(name))fail(400,'Invalid collection');
    const rows=()=>this.data[name]??[];
    const write=(next:Row[])=>{const data=Object.assign(Object.create(null),this.data,{[name]:next});this.check(data);this.data=data;};
    return {find:(query:Row={})=>clone(rows().filter(r=>matches(r,query))),findOne:(q:Row={})=>clone(rows().find(r=>matches(r,q))??null),count:(q:Row={})=>rows().filter(r=>matches(r,q)).length,insert:(row:Row)=>{if(!row||typeof row!=='object'||Array.isArray(row))fail(400,'Expected object');const item=clone(row);write([...rows(),item]);return clone(item)},update:(q:Row,patch:Row)=>{if(!q||typeof q!=='object'||Array.isArray(q)||!patch||typeof patch!=='object'||Array.isArray(patch))fail(400,'Expected filter and patch objects');let count=0;write(rows().map(r=>matches(r,q)?(count++,{...r,...clone(patch)}):r));return count},delete:(q:Row)=>{const before=rows();const next=before.filter(r=>!matches(r,q));write(next);return before.length-next.length}};
  }
}
export type Host={id:string,name:string,expiresAt:number|null,db:Database,clients:Set<string>};
export class Hosts {
  readonly hosts=new Map<string,Host>();readonly clients=new Map<string,string>();readonly expired=new Map<string,number>();
  private tombstoneTTL:number;private tombstoneCapacity:number;private seed:Record<string,Row[]>;private log:(event:string,details?:Row)=>void;private defaultTTL:number;private onRemove:(id:string)=>void;constructor(seed:Record<string,Row[]>,log:(event:string,details?:Row)=>void,defaultTTL=3600,onRemove:(id:string)=>void=()=>{},tombstoneTTL=3600,tombstoneCapacity=10000){this.duration(defaultTTL);if(!Number.isSafeInteger(tombstoneTTL)||tombstoneTTL<1||!Number.isSafeInteger(tombstoneCapacity)||tombstoneCapacity<1)fail(400,'Invalid tombstone configuration');this.tombstoneTTL=tombstoneTTL;this.tombstoneCapacity=tombstoneCapacity;this.seed=clone(seed);this.log=log;this.defaultTTL=defaultTTL;this.onRemove=onRemove;this.hosts.set('default',{id:'default',name:'Default',expiresAt:null,db:new Database(this.seed),clients:new Set()})}
  private duration(n:any){if(!Number.isSafeInteger(n)||n<=0||n>86400*30)fail(400,'Invalid duration');return n*1000}
  create(name='Virtual host',ttl=this.defaultTTL,empty=false){if(typeof name!=='string'||name.length>256||typeof empty!=='boolean')fail(400,'Invalid host options');this.sweep();if(this.hosts.size>=100)fail(507,'Host capacity exceeded');const id=randomUUID();const h={id,name,expiresAt:Date.now()+this.duration(ttl),db:new Database(empty?{}:this.seed),clients:new Set<string>()};this.hosts.set(id,h);this.log('HOST_CREATED',{virtualHost:id});return h}
  private tombstone(client:string){this.expired.delete(client);this.expired.set(client,Date.now()+this.tombstoneTTL*1000);while(this.expired.size>this.tombstoneCapacity)this.expired.delete(this.expired.keys().next().value!)}
  get(id:string){this.sweep();const h=this.hosts.get(id);if(!h)fail(404,'Host not found');return h}
  describe(h:Host){return {id:h.id,name:h.name,expiresAt:h.expiresAt,clients:[...h.clients]}}
  list(){this.sweep();return [...this.hosts.values()].map(h=>this.describe(h))}
  extend(id:string,seconds:number){const h=this.get(id);if(h.expiresAt===null)fail(400,'Default host has no TTL');const expiry=h.expiresAt+this.duration(seconds);if(expiry>Date.now()+86400*30*1000)fail(400,'Maximum remaining TTL is 30 days');h.expiresAt=expiry;this.log('HOST_EXTENDED',{virtualHost:id,expiresAt:h.expiresAt});return this.describe(h)}
  associate(id:string,client:string){const h=this.get(id);if(typeof client!=='string'||!client.trim()||client.length>256)fail(400,'Invalid client');if(!this.clients.has(client)&&this.clients.size>=10000)fail(507,'Client capacity exceeded');const previous=this.clients.get(client);if(previous)this.hosts.get(previous)?.clients.delete(client);this.expired.delete(client);this.clients.set(client,id);h.clients.add(client);this.log('CLIENT_ASSOCIATED',{virtualHost:id,virtualClient:client})}
  detach(id:string,client:string){const h=this.get(id);if(this.clients.get(client)===id){this.clients.delete(client);h.clients.delete(client);this.tombstone(client);this.log('CLIENT_DETACHED',{virtualHost:id,virtualClient:client})}}
  resolve(client?:string){this.sweep();if(client===undefined)return this.hosts.get('default')!;if(typeof client!=='string'||!client.trim()||client.length>256)fail(400,'Invalid virtual client');if(this.expired.has(client))fail(410,'Virtual client association expired or removed');const id=this.clients.get(client);if(!id)fail(409,'Virtual client not associated');const host=this.hosts.get(id);if(!host)fail(410,'Virtual client host gone');return host}
  assertCurrent(host:Host,db:Database){this.sweep();if(this.hosts.get(host.id)!==host||host.db!==db)fail(410,'Virtual host expired, removed or reset')}
  reset(id:string){const h=this.get(id);h.db=new Database(this.seed);this.onRemove(id);this.log('HOST_RESET',{virtualHost:id})}
  remove(id:string,expired=false){if(id==='default')fail(400,'Cannot remove default host');const h=this.hosts.get(id);if(!h)return;for(const client of h.clients){this.clients.delete(client);this.tombstone(client)}this.hosts.delete(id);this.onRemove(id);this.log(expired?'HOST_EXPIRED':'HOST_REMOVED',{virtualHost:id})}
  sweep(){const now=Date.now();for(const [id,h] of this.hosts)if(h.expiresAt!==null&&h.expiresAt<=now)this.remove(id,true);for(const [c,t] of this.expired)if(t<=now)this.expired.delete(c)}
}
