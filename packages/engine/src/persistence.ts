import {randomUUID} from 'node:crypto';
import {mkdir,readdir,readFile,open,rename,unlink,stat} from 'node:fs/promises';
import {join,resolve} from 'node:path';

export type Collections=Record<string,Record<string,any>[]>;
export type PersistenceDeclaration={schemaVersion:number;collections:string[];validator?:string};
export type PersistenceConfig={mode:'ephemeral'|'manual'|'auto';directory:string;intervalSeconds:number;retention:number;allowInit:boolean;restoreId?:string};
export type Dump={formatVersion:1;arena:string;schemaVersion:number;hostId:'default';stateId:string;revision:number;savedAt:string;collections:Collections};
export type StateValidator=(collections:Collections)=>void;
const idPattern=/^dump-(\d{16})\.json$/;
const filename=(revision:number)=>'dump-'+String(revision).padStart(16,'0')+'.json';
const object=(value:any):value is Record<string,any>=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const msg=(e:unknown)=>e instanceof Error?e.message:String(e);
export function persistenceConfig(env:NodeJS.ProcessEnv=process.env):PersistenceConfig{
 const mode=env.PERSISTENCE_MODE??'ephemeral';
 if(mode!=='ephemeral'&&mode!=='manual'&&mode!=='auto')throw Error('Invalid PERSISTENCE_MODE');
 const positive=(key:string,fallback:number)=>{const n=Number(env[key]??fallback);if(!Number.isSafeInteger(n)||n<1)throw Error('Invalid '+key);return n};
 const allow=env.PERSISTENCE_ALLOW_INIT??'false';if(allow!=='true'&&allow!=='false')throw Error('Invalid PERSISTENCE_ALLOW_INIT');
 const directory=env.PERSISTENCE_DIRECTORY??'';if(mode!=='ephemeral'&&!directory)throw Error('PERSISTENCE_DIRECTORY is required');
 const intervalSeconds=positive('PERSISTENCE_INTERVAL_SECONDS',60);if(intervalSeconds>2147483)throw Error('Persistence interval exceeds timer limit');
 const restoreId=env.PERSISTENCE_RESTORE_ID;if(restoreId&&!idPattern.test(restoreId))throw Error('Invalid PERSISTENCE_RESTORE_ID');
 return {mode,directory:resolve(directory||'.'),intervalSeconds,retention:positive('PERSISTENCE_RETENTION',5),allowInit:allow==='true',restoreId};
}
// A capture waits for admitted logical operations; only the copy holds the barrier.
export class OperationGate{
 private barrier:Promise<void>=Promise.resolve();private active=new Set<Promise<unknown>>();
 run<T>(fn:()=>T|Promise<T>):Promise<T>{
  const work=this.barrier.then(fn);this.active.add(work);
  const done=()=>{this.active.delete(work)};void work.then(done,done);return work;
 }
 snapshot<T>(fn:()=>T):Promise<T>{
  const before=[this.barrier,...this.active];const work=Promise.allSettled(before).then(fn);
  this.barrier=work.then(()=>{},()=>{});return work;
 }
}
export class SnapshotStore{
 readonly config:PersistenceConfig;readonly declaration:PersistenceDeclaration;readonly arena:string;
 private stateId:string=randomUUID();private revision=0;private lastSavedAt:string|null=null;private lastPayload:string|null=null;
 private pending:Promise<Dump|null>|null=null;private lastError:string|null=null;private cleanupError:string|null=null;
 private timer:ReturnType<typeof setInterval>|undefined;private validator:StateValidator;private maxBytes:number;
 constructor(config:PersistenceConfig,declaration:PersistenceDeclaration,arena:string,validator:StateValidator=()=>{},maxBytes=5_000_000){
  this.config=config;this.declaration=declaration;this.arena=arena;this.validator=validator;this.maxBytes=maxBytes;
  if(!Number.isSafeInteger(declaration.schemaVersion)||declaration.schemaVersion<1||!declaration.collections.length||new Set(declaration.collections).size!==declaration.collections.length||declaration.collections.some(x=>!/^[-\w]{1,100}$/.test(x)))throw Error('Invalid persistence declaration');
 }
 status(){return {mode:this.config.mode,hostId:'default',stateId:this.stateId,revision:this.revision,lastSavedAt:this.lastSavedAt,saving:this.pending!==null,lastError:this.lastError,cleanupError:this.cleanupError,intervalSeconds:this.config.intervalSeconds,retention:this.config.retention}}
 private selected(all:Collections):Collections{return Object.fromEntries(this.declaration.collections.map(name=>[name,all[name]??[]]))}
 async dirty(capture:()=>Collections|Promise<Collections>):Promise<boolean>{return JSON.stringify(this.selected(await capture()))!==this.lastPayload}
 async list():Promise<string[]>{
  try{return (await readdir(this.config.directory,{withFileTypes:true})).filter(x=>x.isFile()&&idPattern.test(x.name)).map(x=>x.name).sort().reverse()}catch(e:any){if(e.code==='ENOENT')return [];throw e}
 }
 async read(id:string):Promise<Dump>{
  const match=idPattern.exec(id);if(!match)throw Error('Invalid dump identifier');const path=join(this.config.directory,id);
  if((await stat(path)).size>this.maxBytes+65536)throw Error('Dump exceeds configured capacity');
  const d=JSON.parse(await readFile(path,'utf8'));
  if(!object(d)||d.formatVersion!==1||d.arena!==this.arena||d.schemaVersion!==this.declaration.schemaVersion||d.hostId!=='default'||typeof d.stateId!=='string'||!d.stateId||!Number.isSafeInteger(d.revision)||d.revision<1||filename(d.revision)!==id||typeof d.savedAt!=='string'||!Number.isFinite(Date.parse(d.savedAt))||!object(d.collections))throw Error('Invalid or incompatible dump');
  const names=Object.keys(d.collections);if(names.length!==this.declaration.collections.length||this.declaration.collections.some(n=>!Object.hasOwn(d.collections,n))||names.some(n=>!Array.isArray(d.collections[n])||d.collections[n].some((row:any)=>!object(row))))throw Error('Invalid dump collections');
  return d as Dump;
 }
 async restore(seed:Collections):Promise<Collections>{
  const ids=await this.list();const id=this.config.restoreId??ids[0];
  if(!id){if(!this.config.allowInit)throw Error('No dump; explicit initialization required');this.validator(seed);await this.save(()=>structuredClone(seed),true);return structuredClone(seed)}
  const dump=await this.read(id);const merged={...structuredClone(seed),...structuredClone(dump.collections)};
  this.validator(merged);this.stateId=dump.stateId;this.revision=dump.revision;this.lastSavedAt=dump.savedAt;this.lastPayload=JSON.stringify(this.selected(merged));return merged;
 }
 save(capture:()=>Collections|Promise<Collections>,force=false):Promise<Dump|null>{
  if(this.pending!==null)return Promise.reject(Error('Save already in progress'));
  const work=this.write(capture,force);this.pending=work;
  void work.then(()=>{this.pending=null},()=>{this.pending=null});return work;
 }
 private async write(capture:()=>Collections|Promise<Collections>,force:boolean):Promise<Dump|null>{
  let temp:string|undefined;
  try{
   const all=await capture();const collections=this.selected(all),payload=JSON.stringify(collections);
   if(!force&&payload===this.lastPayload)return null;
   this.validator(all);
   if(Buffer.byteLength(payload)>this.maxBytes)throw Error('Dump exceeds configured capacity');
   await mkdir(this.config.directory,{recursive:true});
   const ids=await this.list();const latest=ids.length?Number(idPattern.exec(ids[0])![1]):0;
   const revision=Math.max(this.revision,latest)+1;if(!Number.isSafeInteger(revision))throw Error('Dump revision exhausted');
   const dump:Dump={formatVersion:1,arena:this.arena,schemaVersion:this.declaration.schemaVersion,hostId:'default',stateId:this.stateId,revision,savedAt:new Date().toISOString(),collections};
   temp=join(this.config.directory,'.tmp-'+randomUUID());const file=await open(temp,'wx',0o600);
   try{await file.writeFile(JSON.stringify(dump));await file.sync()}finally{await file.close()}
   await rename(temp,join(this.config.directory,filename(revision)));temp=undefined;
   const dir=await open(this.config.directory,'r');try{await dir.sync()}finally{await dir.close()}
   this.revision=revision;this.lastSavedAt=dump.savedAt;this.lastPayload=payload;this.lastError=null;
   try{for(const old of (await this.list()).slice(this.config.retention))await unlink(join(this.config.directory,old));this.cleanupError=null}catch(e){this.cleanupError=msg(e)}
   return dump;
  }catch(e){this.lastError=msg(e);throw e}finally{if(temp)await unlink(temp).catch(()=>{})}
 }
 start(capture:()=>Collections|Promise<Collections>,onError:(e:unknown)=>void){
  if(this.config.mode!=='auto'||this.timer)return;
  this.timer=setInterval(()=>{if(this.pending===null)void this.save(capture).catch(onError)},this.config.intervalSeconds*1000);this.timer.unref();
 }
 async stop(){if(this.timer)clearInterval(this.timer);this.timer=undefined;await this.pending?.catch(()=>{})}
}
