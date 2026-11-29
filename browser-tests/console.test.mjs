import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createRuntime} from '../packages/engine/src/server.ts';
test('console sessions isolate hosts, explorer writes and expiry never fall back',async()=>{
 const runtime=await createRuntime('arenas/example'),ports=await runtime.start(),base='http://127.0.0.1:'+ports.managementPort;
 const browser=await chromium.launch({headless:true});
 const request=async(path,method='GET',data)=>{const r=await fetch(base+path,{method,headers:data===undefined?{}:{'content-type':'application/json'},body:data===undefined?undefined:JSON.stringify(data)});assert.ok(r.ok,await r.clone().text());return r.status===204?null:r.json()};
 try{
 const a=await request('/virtual-hosts','POST',{name:'Host A',ttlSeconds:120}),b=await request('/virtual-hosts','POST',{name:'Host B',ttlSeconds:120});
 const context=await browser.newContext(),p=await context.newPage(),q=await context.newPage();
 await Promise.all([p.goto(base),q.goto(base)]);
 await p.getByRole('option',{name:/Host A/}).waitFor({state:'attached'});await q.getByRole('option',{name:/Host B/}).waitFor({state:'attached'});
 await Promise.all([p.getByLabel('Context').selectOption(a.id),q.getByLabel('Context').selectOption(b.id)]);
 await Promise.all([p.getByText('Console client associated',{exact:false}).waitFor(),q.getByText('Console client associated',{exact:false}).waitFor()]);
 const ha=await request('/virtual-hosts/'+a.id),hb=await request('/virtual-hosts/'+b.id);assert.equal(ha.clients.length,1);assert.equal(hb.clients.length,1);assert.notEqual(ha.clients[0],hb.clients[0]);
 await p.getByLabel('Operation').selectOption('createItem');await p.getByLabel('Body (JSON, blank for none)').fill('{"name":"only A"}');await p.getByRole('button',{name:'Execute request'}).click();await p.getByRole('heading',{name:'HTTP 201'}).waitFor();
 assert.equal((await request('/virtual-hosts/'+a.id+'/database/items')).length,1);assert.deepEqual(await request('/virtual-hosts/'+b.id+'/database/items'),[]);assert.deepEqual(await request('/virtual-hosts/default/database/items'),[]);
 await p.getByRole('button',{name:'Statistics',exact:true}).click();await p.getByText('Requests by endpoint').waitFor();await p.getByRole('button',{name:'Logs',exact:true}).click();await p.getByText('REQUEST_FINISHED',{exact:false}).first().waitFor();
 await p.getByLabel('Context').selectOption(b.id);await p.getByText('Console client associated',{exact:false}).waitFor();assert.deepEqual((await request('/virtual-hosts/'+a.id)).clients,[]);
 runtime.hosts.get(b.id).expiresAt=Date.now()-1;
 await p.getByText('Selected host expired or was removed.',{exact:false}).waitFor();await q.getByText('Selected host expired or was removed.',{exact:false}).waitFor();
 await p.getByLabel('Context').selectOption('default');await p.getByText('Console client associated',{exact:false}).waitFor();
 await p.getByLabel('Context').selectOption('');await p.getByRole('heading',{name:'Virtual hosts'}).waitFor();assert.deepEqual((await request('/virtual-hosts/default')).clients,[]);
 await context.close();
 }finally{await browser.close();await runtime.close()}
});
