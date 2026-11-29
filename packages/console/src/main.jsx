import React,{useEffect,useState,useRef} from 'react';
import {createRoot} from 'react-dom/client';
import './style.css';
import {mergeHistory} from './history.mjs';
let consoleTimeoutMs=360000;
async function api(path,method='GET',data){const r=await fetch(path,{signal:AbortSignal.timeout(consoleTimeoutMs),method,headers:data===undefined?{}:{'content-type':'application/json'},body:data===undefined?undefined:JSON.stringify(data)});if(!r.ok)throw Error((await r.text())||r.status);return r.status===204?null:r.json()}
const parse=s=>JSON.parse(s);
function JsonEditor({value,onChange}){return <textarea rows={8} value={value} onChange={e=>onChange(e.target.value)} spellCheck={false}/>}
function App(){
 const [hosts,setHosts]=useState([]),[host,setHost]=useState(''),[tab,setTab]=useState('Hosts'),[rows,setRows]=useState(null),[error,setError]=useState(''),[filter,setFilter]=useState('{}'),[live,setLive]=useState(true),[name,setName]=useState(''),[ttl,setTtl]=useState(3600),[collection,setCollection]=useState('items'),[edit,setEdit]=useState('{}'),[client,setClient]=useState(''),[selected,setSelected]=useState(null),[endpoints,setEndpoints]=useState([]),[depth,setDepth]=useState(500),[search,setSearch]=useState(''),[dbInfo,setDbInfo]=useState(null);
 const session=useRef('console-'+crypto.randomUUID()),generation=useRef(0),switching=useRef(false),history=useRef({runId:null,cursor:0,entries:[]}),refreshGeneration=useRef(0);
 const path='/virtual-hosts/'+encodeURIComponent(host||'default');
 const query=()=>{const f=parse(filter);if(host)f.virtualHost=host;return '?filter='+encodeURIComponent(JSON.stringify(f))};
 const action=async(fn)=>{setError('');try{await fn();await refreshHosts();await refresh()}catch(e){setError(String(e.message))}};
 const refreshHosts=async()=>{const h=await api('/virtual-hosts');setHosts(h);return h};
 async function refresh(){let p;if(tab==='Endpoints')p='/endpoints';if(tab==='Database'){const info=await api(path+'/database/@info');setDbInfo(info);p=path+'/database/'+encodeURIComponent(collection)+'?filter='+encodeURIComponent(JSON.stringify(parse(filter)))}if(tab==='Hooks')p='/hooks'+query();if(tab==='Interceptions')p='/interceptions'+query();if(tab==='Logs'||tab==='Transactions')return;if(tab==='Statistics')p='/statistics'+query();if(p){const x=await api(p);setRows(x.entries??x)}}
 useEffect(()=>{api('/project').then(p=>{consoleTimeoutMs=p.timeouts?.consoleTimeoutMs??360000}).catch(e=>setError(e.message));refreshHosts().catch(e=>setError(e.message));api('/endpoints').then(setEndpoints).catch(e=>setError(e.message));const timer=setInterval(()=>refreshHosts().catch(e=>setError(e.message)),2000);return()=>clearInterval(timer)},[]);
 useEffect(()=>{if(host&&!hosts.some(h=>h.id===host)&&hosts.length)setError('Selected virtual host no longer exists. Select a different context explicitly.')},[host,hosts]);
 useEffect(()=>{
  setRows(null);setSelected(null);let stream,timer,closed=false,busy=false;
  const seq=++refreshGeneration.current;
  const route={Logs:'logs',Transactions:'transactions',Statistics:'statistics',Interceptions:'interceptions'}[tab];
  const journal=route==='logs'||route==='transactions';
  history.current={runId:null,cursor:0,entries:[]};
  const accept=d=>{if(closed||seq!==refreshGeneration.current)return;if(journal){history.current=mergeHistory(history.current,d,depth);setRows(history.current.entries)}else setRows(d)};
  const poll=async()=>{if(busy||closed)return;busy=true;try{if(route){let url='/'+route+query();if(journal){url+='&limit=1000&after='+history.current.cursor;if(history.current.runId)url+='&runId='+encodeURIComponent(history.current.runId)}accept(await api(url))}else await refresh()}catch(e){if(!closed)setError(e.message)}finally{busy=false}};
  try{if(live&&route){stream=new EventSource('/'+route+'/stream'+query());stream.onmessage=e=>{try{accept(JSON.parse(e.data))}catch(err){setError(err.message)}};stream.onopen=()=>{if(!closed)setError(e=>e==='SSE disconnected; reconnecting'?'':e)};stream.onerror=()=>{if(!closed)setError('SSE disconnected; reconnecting')}}else{void poll();timer=setInterval(poll,1000)}}catch(e){setError(e.message)}
  return()=>{closed=true;stream?.close();clearInterval(timer)}
 },[tab,host,filter,live,collection,depth]);

 async function switchHost(next){if(switching.current)return;switching.current=true;const seq=++generation.current;setError('');try{if(next)await api('/virtual-hosts/'+encodeURIComponent(next)+'/clients','POST',{clientId:session.current});else if(host&&hosts.some(h=>h.id===host))await api(path+'/clients/'+encodeURIComponent(session.current),'DELETE');if(seq===generation.current){await refreshHosts();setHost(next);setTab(next?'Endpoints':'Hosts')}}catch(e){setError(e.message)}finally{switching.current=false}}
 const current=hosts.find(h=>h.id===host);const expired=host&&!current;const detached=!!current&&!current.clients.includes(session.current);
 const changeTab=next=>{if(next!==tab){setFilter('{}');setSearch('');setTab(next)}};
 const tabs=['Hosts','Endpoints','Database','Hooks','Interceptions','Transactions','Statistics','Logs'];
 return <><header><h1>Virtual API</h1><label>Context <select value={host} onChange={e=>switchHost(e.target.value)}><option value="">Global administration</option>{expired&&<option value={host}>Expired: {host}</option>}{hosts.map(h=><option key={h.id} value={h.id}>{h.name} ({h.id.slice(0,8)})</option>)}</select></label>{detached&&<button onClick={()=>switchHost(host)}>Reassociate console client</button>}<small>{current?.expiresAt?new Date(current.expiresAt).toLocaleString():''}</small></header><nav>{tabs.map(t=><button key={t} className={t===tab?'active':''} onClick={()=>changeTab(t)}>{t}</button>)}</nav><main>{error&&<aside role="alert">{error} <button onClick={()=>setError('')}>Dismiss</button></aside>}
 {tab==='Hosts'?<><h2>Virtual hosts</h2><div className="bar"><input placeholder="Host name" value={name} onChange={e=>setName(e.target.value)}/><input type="number" min="1" value={ttl} onChange={e=>setTtl(Number(e.target.value))}/><button onClick={()=>action(()=>api('/virtual-hosts','POST',{name,ttlSeconds:ttl}))}>Create host</button></div>{hosts.map(h=><article key={h.id}><strong>{h.name}</strong><small>{h.id} · {h.expiresAt?new Date(h.expiresAt).toLocaleString():'No expiry'}</small><p>Clients: {h.clients.join(', ')||'None'}</p><div className="bar"><button onClick={()=>switchHost(h.id)}>Open</button><button onClick={()=>action(()=>api('/virtual-hosts/'+h.id+'/reset','POST'))}>Reset</button>{h.id!=='default'&&<><button onClick={()=>action(()=>api('/virtual-hosts/'+h.id+'/extend-ttl','POST',{durationSeconds:ttl}))}>Extend TTL</button><button onClick={()=>action(()=>api('/virtual-hosts/'+h.id,'DELETE'))}>Delete</button></>}<input placeholder="Client ID" value={client} onChange={e=>setClient(e.target.value)}/><button onClick={()=>action(()=>api('/virtual-hosts/'+h.id+'/clients','POST',{clientId:client}))}>Associate</button>{h.clients.map(c=><button key={c} onClick={()=>action(()=>api('/virtual-hosts/'+h.id+'/clients/'+encodeURIComponent(c),'DELETE'))}>Detach {c}</button>)}</div></article>)}</>:<>
 <h2>{tab}</h2><div className="bar"><label>Filter JSON <input value={filter} onChange={e=>setFilter(e.target.value)}/></label><label><input type="checkbox" checked={live} onChange={e=>setLive(e.target.checked)}/> Live SSE</label><label>History depth <input type="number" min="1" max="10000" value={depth} onChange={e=>setDepth(Math.max(1,Math.min(10000,Number(e.target.value))))}/></label><button onClick={()=>action(async()=>{})} disabled={tab==='Logs'||tab==='Transactions'}>Refresh</button>{(tab==='Logs'||tab==='Transactions')&&<label>Search local history <input value={search} onChange={e=>setSearch(e.target.value)}/></label>}</div>
 {tab==='Database'&&<><div className="bar"><label>Collection <input list="db-collections" value={collection} onChange={e=>setCollection(e.target.value)}/></label><datalist id="db-collections">{dbInfo?.collections.map(c=><option key={c.name} value={c.name}>{c.count} records</option>)}</datalist><small>{dbInfo?`${dbInfo.bytes} / ${dbInfo.maxBytes} bytes`:null}</small><button disabled={!!expired} onClick={()=>{if(window.confirm("Restore initial database data?"))action(()=>api(path+"/database","POST"))}}>Reset database</button></div><JsonEditor value={edit} onChange={setEdit}/><div className="bar"><button disabled={!!expired} onClick={()=>action(()=>api(path+'/database/'+encodeURIComponent(collection),'POST',parse(edit)))}>Insert</button><button disabled={!!expired} onClick={()=>action(()=>api(path+'/database/'+encodeURIComponent(collection),'PATCH',{filter:parse(filter),patch:parse(edit)}))}>Update matching</button><button disabled={!!expired} onClick={()=>action(()=>api(path+'/database/'+encodeURIComponent(collection)+'?filter='+encodeURIComponent(filter),'DELETE'))}>Delete matching</button></div></>}
 {tab==='Hooks'&&<><p>Register for: {host||'default'} · {host?'Selected host only':'Default Host only (global view lists all hosts)'}</p><JsonEditor value={edit} onChange={setEdit}/><button disabled={!!expired} onClick={()=>action(()=>api('/hooks','POST',{...parse(edit),virtualHost:host||'default'}))}>Register hook</button></>}
 {tab==='Interceptions'&&selected&&<ResponseEditor key={selected.id} item={selected} endpoints={endpoints} active={Array.isArray(rows)&&rows.some(x=>x.id===selected.id)} onResolve={async resolution=>{await api('/interceptions/'+selected.id,'POST',resolution);setSelected(null)}}/>}
 {tab==='Statistics'&&rows?.groups&&<StatisticsDashboard snapshot={rows} endpoints={endpoints}/>} 
 {tab==='Statistics'?null:Array.isArray(rows)?rows.filter(r=>!['Logs','Transactions'].includes(tab)||r.gap||r.reset||JSON.stringify(r).toLowerCase().includes(search.toLowerCase())).map((r,i)=><article key={r.logId??r.id??i}><details><summary>{tab==='Hooks'?`${r.virtualHost} · ${r.phase} · ${r.action?.type} · ${r.matchedCount??0} matches`:r.request?.method||r.event||r.operationId||r.method||r.message||'Record'} {r.request?.path||r.path||''} {r.status??''} {r.outcome||''} {r.durationMs!==undefined?Math.round(r.durationMs)+' ms':''} {r.logId??r.id??''}</summary>{tab==='Transactions'&&r.transactionId?<><small>{r.transactionId}</small>{r.truncation&&<p>Truncated: {r.truncation.omitted.join(', ')}</p>}<h4>Request</h4><pre>{JSON.stringify(r.request,null,2)}</pre><h4>Response</h4><pre>{JSON.stringify(r.response,null,2)}</pre><h4>Hook decisions</h4><pre>{JSON.stringify(r.hookDecisions,null,2)}</pre><h4>Metadata</h4><pre>{JSON.stringify(Object.fromEntries(Object.entries(r).filter(([k])=>!['request','response','hookDecisions'].includes(k))),null,2)}</pre></>:<pre>{JSON.stringify(r,null,2)}</pre>}</details>{tab==='Transactions'&&r.transactionId&&<button onClick={()=>{setSearch('');setFilter(JSON.stringify({transactionId:r.transactionId}));setTab('Logs')}}>Related logs</button>}{tab==='Logs'&&r.transactionId&&<button onClick={()=>{setSearch('');setFilter(JSON.stringify({transactionId:r.transactionId}));setTab('Transactions')}}>Related transaction</button>}{tab==='Database'&&<button onClick={()=>setEdit(JSON.stringify(r,null,2))}>Copy to editor</button>}{tab==='Hooks'&&<button onClick={()=>action(()=>api('/hooks/'+r.id,'DELETE'))}>Remove</button>}{tab==='Interceptions'&&<button onClick={()=>setSelected(r)}>Resolve</button>}</article>):<pre>{JSON.stringify(rows,null,2)}</pre>}</>}</main></>
}
function StatisticsDashboard({snapshot:s,endpoints}){
 const ms=n=>n==null?'—':Math.round(n*10)/10+' ms';
 const statusClasses=[2,3,4,5].map(n=>({label:n+'xx',count:Object.entries(s.statuses||{}).filter(([k])=>Math.floor(Number(k)/100)===n).reduce((a,[,v])=>a+v,0)}));
 const categories=[...statusClasses,{label:'Transport drops',count:s.drops},{label:'Pending',count:s.pending}];
 const name=id=>{const e=endpoints.find(x=>x.id===id);return e?e.method+' '+e.path:id??'Unmatched / rejected before routing'};
 const rows=[...(s.endpoints||[])].sort((a,b)=>b.requests-a.requests);
 return <section className="stats">
 <p>Since engine startup · Run {s.runId}</p>
 {!s.exact&&<aside role="alert">Partial filtered totals: detailed cardinality capacity reached. Some matching requests may be missing.</aside>}
 {s.overflow>0&&<p>{s.overflow} requests without retained dimensional detail; global and endpoint-only totals remain exact.</p>}
 <p>Retained groups: {s.retainedGroups} / {s.maxGroups}</p>
 <div className="stats-kpis">{[['Requests',s.requests],['Pending',s.pending],['Completed',s.completed],['Transport drops',s.drops],['Min latency',ms(s.minMs)],['Mean latency',ms(s.averageMs)],['Max latency',ms(s.maxMs)]].map(([label,value])=><article key={label}><small>{label}</small><strong>{value}</strong></article>)}</div>
 <h3>Result distribution</h3>
 {categories.map(x=><div key={x.label} className="stat-bar"><span>{x.label}: {x.count}</span><progress max={Math.max(1,s.requests)} value={x.count}/></div>)}
 <h3>Outcomes</h3>
 {Object.entries(s.outcomes||{}).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=><div className="stat-bar" key={k}><span>{k}: {v}</span><progress max={Math.max(1,s.completed)} value={v}/></div>)}
 <h3>Requests by endpoint</h3>
 {rows.map(e=><article key={JSON.stringify(e.operationId)}><strong>{name(e.operationId)}</strong><p>{e.requests} requests · {e.pending} pending · {e.drops} drops</p><progress max={Math.max(1,s.requests)} value={e.requests}/><p>Latency: {ms(e.minMs)} / {ms(e.averageMs)} / {ms(e.maxMs)} (min / mean / max)</p><details><summary>HTTP statuses and outcomes</summary><pre>{JSON.stringify({statuses:e.statuses,outcomes:e.outcomes},null,2)}</pre></details></article>)}
 <details><summary>Retained dimensional groups ({s.groups.length})</summary><pre>{JSON.stringify(s.groups,null,2)}</pre></details>
 </section>;
}
function initial(schema){
 if(!schema)return null;
 if(schema.example!==undefined)return schema.example;if(schema.default!==undefined)return schema.default;if(schema.enum?.length)return schema.enum[0];
 if(schema.type==='object'||schema.properties)return Object.fromEntries(Object.entries(schema.properties||{}).filter(([k])=>schema.required?.includes(k)).map(([k,v])=>[k,initial(v)]));
 if(schema.type==='array')return [];if(schema.type==='boolean')return false;if(['integer','number'].includes(schema.type))return schema.minimum??0;if(schema.type==='string')return '';return null;
}
function RawField({value,onChange}){const [draft,setDraft]=useState(JSON.stringify(value??null,null,2));const [error,setError]=useState('');return <><textarea value={draft} onChange={e=>{setDraft(e.target.value);try{onChange(parse(e.target.value));e.target.setCustomValidity('');setError('')}catch{e.target.setCustomValidity('Invalid JSON');setError('Invalid JSON; correct before submitting')}}}/>{error&&<small role="alert">{error}</small>}</>}
function Field({schema,value,onChange}){
 if(schema?.enum)return <select value={JSON.stringify(value)} onChange={e=>onChange(parse(e.target.value))}>{schema.enum.map(x=><option key={JSON.stringify(x)} value={JSON.stringify(x)}>{JSON.stringify(x)}</option>)}</select>;
 if(schema?.oneOf||schema?.anyOf||schema?.allOf||!schema)return <RawField value={value} onChange={onChange}/>;
 if(schema.type==='object'||schema.properties){const obj=value&&typeof value==='object'&&!Array.isArray(value)?value:{};return <fieldset>{Object.entries(schema.properties||{}).map(([k,v])=><div key={k}><label><input type="checkbox" checked={Object.hasOwn(obj,k)} disabled={schema.required?.includes(k)} onChange={e=>{const next={...obj};if(e.target.checked)next[k]=initial(v);else delete next[k];onChange(next)}}/>{k}{schema.required?.includes(k)?' (required)':''}</label>{Object.hasOwn(obj,k)&&<Field schema={v} value={obj[k]} onChange={x=>onChange({...obj,[k]:x})}/>}</div>)}</fieldset>}
 if(schema.type==='array'){const arr=Array.isArray(value)?value:[];return <fieldset>{arr.map((v,i)=><div key={i}><Field schema={schema.items} value={v} onChange={x=>onChange(arr.map((y,j)=>i===j?x:y))}/><button type="button" onClick={()=>onChange(arr.filter((_,j)=>j!==i))}>Remove item {i+1}</button></div>)}<button type="button" onClick={()=>onChange([...arr,initial(schema.items)])}>Add item</button></fieldset>}
 if(schema.type==='boolean')return <input type="checkbox" checked={!!value} onChange={e=>onChange(e.target.checked)}/>;
 if(['integer','number'].includes(schema.type))return <input type="number" step={schema.type==='integer'?1:'any'} value={value??0} onChange={e=>onChange(Number(e.target.value))}/>;
 if(schema.type==='string')return <input value={value??''} onChange={e=>onChange(e.target.value)}/>;
 return <RawField value={value} onChange={onChange}/>;
}
function ResponseEditor({item,endpoints,onResolve,active}){
 const defs=endpoints.find(x=>x.id===item.operationId)?.definition?.responses||{};
 const definition=n=>defs[n]||defs[String(n)[0]+'XX']||defs.default;
 const initialStatus=item.response?.status??Number(Object.keys(defs).find(x=>/^2\\d\\d$/.test(x))||200);
 const editorRef=useRef(null);
 const [status,setStatus]=useState(initialStatus),[now,setNow]=useState(Date.now()),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const schema=definition(status)?.content?.['application/json']?.schema;
 const seed=definition(initialStatus)?.content?.['application/json'];
 const [data,setData]=useState(item.response?.body===undefined?(seed?.example??initial(seed?.schema)):item.response.body);
 const [raw,setRaw]=useState(!schema),[json,setJson]=useState(JSON.stringify(data,null,2)),[hasBody,setHasBody]=useState(item.response?item.response.body!==undefined:!!seed);
 const [headers,setHeaders]=useState(JSON.stringify(item.response?.headers??{},null,2));
 useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),250);return()=>clearInterval(timer)},[]);
 const remaining=Math.max(0,Math.ceil((item.expiresAt-now)/1000)),disabled=busy||!active||remaining===0;
 const bodyAllowed=item.request?.method!=='HEAD'&&![204,205,304].includes(status);
 const submit=async(type)=>{setError('');setBusy(true);try{
  let resolution={type};if(type==='RESPONSE'){if(editorRef.current?.querySelector(':invalid'))throw Error('Correct invalid editor fields before sending');if(!Number.isInteger(status)||status<200||status>599)throw Error('Invalid HTTP status');const h=parse(headers);if(!h||typeof h!=='object'||Array.isArray(h)||Object.values(h).some(v=>typeof v!=='string'))throw Error('Headers must be a JSON object with string values');resolution={type,status,headers:h,...(hasBody&&bodyAllowed?{body:raw?parse(json):data}:{})}}
  await onResolve(resolution);
 }catch(e){setError(e.message)}finally{setBusy(false)}};
 return <article ref={editorRef}><h3>Resolve {item.id}</h3><p>{item.phase} · {item.operationId} · {remaining}s remaining {!active?'· No longer pending':''}</p>
 <details><summary>Original request / response</summary><pre>{JSON.stringify({request:item.request,response:item.response},null,2)}</pre></details>
 <label>Status <input type="number" min="200" max="599" value={status} onChange={e=>{const n=Number(e.target.value);setStatus(n);const media=definition(n)?.content?.['application/json'];const v=media?.example??initial(media?.schema);setData(v);setJson(JSON.stringify(v,null,2));setHasBody(!!media);setRaw(!media?.schema)}}/></label>
 <label>Headers (JSON object)<JsonEditor value={headers} onChange={setHeaders}/></label>
 <label><input type="checkbox" checked={hasBody&&bodyAllowed} disabled={!bodyAllowed} onChange={e=>setHasBody(e.target.checked)}/> Include body</label>
 {hasBody&&bodyAllowed&&<><label><input type="checkbox" checked={raw} onChange={e=>{if(e.target.checked){setJson(JSON.stringify(data,null,2));setRaw(true)}else{try{setData(parse(json));setRaw(false);setError('')}catch{setError('Invalid JSON')}}}}/> Raw JSON / negative test</label>
 <p>OpenAPI guides editing but does not restrict response values. Use raw JSON for deliberately incompatible responses.</p>
 {raw?<JsonEditor value={json} onChange={setJson}/>:<Field key={status} schema={schema} value={data} onChange={setData}/>}</>}
 {error&&<p role="alert">{error}</p>}<div className="bar"><button disabled={disabled} onClick={()=>submit('RESPONSE')}>Send response</button><button disabled={disabled} onClick={()=>submit('CONTINUE')}>Continue</button><button disabled={disabled} onClick={()=>submit('DROP')}>Drop connection</button></div></article>;
}
createRoot(document.getElementById('root')).render(<App/>);
