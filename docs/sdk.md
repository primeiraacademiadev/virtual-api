# Management SDK and standalone acceptance

The MIT-licensed TypeScript SDK uses the public management API. The SDK is prepared as a public ESM npm package with compiled JavaScript and TypeScript declarations. Until registry publication, build and pack it locally with npm pack --workspace @virtual-api/client-sdk and install the resulting tarball. After publication use npm install @virtual-api/client-sdk@0.1.0. No engine imports or TypeScript runtime loader are needed by consumers. The engine and console retain their separate licensing.

## Start

From repository root:

```sh
npm ci --ignore-scripts
npm run typecheck
npm test
npm run build
npm start
```

Alternatively:

```sh
docker build -t virtual-api .
docker run --rm -p 127.0.0.1:3000:3000 -p 127.0.0.1:8080:8080 virtual-api
```

Use a second terminal:

```sh
node --experimental-strip-types examples/standalone-acceptance.ts
```

This runs two isolated scenarios against an independently running engine, injects a failure, validates HTTP, journals and statistics, and removes both hosts in finally blocks. MANAGEMENT_URL and SIMULATION_URL override the default listener URLs. Run against the supplied synthetic example Arena.

For a custom trusted Arena, mount its directory read-only and select it via ARENA_DIR. For instance on a POSIX shell:

```sh
docker run --rm -p 127.0.0.1:3000:3000 -p 127.0.0.1:8080:8080 -v "$PWD/my-arena:/arena:ro" -e ARENA_DIR=/arena virtual-api
```

See [Arena authoring](arena.md) and [configuration](configuration.md). Neither listener should be exposed to untrusted networks. Use synthetic data only.

## API coverage

All paths below are on the management listener. JSON requests use Content-Type application/json. Successful 204 responses return undefined; non-2xx responses throw ManagementError with status and responseText. The generic request method accepts an optional AbortSignal. Simulated business HTTP calls normally go directly to the simulation listener, with virtual-client and optionally test-uuid headers.

| SDK methods | Public REST API |
| --- | --- |
| health, project | GET /health, /project |
| endpoints, functions | GET /endpoints, /functions |
| hosts, createHost | GET/POST /virtual-hosts |
| getHost, removeHost | GET/DELETE /virtual-hosts/:id |
| resetHost, extendTTL | POST /virtual-hosts/:id/reset, /extend-ttl |
| clients, associate, detach | GET/POST /virtual-hosts/:id/clients; DELETE /virtual-hosts/:id/clients/:clientId |
| explore | POST /virtual-hosts/:id/explore |
| collections, resetDatabase | GET/POST /virtual-hosts/:id/database |
| databaseInfo | GET /virtual-hosts/:id/database/@info |
| find, insert, update, delete | GET/POST/PATCH/DELETE /virtual-hosts/:id/database/:collection |
| findOne, count | GET /virtual-hosts/:id/database/:collection/one or /count |
| hooks, addHook, removeHook | GET/POST /hooks; DELETE /hooks/:id |
| interceptions, resolve | GET /interceptions; POST /interceptions/:id |
| logs, transactions, statistics | GET /logs, /transactions, /statistics |
| transaction | GET /transactions/:transactionId |
| events | GET /logs/stream, /transactions/stream, /statistics/stream, /interceptions/stream |

The low-level request method can also access /logs/info. Payload schemas and rules are documented in the linked domain guides. SDK types describe the wire representation, not runtime validation of arbitrary application data.

## Isolation and teardown

Create one host per independent test, assign a unique virtual-client and use test-uuid for correlation. TTL is absolute, not renewed by traffic; extendTTL adds duration to the existing expiry. Use finally to delete the host, even when assertions fail. Host deletion removes database, associations, hooks and active interceptions; logs, transactions and statistics remain subject to their independent retention. Host reset restores Arena seeds and clears hooks/interceptions while retaining client associations and expiry. Database reset restores that database's initial baseline, not necessarily Arena seeds, and leaves hooks and associations intact. No state survives engine restart.

See [Virtual Hosts](virtual-hosts.md), [Database](database.md), [Hooks](hooks.md), and [Interceptions](interceptions.md).

## Polling and SSE

Polling journals returns a page with cursor, runId, reset, gap, missing and entries. Pass cursor and runId into the next logs or transactions call. The optional fourth argument sets page size (1–1000). Do not infer gaps from filtered sequence numbers. Transaction records may omit payload fields when truncated.

```ts
const page=await sdk.logs({virtualHost:host.id});
const controller=new AbortController();
try {
 for await (const update of sdk.events('logs',{virtualHost:host.id},{
  after:page.cursor,runId:page.runId,reconnect:true,signal:controller.signal
 })) {
  if(update.reset) console.log('Engine restarted; discard previous history');
  if(update.gap) console.log('Retention gap',update.missing);
  for(const entry of update.entries) console.log(entry.event);
  if(update.entries.some(e=>e.event==='REQUEST_FINISHED')) break;
 }
} finally { controller.abort(); }
```

Automatic reconnection is opt-in; retry delay defaults to 500 ms. Journal streams resume from the last delivered cursor and runId. Snapshot streams replace the previous snapshot; do not sum them. Client errors (4xx) are not retried. AbortSignal cancels outstanding reads and retry delays; use a timeout or abort from the caller to bound waiting. Breaking iteration closes the reader. Existing positional events(resource,filter,after,signal) calls remain supported. Statistics filtered by host/client/test can be partial after cardinality overflow; check exact.

See [Application Log](application-log.md), [Transactions](transactions.md), [Statistics](statistics.md), and [Console](console.md).

## Acceptance

CI runs engine tests, TypeScript checks, the React build, Docker build and external-process acceptance against the running image, plus browser acceptance on Ubuntu 24.04. Tests/sdk.test.ts covers parallel hosts, cleanup after deliberate test failure, typed SDK operations, cursor resumption and SSE reconnect/cancellation. The external example requires only Node and the SDK, not an in-process engine.
