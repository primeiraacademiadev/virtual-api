# Getting started — Virtual API 0.1.1

Start the published engine using the [README](../README.md) command. Verify GET /health on management port 3000 and GET /items on simulation port 8080.

Install the client in a separate directory with Node 22+:

```sh
npm init -y
npm install @virtual-api/client-sdk@0.1.1
```

Save the following as demo.mjs, then run node demo.mjs. This uses the bundled example Arena; it creates an isolated host, injects one failure, verifies recovery and cleans up only its own host.

```js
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
```

Inspect the host and transaction history in the console before cleanup if desired. TTL is absolute. Use the [SDK index](sdk.md) for more operations, [hooks](hooks.md) for fault semantics and [deployment](deployment.md) for long-lived instances. No production credentials or data.

The [executable copy](../examples/documented-quickstart.mjs) is checked against the snippet and run by CI against the built image.
