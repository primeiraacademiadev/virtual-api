import {test} from 'node:test';
import assert from 'node:assert/strict';
import {correlate,emptyFilters,exactMatch,parseExactFilter,matchesGroup,matchesEvent,mergeActivityHistory,statusClass,statusLabel} from '../packages/console/src/activity-model.mjs';
const tx=(extra={})=>({id:1,runId:'r1',transactionId:'t1',virtualHost:'a',virtualClient:'c1',testUuid:'qa-1',request:{method:'POST',path:'/api/invoices',body:{name:'Synthetic'}},operationId:'createInvoice',status:201,outcome:'HTTP',timestamp:'2026-01-01T10:00:02Z',...extra});
const log=(extra={})=>({logId:1,runId:'r1',transactionId:'t1',virtualHost:'a',event:'DATABASE_FIND',level:'INFO',timestamp:'2026-01-01T10:00:01Z',...extra});
const group=()=>correlate([tx()],[log(),log({logId:2,event:'REQUEST_FINISHED',level:'WARN'})]).groups[0];
const filter=(f={})=>({...emptyFilters(),...f});
const page=(extra={})=>({runId:'r1',cursor:3,first:1,last:3,entries:[],...extra});
const initial=()=>({runId:null,cursor:0,entries:[],notices:[]});
test('correlation uses transaction and run IDs, not overlapping journal sequence IDs',()=>{
 const result=correlate([tx(),tx({runId:'r2',virtualHost:'b'})],[log({logId:2}),log({logId:1}),log({runId:'r2',logId:3}),log({transactionId:null,logId:4})]);
 assert.equal(result.groups.length,2);assert.deepEqual(result.groups.find(g=>g.transaction.runId==='r1').events.map(e=>e.logId),[1,2]);assert.equal(result.groups.find(g=>g.transaction.runId==='r2').events.length,1);assert.equal(result.standalone.length,1);
});
test('incomplete journals retain transactions without logs and logs without transactions',()=>{
 const result=correlate([tx()],[log({transactionId:'other'}),{gap:true}]);assert.equal(result.groups.length,2);assert.equal(result.groups.find(g=>g.transaction).events.length,0);assert.equal(result.groups.find(g=>!g.transaction).summary.transactionId,'other');
});
test('structured filters use correlated metadata, status and level without exposing unrelated events',()=>{
 const g=group();for(const f of [{search:'POST /api/invoices'},{search:'createInvoice'},{status:'2xx',level:'WARN'},{virtualClient:'c1',testUuid:'qa-1'},{focus:'t1',focusRun:'r1'}])assert.equal(matchesGroup(g,filter(f)),true);
 for(const f of [{search:'missing'},{status:'5xx'},{level:'ERROR'},{virtualClient:'c2'},{focus:'t1',focusRun:'r2'}])assert.equal(matchesGroup(g,filter(f)),false);
 assert.equal(matchesEvent(log(),filter({search:'/api/invoices',status:'2xx',virtualClient:'c1'}),tx()),true);assert.equal(matchesEvent(log(),filter({level:'WARN'}),tx()),false);
});
test('exact JSON filters and optional payload search remain available locally',()=>{
 const g=group();assert.equal(matchesGroup(g,filter({search:'Synthetic'})),false);assert.equal(matchesGroup(g,filter({search:'Synthetic',payloads:true})),true);
 assert.equal(matchesGroup(g,filter({exact:{'request.method':'POST',status:201}})),true);assert.equal(matchesEvent(log(),filter({exact:{event:'DATABASE_FIND'}}),tx()),true);assert.equal(matchesEvent(log(),filter({exact:{status:201}}),tx()),false);
 assert.equal(exactMatch(tx(),{'request.body.name':'Synthetic'}),true);assert.throws(()=>parseExactFilter('[]'));assert.throws(()=>parseExactFilter('{'));assert.deepEqual(parseExactFilter('{"status":201}'),{status:201});
});
test('transport errors and incomplete events are not misrepresented as HTTP success',()=>{
 assert.equal(statusClass(tx({status:null,outcome:'HOOK_DROP'})),'transport');assert.equal(statusLabel(tx({status:null,outcome:'HOOK_DROP'})),'No HTTP response');assert.equal(statusClass(log()),'unknown');assert.equal(statusLabel(log()),'Not available');assert.equal(statusClass(tx({status:422})),'4xx');
});
test('retention gaps survive a full page and notices do not consume history depth',()=>{
 let h=mergeActivityHistory(initial(),page({first:5,cursor:7,last:7,gap:true,missing:{from:1,to:4},entries:[log({logId:5}),log({logId:6}),log({logId:7})]}),2);
 assert.deepEqual(h.entries.map(r=>r.logId),[6,7]);assert.equal(h.notices.length,1);assert.equal(h.notices[0].from,1);h=mergeActivityHistory(h,page({cursor:7,gap:true,missing:{from:1,to:4}}),2);assert.equal(h.notices.length,1);
});
test('restart clears previous records and preserves explicit reset even when page fills depth',()=>{
 let h=mergeActivityHistory(initial(),page({entries:[log()]}),1);h=mergeActivityHistory(h,page({runId:'r2',reset:true,cursor:1,entries:[log({runId:'r2'})]}),1);assert.equal(h.entries[0].runId,'r2');assert.equal(h.notices[0].reset,true);
});
test('duplicate journal pages are deduplicated and resume uses retained cursor',()=>{
 let h=mergeActivityHistory(initial(),page({entries:[log(),log({logId:2})],cursor:2}),5);h=mergeActivityHistory(h,page({entries:[log({logId:2}),log({logId:3})],cursor:3}),5);assert.deepEqual(h.entries.map(r=>r.logId),[1,2,3]);h=mergeActivityHistory(h,page({cursor:4,entries:[]}),5);assert.equal(h.cursor,4);assert.deepEqual(h.entries.map(r=>r.logId),[1,2,3]);
});
