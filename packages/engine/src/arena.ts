import {readFile,readdir,realpath} from 'node:fs/promises';
import {resolve,relative,isAbsolute} from 'node:path';
import {pathToFileURL} from 'node:url';
import SwaggerParser from '@apidevtools/swagger-parser';
import {Ajv} from 'ajv';
import formatsModule from 'ajv-formats';
import type {FormatsPlugin} from 'ajv-formats';
import {parse} from 'yaml';
import {isTextMedia,isBinaryMedia,decodeBinary} from './representation.ts';
import {fail,clone} from './state.ts';
import type {ArenaManifest,Handler,HandlerResponse} from '../../arena-sdk/index.ts';
const addFormats=formatsModule as unknown as FormatsPlugin;
const methods=['get','post','put','patch','delete','head','options','trace'];
const object=(x:any)=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const own=(x:any,k:string)=>Object.hasOwn(x??{},k);
const makeAjv=(coerceTypes:boolean)=>{const a=new Ajv({strict:false,coerceTypes,allErrors:true});addFormats(a);return a};
export const manifestSchema={
 type:'object',additionalProperties:false,required:['name','version','openapi'],
 properties:{name:{type:'string',minLength:1,maxLength:256},version:{type:'string',minLength:1,maxLength:128},openapi:{type:'string',minLength:1},database:{type:'string',minLength:1},persistence:{type:'object',additionalProperties:false,required:['schemaVersion','collections'],properties:{schemaVersion:{type:'integer',minimum:1},collections:{type:'array',minItems:1,uniqueItems:true,items:{type:'string',pattern:'^[-\\w]{1,100}$'}},validator:{type:'string',minLength:1}}},bindings:{type:'object',additionalProperties:{type:'string',minLength:1}},hooks:{type:'array',maxItems:1000,items:{type:'object',required:['phase','action'],properties:{phase:{enum:['BEFORE','AFTER']},action:{type:'object',required:['type'],properties:{type:{enum:['ERROR','DELAY','DROP','INTERCEPT','RESPONSE']}}}}}}}
};
function schema(s:any):any{
 if(!object(s))return s;
 const copy:any={...s};
 if(s.nullable&&typeof s.type==='string'){copy.type=[s.type,'null'];delete copy.nullable}
 if(s.properties)copy.properties=Object.fromEntries(Object.entries(s.properties).map(([k,v])=>[k,schema(v)]));
 if(s.items)copy.items=schema(s.items);
 if(object(s.additionalProperties))copy.additionalProperties=schema(s.additionalProperties);
 for(const k of ['allOf','oneOf','anyOf'])if(Array.isArray(s[k]))copy[k]=s[k].map(schema);
 if(s.not)copy.not=schema(s.not);
 // OpenAPI 3.0 uses boolean exclusive bounds, unlike JSON Schema draft 7.
 for(const k of ['Minimum','Maximum']){const exclusive='exclusive'+k,bound=k.toLowerCase();if(typeof s[exclusive]==='boolean'){delete copy[exclusive];if(s[exclusive]&&typeof s[bound]==='number'){copy[exclusive]=s[bound];delete copy[bound]}}}
 return copy;
}
function rejectExternalRefs(value:any){if(!value||typeof value!=='object')return;if(typeof value.$ref==='string'&&!value.$ref.startsWith('#/'))throw Error('External references are unsupported');for(const v of Object.values(value))rejectExternalRefs(v)}
function pathParts(path:string){if(!path.startsWith('/')||path.includes('?')||path.includes('#')||path!=='/'&&path.endsWith('/'))throw Error('Unsupported path '+path);return path==='/'?[]:path.slice(1).split('/')}
const variable=(segment:string)=>/^\{[^{}\/]+\}$/.test(segment);
function overlap(a:string[],b:string[]){return a.length===b.length&&a.every((x,i)=>variable(x)||variable(b[i])||x===b[i])}
export const mediaType=(value:unknown)=>String(value??'').split(';')[0].trim().toLowerCase();
export const isJsonMedia=(value:string)=>value==='application/json'||/^application\/[a-z0-9!#$%&'^_`|~.+-]+\+json$/.test(value);
export function preferredJsonMedia(content:any):string|undefined{const keys=Object.keys(content??{});return keys.includes('application/json')?'application/json':keys[0]}
export const FORM_MEDIA='application/x-www-form-urlencoded';
function inspectMedia(content:any,label:string,request=false){if(!content)return;if(!object(content)||Object.keys(content).some(k=>(!isJsonMedia(k)&&!(request&&k===FORM_MEDIA)&&!(!request&&(isTextMedia(k)||isBinaryMedia(k))))||k.includes('*')))throw Error('Unsupported media type in '+label);if(!Object.keys(content).length)throw Error('Empty content in '+label)}
export async function loadArena(directory:string){
 const root=await realpath(resolve(directory));
 const safe=async(p:string)=>{if(typeof p!=='string'||isAbsolute(p))throw Error('Path outside arena');const x=resolve(root,p);const inside=(v:string)=>{const r=relative(root,v);return r!=='..'&&!r.startsWith('../')&&!r.startsWith('..\\')&&!isAbsolute(r)};if(!inside(x))throw Error('Path outside arena');const actual=await realpath(x);if(!inside(actual))throw Error('Path outside arena');return actual};
 const read=async(p:string)=>JSON.parse(await readFile(await safe(p),'utf8'));
 let manifest:any;try{manifest=await read('manifest.json')}catch(e:any){if(e.code!=='ENOENT')throw e;manifest={openapi:'openapi.yaml'}}
 const contractOnly=!own(manifest,'name')&&!own(manifest,'version')&&Object.keys(manifest).length===1;
 // A missing manifest is permitted for a contract-only directory; an existing manifest must be complete.
 let hasManifest=true;try{await safe('manifest.json')}catch(e:any){if(e.code!=='ENOENT')throw e;hasManifest=false}
 const strict=makeAjv(false),paramsAjv=makeAjv(true);
 if(hasManifest&&!strict.validate(manifestSchema,manifest))throw Error('Invalid Arena manifest: '+strict.errorsText());
 const raw=parse(await readFile(await safe(manifest.openapi),'utf8'));
 if(!object(raw)||!/^3\.0\.\d+$/.test(String(raw.openapi)))throw Error('Only OpenAPI 3.0 supported');
 rejectExternalRefs(raw);
 const doc:any=await SwaggerParser.validate(raw,{resolve:{external:false},dereference:{circular:false}});
 if(!hasManifest)manifest={name:doc.info.title,version:doc.info.version,openapi:'openapi.yaml'};
 const operations:any[]=[];
 for(const [path,item] of Object.entries<any>(doc.paths??{})){
  if(path.startsWith('x-'))continue;
  const segments=pathParts(path);if(segments.some(x=>!x||(/[{}]/.test(x)&&!variable(x))))throw Error('Unsupported path template '+path);
  if(item.servers?.length)throw Error('Path-level servers unsupported');
  for(const method of methods){
   const op=item[method];if(!op)continue;if(method==='trace')throw Error('TRACE unsupported');
   if(op.callbacks&&Object.keys(op.callbacks).length||op.servers?.length)throw Error('Callbacks and operation servers unsupported');
   const id=op.operationId??method.toUpperCase()+' '+path;
   if(operations.some(x=>x.id===id))throw Error('Duplicate operation '+id);
   const names=segments.filter(variable).map(x=>x.slice(1,-1));if(new Set(names).size!==names.length)throw Error('Repeated path parameter '+path);
   const pattern=segments.map(segment=>variable(segment)?'([^/]+)':segment.replace(/[.*+?^$()|[\]\\]/g,'\\$&')).join('/');
   const parameters=[...new Map([...item.parameters??[],...op.parameters??[]].map((p:any)=>[p.in+':'+(p.in==='header'?p.name.toLowerCase():p.name),p])).values()] as any[];
   for(const p of parameters){
    const style=p.in==='query'?'form':'simple';
    if(!['query','path','header'].includes(p.in)||!p.schema||!['string','integer','number','boolean'].includes(p.schema.type)||p.schema.nullable||p.schema.oneOf||p.schema.anyOf||p.schema.allOf||p.style&&p.style!==style||p.allowReserved===true)throw Error('Unsupported parameter '+p.name);
    if(p.in==='path'&&(!names.includes(p.name)||!p.required))throw Error('Invalid path parameter '+p.name);
   }
   if(names.some(n=>!parameters.some(p=>p.in==='path'&&p.name===n)))throw Error('Missing path parameter definition '+path);
   if(op.requestBody)inspectMedia(op.requestBody.content,'request '+id,true);
   for(const [key,r] of Object.entries<any>(op.responses??{})){if(key==='default'||/^[1-5](\d\d|XX)$/.test(key))inspectMedia(r.content,'response '+id+' '+key)}
   const validators=parameters.map(p=>({p,check:paramsAjv.compile(schema(p.schema))}));
   const compileMedia=(content:any)=>Object.fromEntries(Object.entries<any>(content??{}).map(([media,entry])=>[media,entry.schema?(media===FORM_MEDIA?paramsAjv:strict).compile(schema(entry.schema)):null]));
   const bodyChecks=compileMedia(op.requestBody?.content);
   const responseChecks=Object.fromEntries(Object.entries<any>(op.responses??{}).filter(([k])=>!k.startsWith('x-')).map(([k,r])=>[k,compileMedia(r.content)]));
   let handler:Handler|undefined;const routeKey=method.toUpperCase()+' '+path;const direct=manifest.bindings?.[id],route=manifest.bindings?.[routeKey];if(id!==routeKey&&direct&&route)throw Error('Duplicate handler binding '+id);const file=direct??route;
   if(file){if(!/\.(mjs|js)$/.test(file))throw Error('Unsupported handler file '+file);handler=(await import(pathToFileURL(await safe(file)).href)).default;if(typeof handler!=='function')throw Error('Invalid handler '+id)}
   const regex=new RegExp('^/'+pattern+(segments.length?'/?':'')+'$');
   for(const other of operations)if(other.method===method.toUpperCase()&&overlap(other.segments,segments)&&other.names.length===names.length)throw Error('Ambiguous routes '+other.path+' and '+path);
   operations.push({id,method:method.toUpperCase(),path,segments,op,names,regex,validators,bodyChecks,responseChecks,handler});
  }
 }
 for(const id of Object.keys(manifest.bindings??{}))if(!operations.some(x=>x.id===id||x.method+' '+x.path===id))throw Error('Unknown handler binding '+id);
 for(const rule of manifest.hooks??[])if(rule.operationId&&!operations.some(x=>x.id===rule.operationId))throw Error('Unknown default hook operation '+rule.operationId);
 operations.sort((a,b)=>a.names.length-b.names.length);
 const seed:Record<string,any[]>=Object.create(null);const dbPath=manifest.database??'database';
 let files:string[]=[];try{files=await readdir(await safe(dbPath))}catch(e:any){if(e.code!=='ENOENT'||manifest.database!==undefined)throw e}
 for(const f of files.sort((a,b)=>a.localeCompare(b,'en')))if(f.endsWith('.json')){const name=f.slice(0,-5);if(!/^[\w-]{1,100}$/.test(name))throw Error('Invalid collection name '+name);const rows=await read(dbPath+'/'+f);if(!Array.isArray(rows)||rows.some(r=>!object(r)))throw Error('Collection must contain JSON objects '+name);seed[name]=rows}
 let stateValidator:((collections:Record<string,any[]>)=>void)|undefined;
 if(manifest.persistence?.validator){
  const file=manifest.persistence.validator;if(!/\.(mjs|js)$/.test(file))throw Error('Unsupported state validator file');
  stateValidator=(await import(pathToFileURL(await safe(file)).href)).default;
  if(typeof stateValidator!=='function')throw Error('Invalid state validator');
 }
 return {manifest:manifest as ArenaManifest,doc,operations,seed,stateValidator};
}
export function validate(operation:any,request:any){
 for(const {p,check} of operation.validators){const source=request[p.in==='header'?'headers':p.in==='path'?'params':p.in];const key=p.in==='header'?p.name.toLowerCase():p.name;const v=source?.[key];if(v===undefined){if(p.required)fail(400,'Missing '+p.name);continue}if(typeof v!=='string'||!check(v))fail(400,'Invalid '+p.name)}
 if(operation.op.requestBody?.required&&request.body===undefined)fail(400,'Missing body');
 if(request.body!==undefined&&operation.op.requestBody){const media=mediaType(request.headers?.['content-type']);if(!Object.hasOwn(operation.bodyChecks,media))fail(415,'Unsupported request media type');const check=operation.bodyChecks[media];if(check&&!check(request.body))fail(400,'Invalid request body')}
}
const formatExamples:Record<string,string>={'date':'2000-01-01','date-time':'2000-01-01T00:00:00Z','email':'test@example.invalid','uri':'https://example.invalid','uuid':'00000000-0000-4000-8000-000000000001','ipv4':'192.0.2.1','ipv6':'2001:db8::1','hostname':'example.invalid','byte':'AA=='};
function candidates(s:any,depth=0):any[]{
 if(!s||depth>12)return [null];
 const out:any[]=[];if(own(s,'example'))out.push(s.example);if(own(s,'default'))out.push(s.default);if(Array.isArray(s.enum))out.push(...s.enum.slice(0,32));
 if(s.nullable)out.push(null);
 for(const part of s.oneOf??s.anyOf??[])out.push(...candidates(part,depth+1).slice(0,8));
 if(s.allOf){const merged=Object.assign({},...s.allOf.map((x:any)=>candidates(x,depth+1).find(object)??{}));out.push(merged)}
 switch(s.type??(s.properties?'object':undefined)){
 case 'object':{const full=Object.fromEntries(Object.entries<any>(s.properties??{}).map(([k,v])=>[k,candidates(v,depth+1)[0]]));const required=Object.fromEntries((s.required??[]).map((k:string)=>[k,full[k]??null]));out.push(full,required);break}
 case 'array':{const n=s.minItems??0;if(n<=100&&n>=0){const item=candidates(s.items,depth+1);out.push(Array.from({length:n},(_,i)=>clone(item[s.uniqueItems?i%item.length:0]??null)));if(n===0)out.push([])}break}
 case 'integer':case 'number':{const step=s.multipleOf??(s.type==='integer'?1:0.001);let lower=s.minimum??(typeof s.maximum==='number'?Math.min(0,s.maximum):0);if(s.exclusiveMinimum===true)lower+=step;if(s.type==='integer')lower=Math.ceil(lower);out.push(Math.ceil(lower/step)*step,lower,0,s.maximum);break}
 case 'boolean':out.push(false,true);break;
 case 'string':{const n=s.minLength??0;if(n<=10000){if(formatExamples[s.format])out.push(formatExamples[s.format]);out.push('x'.repeat(n),'a'.repeat(Math.max(1,n)),'0'.repeat(Math.max(1,n)),'example','');}break}
 default:out.push(null,{},[],0,'',false);
 }
 return out.filter(x=>x!==undefined).slice(0,64);
}
export function example(s:any):any{return candidates(s)[0]??null}
export function defaultResponse(operation:any):HandlerResponse{
 const responses=operation.op.responses??{};
 const key=Object.keys(responses).filter(k=>/^2\d\d$/.test(k)).sort((a,b)=>a.localeCompare(b,'en'))[0]??(responses['2XX']?'2XX':undefined)??Object.keys(responses).filter(k=>/^[2-5]\d\d$/.test(k)).sort((a,b)=>a.localeCompare(b,'en'))[0]??(responses.default?'default':undefined);
 if(!key)fail(501,'No supported default response');
 const status=key==='2XX'||key==='default'?200:Number(key),response=responses[key],media=preferredJsonMedia(response?.content),content=media?response.content[media]:undefined;
 const headers:Record<string,string>={};
 for(const [name,definition] of Object.entries<any>(response?.headers??{})){const value=definition.example??definition.schema?.example??definition.schema?.default;if(typeof value==='string'||typeof value==='number'||typeof value==='boolean')headers[name]=String(value)}
 if(!content||status===204||status===205||status===304||operation.method==='HEAD')return {status,...(Object.keys(headers).length?{headers}:{})};
 const check=operation.responseChecks?.[key]?.[media!];
 const explicit=own(content,'example')?[content.example]:Object.values<any>(content.examples??{}).filter(v=>own(v,'value')).map(v=>v.value);
 for(const value of [...explicit,...(isBinaryMedia(media!)?[]:candidates(content.schema))]){if(isTextMedia(media!)&&typeof value!=='string')continue;if(isBinaryMedia(media!)){try{if(!decodeBinary(value).length)continue}catch{continue}}if(!check||check(value)){const encoded=JSON.stringify(value);if(encoded!==undefined&&Buffer.byteLength(encoded)<=1_000_000){if(media!=='application/json')headers['content-type']=media!;return {status,body:clone(value),...(Object.keys(headers).length?{headers}:{})}}}}
 fail(501,'Cannot generate a valid default response for '+operation.id);
}

// Explicit handler/hook headers win. Response schemas remain advisory for intentional negative testing.
export function responseHeaders(operation:any,status:number,body:unknown,headers:Record<string,string>={}){if(body===undefined||Object.keys(headers).some(k=>k.toLowerCase()==='content-type'))return headers;const defs=operation.op.responses??{};const def=defs[String(status)]??defs[String(status)[0]+'XX']??defs.default;const media=preferredJsonMedia(def?.content);return media?{...headers,'content-type':media}:headers}
