import { readFile,readdir } from 'node:fs/promises';
import { resolve,relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import SwaggerParser from '@apidevtools/swagger-parser';
import { Ajv } from 'ajv';
import formatsModule from 'ajv-formats';
import type { FormatsPlugin } from 'ajv-formats';
const addFormats = formatsModule as unknown as FormatsPlugin;
import {parse} from 'yaml';
import {fail} from './state.ts';
const methods=['get','post','put','patch','delete','head','options'];
export async function loadArena(directory:string){
 const root=resolve(directory);const safe=(p:string)=>{const x=resolve(root,p);if(relative(root,x).startsWith('..'))throw Error('Path outside arena');return x};
 const read=async(p:string)=>JSON.parse(await readFile(safe(p),'utf8'));
 let manifest:any={openapi:'openapi.yaml'};try{manifest=await read('manifest.json')}catch(e:any){if(e.code!=='ENOENT')throw e}
 const raw=parse(await readFile(safe(manifest.openapi),'utf8'));if(!String(raw.openapi).startsWith('3.0.'))throw Error('Only OpenAPI 3.0 supported');
 const doc:any=await SwaggerParser.dereference(raw,{resolve:{external:false},dereference:{circular:false}});const ajv=new Ajv({strict:false,coerceTypes:true,allErrors:true});addFormats(ajv);
 function schema(s:any):any{if(!s||typeof s!=='object')return s;const copy:any=Array.isArray(s)?s.map(schema):Object.fromEntries(Object.entries(s).map(([k,v])=>[k,schema(v)]));if(copy.nullable&&typeof copy.type==='string'){copy.type=[copy.type,'null'];delete copy.nullable}return copy}
 const operations:any[]=[];for(const [path,item] of Object.entries<any>(doc.paths??{}))for(const method of methods){const op=item[method];if(!op)continue;const id=op.operationId??method.toUpperCase()+' '+path;if(operations.some(x=>x.id===id))throw Error('Duplicate operation '+id);const names:string[]=[];const pattern=path.split('/').map((segment:string)=>{if(segment.startsWith('{')&&segment.endsWith('}')){names.push(segment.slice(1,-1));return '([^/]+)'}return segment.replace(/[.*+?^$()|[\]\\]/g,'\\$&')}).join('/');const parameters=[...new Map([...item.parameters??[],...op.parameters??[]].map((p:any)=>[p.in+':'+p.name,p])).values()] as any[];for(const p of parameters){if(!['query','path','header'].includes(p.in)||!p.schema||['object','array'].includes(p.schema.type))throw Error('Unsupported parameter '+p.name)}if(op.requestBody&&!op.requestBody.content?.['application/json'])throw Error('Only JSON request bodies supported');const validators=parameters.map((p:any)=>({p,check:ajv.compile(schema(p.schema??{}))}));const bodySchema=op.requestBody?.content?.['application/json']?.schema;const bodyCheck=bodySchema?ajv.compile(schema(bodySchema)):null;let handler:any;const file=manifest.bindings?.[id];if(file){handler=(await import(pathToFileURL(safe(file)).href)).default;if(typeof handler!=='function')throw Error('Invalid handler '+id)}operations.push({id,method:method.toUpperCase(),path,op,names,regex:new RegExp('^'+pattern+'/?$'),validators,bodyCheck,handler})}
 operations.sort((a,b)=>a.names.length-b.names.length);
 const seed:any={};try{for(const f of await readdir(safe(manifest.database??'database')))if(f.endsWith('.json')){const rows=await read((manifest.database??'database')+'/'+f);if(!Array.isArray(rows))throw Error('Collection must be an array');seed[f.slice(0,-5)]=rows}}catch(e:any){if(e.code!=='ENOENT')throw e}
 return {manifest,doc,operations,seed};
}
export function validate(operation:any,request:any){for(const {p,check} of operation.validators){const source=request[p.in==='header'?'headers':p.in==='path'?'params':p.in];const key=p.in==='header'?p.name.toLowerCase():p.name;const v=source?.[key];if(v===undefined){if(p.required)fail(400,'Missing '+p.name);continue}if(!check(v))fail(400,'Invalid '+p.name)}if(operation.op.requestBody?.required&&request.body===undefined)fail(400,'Missing body');if(operation.bodyCheck&&request.body!==undefined&&!operation.bodyCheck(request.body))fail(400,'Invalid request body')}
export function example(s:any):any{if(!s)return null;if(s.example!==undefined)return s.example;if(s.default!==undefined)return s.default;if(s.enum?.length)return s.enum[0];if(s.oneOf||s.anyOf)return example((s.oneOf??s.anyOf)[0]);switch(s.type){case 'object':return Object.fromEntries(Object.entries(s.properties??{}).map(([k,v])=>[k,example(v)]));case 'array':return [];case 'integer':case 'number':return s.minimum??0;case 'boolean':return false;case 'string':return '';default:return null}}
export function defaultResponse(operation:any){const responses=operation.op.responses??{};const key=Object.keys(responses).find(k=>/^2\d\d$/.test(k))??Object.keys(responses).find(k=>/^\d\d\d$/.test(k));const response=responses[key??'default'];const content=response?.content?.['application/json'];return {status:key?Number(key):200,body:content?(content.example??Object.values<any>(content.examples??{})[0]?.value??example(content.schema)):undefined}}
