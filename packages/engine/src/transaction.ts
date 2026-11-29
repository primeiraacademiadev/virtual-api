import type {Row} from './state.ts';
export type Outcome='HTTP'|'REJECTED'|'HANDLER_ERROR'|'HANDLER_TIMEOUT'|'HOOK_DROP'|'CLIENT_DISCONNECTED'|'HOST_CANCELLED'|'INTERCEPTION_TIMEOUT'|'ENGINE_CANCELLED'|'ENGINE_ERROR';
export const safeHeaders=(headers:Row)=>Object.fromEntries(Object.entries(headers).map(([k,v])=>[k,/^(authorization|cookie|set-cookie|proxy-authorization|x-api-key)$/i.test(k)?'[redacted]':v]));
const bytes=(x:unknown)=>Buffer.byteLength(JSON.stringify(x));
export function boundedTransaction(row:Row,maxBytes:number):Row{
 // Reserve room for the journal's id, runId and timestamp.
 const budget=maxBytes-128;
 const entry:Row={...row,request:{...row.request,headers:safeHeaders(row.request?.headers??{})},response:row.response?{...row.response,headers:safeHeaders(row.response.headers??{})}:null};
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
