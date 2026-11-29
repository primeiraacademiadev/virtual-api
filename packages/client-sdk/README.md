# @virtual-api/client-sdk

MIT-licensed, dependency-free ESM HTTP client for Virtual API. Node.js 22 or later. Includes JavaScript and TypeScript declarations; no engine source, TypeScript runtime loader or build step is required by consumers.

```sh
npm install @virtual-api/client-sdk@0.1.0
```

```js
import { VirtualApiClient } from '@virtual-api/client-sdk';
import { randomUUID } from 'node:crypto';

const sdk = new VirtualApiClient('http://127.0.0.1:3000');
const host = await sdk.createHost({ ttlSeconds: 60 });
const clientId = randomUUID();
try {
  await sdk.associate(host.id, clientId);
  const response = await fetch('http://127.0.0.1:8080/items', {
    headers: { 'virtual-client': clientId },
    signal: AbortSignal.timeout(10000)
  });
  console.log(response.status, await response.json());
} finally {
  await sdk.removeHost(host.id);
}
```

The example uses the synthetic example Arena. The SDK supports management operations, database CRUD, hooks, interceptions, transactions, logs, statistics, and cancellable/resumable SSE. Management HTTP errors expose status and responseText via ManagementError. Use an AbortSignal for bounded stream reads. See the [SDK guide](https://github.com/primeiraacademiadev/virtual-api/blob/main/docs/sdk.md) for details.

The SDK targets the matching Virtual API release. This package does not contain the engine or console. Use only trusted test environments and synthetic data.
