import type {Row} from './state.ts';
export type Outcome='HTTP'|'REJECTED'|'HANDLER_ERROR'|'HANDLER_TIMEOUT'|'HOOK_DROP'|'CLIENT_DISCONNECTED'|'HOST_CANCELLED'|'INTERCEPTION_TIMEOUT'|'ENGINE_CANCELLED'|'ENGINE_ERROR';
export const safeHeaders=(headers:Row)=>Object.fromEntries(Object.entries(headers).map(([k,v])=>[k,/^(authorization|cookie|set-cookie|proxy-authorization|x-api-key)$/i.test(k)?'[redacted]':v]));
const sensitiveQuery=(key:string)=>/^(code|access_token|refresh_token|id_token|client_secret|password|token|signature|sig|x-amz-signature|x-amz-security-token)$/i.test(key);
function safeUrl(value:unknown){if(typeof value!=='string')return value;const at=value.indexOf('?');if(at<0)return value;const hash=value.indexOf('#',at);const query=value.slice(at+1,hash<0?undefined:hash);const params=new URLSearchParams(query);if(![...params.keys()].some(sensitiveQuery))return value;const sanitized=new URLSearchParams();for(const [k,v] of params)sanitized.append(k,sensitiveQuery(k)?'[redacted]':v);return value.slice(0,at+1)+sanitized.toString()+(hash<0?'':value.slice(hash))}
const safeQuery=(query:Row)=>Object.fromEntries(Object.entries(query).map(([k,v])=>[k,sensitiveQuery(k)?'[redacted]':v]));
const bytes=(x:unknown)=>Buffer.byteLength(JSON.stringify(x));
export function boundedTransaction(row:Row,maxBytes:number):Row{
 // Reserve room for the journal's id, runId and timestamp.
 const budget=maxBytes-128;
 const entry:Row={...row,request:{...row.request,headers:safeHeaders(row.request?.headers??{})},response:row.response?{...row.response,headers:safeHeaders(row.response.headers??{})}:null};
 if(entry.request.query)entry.request.query=safeQuery(entry.request.query);
 if(entry.request.rawPath!==undefined)entry.request.rawPath=safeUrl(entry.request.rawPath);
 if(entry.response)for(const key of Object.keys(entry.response.headers))if(key.toLowerCase()==='location')entry.response.headers[key]=safeUrl(entry.response.headers[key]);
 if(String(row.request?.headers?.['content-type']??'').split(';')[0].trim().toLowerCase()==='application/x-www-form-urlencoded'){if(Object.hasOwn(entry.request,'body'))entry.request.body='[redacted]';if(entry.response&&Object.hasOwn(entry.response,'body'))entry.response.body='[redacted]'}
 if(bytes(entry)<=budget)return entry;
 const omitted:string[]=[];entry.truncation={omitted,originalBytes:bytes(entry)};
 for(const [side,key] of [['request','body'],['response','body'],['request','headers'],['response','headers'],['request','query'],['request','params'],['request','rawPath'],['request','path']]){
  if(entry[side]&&Object.hasOwn(entry[side],key)){delete entry[side][key];omitted.push(side+'.'+key);if(bytes(entry)<=budget)return entry}
 }
 // Correlation identifiers from arbitrary incoming headers can themselves be oversized.
 for(const key of ['virtualClient','testUuid','operationId','hookDecisions','hooks']){
  if(entry[key]!=null){entry[key]=null;omitted.push(key);if(bytes(entry)<=budget)return entry}
 }
 return {transactionId:row.transactionId,virtualHost:row.virtualHost,status:row.status,outcome:row.outcome,durationMs:row.durationMs,truncation:{omitted:['all other fields'],originalBytes:entry.truncation.originalBytes}};
}
