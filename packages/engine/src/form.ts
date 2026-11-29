import {fail} from './state.ts';

// A deliberately small, deterministic subset: unique flat scalar fields.
export function decodeForm(raw:Buffer):Record<string,string>{
 let text:string;try{text=new TextDecoder('utf-8',{fatal:true}).decode(raw)}catch{fail(400,'Invalid form encoding')}
 const fields:Record<string,string>=Object.create(null);
 for(const part of text.split('&')){
  if(!part)continue;
  const at=part.indexOf('=');
  const decode=(v:string)=>{try{return decodeURIComponent(v.replace(/\+/g,' '))}catch{fail(400,'Invalid form encoding')}};
  const key=decode(at<0?part:part.slice(0,at)),value=decode(at<0?'':part.slice(at+1));
  if(!key||['__proto__','constructor','prototype'].includes(key)||Object.hasOwn(fields,key))fail(400,'Invalid or repeated form field');
  fields[key]=value;
 }
 return fields;
}
export function encodeForm(value:unknown):string{
 if(!value||typeof value!=='object'||Array.isArray(value))fail(400,'Expected form object');
 const params=new URLSearchParams();
 for(const [key,v] of Object.entries(value)){
  if(!key||['__proto__','constructor','prototype'].includes(key)||!['string','number','boolean'].includes(typeof v))fail(400,'Expected scalar form field');
  params.append(key,String(v));
 }
 return params.toString();
}
