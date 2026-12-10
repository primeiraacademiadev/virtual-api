import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {mkdir} from 'node:fs/promises';
import {createRuntime} from '../packages/engine/src/server.ts';
test('console sessions isolate hosts, explorer writes and expiry never fall back',async()=>{
 const runtime=await createRuntime('arenas/example'),ports=await runtime.start(),base='http://127.0.0.1:'+ports.managementPort;
 let browser;
 const request=async(path,method='GET',data)=>{const r=await fetch(base+path,{method,headers:data===undefined?{}:{'content-type':'application/json'},body:data===undefined?undefined:JSON.stringify(data)});assert.ok(r.ok,await r.clone().text());return r.status===204?null:r.json()};
 try{
 browser=await chromium.launch({headless:process.env.BROWSER_HEADED!=='1',...(process.env.BROWSER_CHANNEL?{channel:process.env.BROWSER_CHANNEL}:{})});
 const a=await request('/virtual-hosts','POST',{name:'Host A',ttlSeconds:120}),b=await request('/virtual-hosts','POST',{name:'Host B',ttlSeconds:120});
 const context=await browser.newContext(),p=await context.newPage(),q=await context.newPage();
 for(const [label,page] of [['A',p],['B',q]]){
  page.setDefaultTimeout(10000);
  page.on('pageerror',e=>console.error(label,'pageerror',e.stack));
  page.on('console',msg=>{if(msg.type()==='error')console.error(label,'console',msg.text())});
  page.on('requestfailed',req=>console.error(label,'requestfailed',req.method(),req.url(),req.failure()));
  page.on('response',async res=>{if(res.request().method()!=='GET'||res.status()>=400)console.log(label,res.request().method(),new URL(res.url()).pathname,res.status(),res.status()>=400?await res.text().catch(()=> ''):'')});
 }
 const selectHost=async(page,id)=>{
  // Drive each tab in the foreground, but keep both sessions alive throughout.
  await page.bringToFront();
  const select=page.getByLabel('Virtual Host',{exact:true}),state=page.getByTestId('context-status');
  const client=await state.getAttribute('data-client');
  const previous=await state.getAttribute('data-host');
  const expectedPath='/virtual-hosts/'+encodeURIComponent(id||previous)+'/clients'+(id?'':'/'+encodeURIComponent(client));
  const response=page.waitForResponse(res=>new URL(res.url()).pathname===expectedPath&&res.request().method()===(id?'POST':'DELETE'),{timeout:10000});
  try{
   await select.selectOption({value:id});
   const res=await response;assert.equal(res.status(),204,res.status()===204?'':await res.text().catch(()=>''));
   await page.waitForFunction(({id})=>{const s=document.querySelector('[data-testid="context-status"]');return s?.dataset.host===id&&s?.dataset.state===(id?'associated':'global')&&document.querySelector('select[aria-label="Virtual Host"]')?.value===id},{id},{polling:100,timeout:10000});
   return client;
  }catch(e){
   await response.catch(()=>{});
   const diagnostic=await page.evaluate(()=>{const s=document.querySelector('[data-testid="context-status"]');return {actual:s?.dataset.host,state:s?.dataset.state,selected:document.querySelector('select[aria-label="Virtual Host"]')?.value,alerts:[...document.querySelectorAll('[role="alert"]')].map(e=>e.textContent)}}).catch(()=>({pageUnavailable:true}));
   console.error('Context failure',{expected:id,previous,client,...diagnostic,hosts:await request('/virtual-hosts')});
   await mkdir('browser-artifacts',{recursive:true});
   await page.screenshot({path:'browser-artifacts/context-failure.png',fullPage:true}).catch(()=>{});
   throw e;
  }
 };
 await Promise.all([p.goto(base),q.goto(base)]);
 await p.getByRole('option',{name:/Host A/}).waitFor({state:'attached'});await q.getByRole('option',{name:/Host B/}).waitFor({state:'attached'});
 const clientA=await selectHost(p,a.id),clientB=await selectHost(q,b.id);
 await p.bringToFront();
 assert.notEqual(clientA,clientB);
 const ha=await request('/virtual-hosts/'+a.id),hb=await request('/virtual-hosts/'+b.id);assert.deepEqual(ha.clients,[clientA],'Host A association');assert.deepEqual(hb.clients,[clientB],'Host B association');
 await p.getByLabel('Operation').selectOption('createItem');await p.getByLabel('Body (JSON, blank for none)').fill('{"name":"only A"}');await p.getByRole('button',{name:'Execute request'}).click();await p.getByRole('heading',{name:'HTTP 201'}).waitFor();
 assert.equal((await request('/virtual-hosts/'+a.id+'/database/items')).length,1);assert.deepEqual(await request('/virtual-hosts/'+b.id+'/database/items'),[]);assert.deepEqual(await request('/virtual-hosts/default/database/items'),[]);
 await p.getByRole('button',{name:'Statistics',exact:true}).click();await p.getByText('Requests by endpoint').waitFor();
 await p.getByRole('button',{name:'Transactions',exact:true}).click();await p.getByRole('heading',{name:'HTTP transactions'}).waitFor();
 const transaction=p.locator('.transaction-row').filter({hasText:'createItem'}).first();await transaction.waitFor();
 await transaction.locator('summary').first().click();await transaction.getByRole('heading',{name:/Related events/}).waitFor();await transaction.getByText('REQUEST_FINISHED',{exact:true}).waitFor();
 await p.getByLabel('HTTP status',{exact:true}).selectOption('5xx');await p.getByText('No matching transactions in local history.').waitFor();
 await p.getByLabel('HTTP status',{exact:true}).selectOption('2xx');await transaction.waitFor();
 await p.getByRole('button',{name:'Pause',exact:true}).click();await p.getByText('Transactions: Paused · Logs: Paused').waitFor();const before=await p.locator('.transaction-row').count();
 await request('/virtual-hosts/'+a.id+'/explore','POST',{clientId:clientA,operationId:'createItem',body:{name:'while paused'}});
 await p.waitForTimeout(1200);assert.equal(await p.locator('.transaction-row').count(),before);
 await p.getByRole('button',{name:'Resume',exact:true}).click();await p.waitForFunction(count=>document.querySelectorAll('.transaction-row').length>count,before);
 await p.getByRole('button',{name:'Clear filters'}).click();await p.getByRole('button',{name:'Logs',exact:true}).click();await p.getByText('REQUEST_FINISHED',{exact:true}).first().waitFor();
 const event=p.locator('.activity-event').filter({hasText:'REQUEST_FINISHED'}).first();await event.locator('summary').first().click();await event.getByRole('button',{name:'View transaction'}).click();await p.getByRole('heading',{name:'HTTP transactions'}).waitFor();await p.waitForFunction(()=>document.querySelectorAll('.transaction-row').length===1);
 await selectHost(p,b.id);await p.getByRole('heading',{name:'HTTP transactions'}).waitFor();await p.getByText('No matching transactions in local history.').waitFor();assert.deepEqual((await request('/virtual-hosts/'+a.id)).clients,[]);assert.deepEqual(new Set((await request('/virtual-hosts/'+b.id)).clients),new Set([clientA,clientB]));
 runtime.hosts.get(b.id).expiresAt=Date.now()-1;
 await p.getByText('Selected host expired or was removed.',{exact:false}).waitFor();await q.getByText('Selected host expired or was removed.',{exact:false}).waitFor();
 await selectHost(p,'default');assert.deepEqual((await request('/virtual-hosts/default')).clients,[clientA]);
 await selectHost(p,'');await p.getByRole('heading',{name:'HTTP transactions'}).waitFor();await p.getByRole('button',{name:'Hosts',exact:true}).click();await p.getByRole('heading',{name:'Virtual hosts'}).waitFor();assert.deepEqual((await request('/virtual-hosts/default')).clients,[]);
 await context.close();
 }finally{try{await browser?.close()}finally{await runtime.close()}}
});
