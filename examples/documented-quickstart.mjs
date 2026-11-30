import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {VirtualApiClient} from '@virtual-api/client-sdk';
const sdk = new VirtualApiClient('http://127.0.0.1:3000');
const host = await sdk.createHost({ttlSeconds:60});
const clientId = randomUUID(), testUuid = randomUUID();
try {
  await sdk.associate(host.id, clientId);
  await sdk.addHook({virtualHost:host.id,phase:'BEFORE',
    operationId:'listItems',remainingMatches:1,
    action:{type:'ERROR',status:503}});
  const call = () => fetch('http://127.0.0.1:8080/items',{
    headers:{'virtual-client':clientId,'test-uuid':testUuid},
    signal:AbortSignal.timeout(10000)});
  assert.equal((await call()).status,503);
  assert.equal((await call()).status,200);
  console.log(await sdk.transactions({virtualHost:host.id,testUuid}));
} finally { await sdk.removeHost(host.id); }
