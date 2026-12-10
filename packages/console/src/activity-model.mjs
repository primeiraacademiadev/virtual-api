import {mergeHistory} from './history.mjs';
// Correlate only within the same engine run. The two journals have independent cursors.
export const marker = row => Boolean(row.gap || row.reset);
const key = row => row.transactionId && JSON.stringify([row.runId ?? null,row.transactionId]);
const time = row => row?.timestamp ?? '';
export const newest = (a,b) => time(b).localeCompare(time(a)) || (b.logId ?? b.id ?? 0)-(a.logId ?? a.id ?? 0);
export function correlate(transactions,logs){
 const groups=new Map();const standalone=[];
 for(const tx of transactions){if(!marker(tx)&&key(tx))groups.set(key(tx),{key:key(tx),transaction:tx,events:[]});}
 for(const log of logs){if(marker(log))continue;const k=key(log);if(!k){standalone.push(log);continue}if(!groups.has(k))groups.set(k,{key:k,transaction:null,events:[]});groups.get(k).events.push(log);}
 return {groups:[...groups.values()].map(g=>({...g,events:g.events.sort((a,b)=>(a.logId??0)-(b.logId??0)),summary:g.transaction??g.events.at(-1)})).sort((a,b)=>newest(a.summary,b.summary)),standalone:standalone.sort(newest)};
}
export function statusClass(row){
 if(typeof row?.status==='number')return `${Math.floor(row.status/100)}xx`;
 if(row?.status===null&&row.outcome)return 'transport';
 return 'unknown';
}
const text=value=>String(value??'').toLowerCase();
const searchable=row=>[row?.request?.method,row?.request?.path,row?.operationId,row?.virtualHost,row?.virtualClient,row?.testUuid,row?.transactionId,row?.event,row?.component,row?.message,row?.collection,row?.level,row?.outcome,row?.status].map(text).join(' ');
export const statusLabel=row=>typeof row?.status==='number'?String(row.status):row?.status===null&&row?.outcome?'No HTTP response':'Not available';
export function matchesGroup(group,filters){
 const {summary,events,transaction}=group;
 const search=text(filters.search).trim();
 if(search&&![summary,...events].some(row=>searchable(row).includes(search)||(filters.payloads&&text(JSON.stringify(row)).includes(search))))return false;
 if(Object.keys(filters.exact??{}).length&&![summary,...events].some(row=>exactMatch(row,filters.exact)))return false;
 if(filters.status&&statusClass(transaction??summary)!==filters.status)return false;
 if(filters.level&&!events.some(e=>e.level===filters.level))return false;
 for(const field of ['virtualClient','testUuid'])if(filters[field]&&![summary,...events].some(r=>text(r[field]).includes(text(filters[field]).trim())))return false;
 if(filters.focus&&(summary.transactionId!==filters.focus||(summary.runId??null)!==filters.focusRun))return false;
 return true;
}
export function matchesEvent(row,filters,transaction){
 if(marker(row))return true;
 const search=text(filters.search).trim();
 if(search&&!searchable(row).includes(search)&&!searchable(transaction).includes(search)&&!(filters.payloads&&text(JSON.stringify([row,transaction])).includes(search)))return false;
 if(Object.keys(filters.exact??{}).length&&!exactMatch(row,filters.exact))return false;
 if(filters.status&&statusClass(transaction??row)!==filters.status)return false;
 if(filters.level&&row.level!==filters.level)return false;
 for(const field of ['virtualClient','testUuid'])if(filters[field]&&!text(row[field]??transaction?.[field]).includes(text(filters[field]).trim()))return false;
 if(filters.focus&&(row.transactionId!==filters.focus||(row.runId??null)!==filters.focusRun))return false;
 return true;
}
export const correlationKey=key;
export function exactMatch(row,query={}){
 return Boolean(row)&&Object.entries(query).every(([field,value])=>{
  const actual=field.split('.').reduce((o,k)=>o!=null&&Object.hasOwn(Object(o),k)?o[k]:undefined,row);
  return JSON.stringify(actual)===JSON.stringify(value);
 });
}
export function parseExactFilter(raw){const value=JSON.parse(raw);if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Filter must be a JSON object');return value;}
export function mergeActivityHistory(previous,page,depth){
 // Keep notices outside the record retention limit so a full page cannot hide a gap.
 const reset=(previous.runId!==null&&previous.runId!==page.runId)||page.reset;
 const notices=reset?[]:[...(previous.notices??[])];
 if(!reset&&!page.gap&&!page.entries.length&&previous.runId===page.runId)return {...previous,cursor:page.cursor};
 const merged=mergeHistory(previous,page,depth+2);
 if(reset)notices.push({reset:true,message:'Engine restarted — new run '+page.runId});
 if(page.gap){const missing=page.missing??{from:reset?1:previous.cursor+1,to:page.first-1};if(!notices.some(n=>n.gap&&n.from===missing.from&&n.to===missing.to))notices.push({gap:true,...missing,message:`Missing records ${missing.from}–${missing.to}`});}
 return {...merged,entries:merged.entries.filter(r=>!marker(r)).slice(-depth),notices:notices.slice(-20)};
}
export const emptyFilters=()=>({search:'',status:'',level:'',virtualClient:'',testUuid:'',focus:'',focusRun:null,exact:{},payloads:false});
