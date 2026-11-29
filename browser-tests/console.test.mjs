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
 const selectHost=async(page,id)=>{await page.getByLabel('Context').selectOption(id);await page.waitForFunction(({id})=>{const s=document.querySelector('[data-testid="context-status"]');return s?.dataset.host===id&&s?.dataset.state===(id?'associated':'global')&&document.querySelector('select[aria-label="Context"]')?.value===id},{id});return page.getByTestId('context-status').getAttribute('data-client')};
 await Promise.all([p.goto(base),q.goto(base)]);
 await p.getByRole('option',{name:/Host A/}).waitFor({state:'attached'});await q.getByRole('option',{name:/Host B/}).waitFor({state:'attached'});
 const [clientA,clientB]=await Promise.all([selectHost(p,a.id),selectHost(q,b.id)]);
 assert.notEqual(clientA,clientB);
 const ha=await request('/virtual-hosts/'+a.id),hb=await request('/virtual-hosts/'+b.id);assert.deepEqual(ha.clients,[clientA],'Host A association');assert.deepEqual(hb.clients,[clientB],'Host B association');
 await p.getByLabel('Operation').selectOption('createItem');await p.getByLabel('Body (JSON, blank for none)').fill('{"name":"only A"}');await p.getByRole('button',{name:'Execute request'}).click();await p.getByRole('heading',{name:'HTTP 201'}).waitFor();
 assert.equal((await request('/virtual-hosts/'+a.id+'/database/items')).length,1);assert.deepEqual(await request('/virtual-hosts/'+b.id+'/database/items'),[]);assert.deepEqual(await request('/virtual-hosts/default/database/items'),[]);
 await p.getByRole('button',{name:'Statistics',exact:true}).click();await p.getByText('Requests by endpoint').waitFor();await p.getByRole('button',{name:'Logs',exact:true}).click();await p.getByText('REQUEST_FINISHED',{exact:false}).first().waitFor();
 await selectHost(p,b.id);assert.deepEqual((await request('/virtual-hosts/'+a.id)).clients,[]);assert.deepEqual(new Set((await request('/virtual-hosts/'+b.id)).clients),new Set([clientA,clientB]));
 runtime.hosts.get(b.id).expiresAt=Date.now()-1;
 await p.getByText('Selected host expired or was removed.',{exact:false}).waitFor();await q.getByText('Selected host expired or was removed.',{exact:false}).waitFor();
 await selectHost(p,'default');assert.deepEqual((await request('/virtual-hosts/default')).clients,[clientA]);
 await selectHost(p,'');await p.getByRole('heading',{name:'Virtual hosts'}).waitFor();assert.deepEqual((await request('/virtual-hosts/default')).clients,[]);
 await context.close();
 }finally{await browser.close();await runtime.close()}
});
