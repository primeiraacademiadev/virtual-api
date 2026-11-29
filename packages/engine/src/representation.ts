import {fail} from './state.ts';
export const isTextMedia=(media:string)=>/^text\/[a-z0-9!#$%&'^_`|~.+-]+$/.test(media);
export const isBinaryMedia=(media:string)=>media==='application/pdf'||media==='application/octet-stream';
export function decodeBinary(value:unknown):Buffer{
 if(typeof value!=='string'||value.length%4!==0||!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value))fail(500,'Invalid Base64 response body');
 const decoded=Buffer.from(value,'base64');
 if(decoded.toString('base64')!==value)fail(500,'Invalid Base64 response body');
 return decoded;
}
export function responsePayload(media:string,value:unknown,maxBytes:number):string|Buffer|undefined{
 if(value===undefined)return undefined;
 let payload:string|Buffer;
 if(isBinaryMedia(media))payload=decodeBinary(value);
 else if(isTextMedia(media)){if(typeof value!=='string')fail(500,'Text response must be a string');payload=value}
 else payload=JSON.stringify(value);
 if(Buffer.byteLength(payload)>maxBytes)fail(500,'Response too large');
 return payload;
}
