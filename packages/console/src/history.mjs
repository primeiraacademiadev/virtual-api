// Both polling and SSE use the same cursor and retention semantics.
export function mergeHistory(previous,page,depth){
 const changed=previous.runId!==null&&previous.runId!==page.runId;
 const reset=changed||page.reset;
 const entries=reset?[]:[...previous.entries];
 if(reset)entries.push({reset:true,message:'Engine restarted — new run '+page.runId});
 if(page.gap){
  const missing=page.missing??{from:reset?1:previous.cursor+1,to:page.first-1};
  if(!entries.some(x=>x.gap&&x.from===missing.from&&x.to===missing.to))entries.push({gap:true,...missing,message:'Missing from log_id '+missing.from+' to '+missing.to});
 }
 const seen=new Set(entries.filter(x=>!x.gap&&!x.reset).map(x=>x.logId??x.id));
 for(const item of page.entries){const id=item.logId??item.id;if(!seen.has(id)){entries.push(item);seen.add(id)}}
 return {runId:page.runId,cursor:page.cursor,entries:entries.slice(-depth)};
}
