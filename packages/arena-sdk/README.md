# @virtual-api/arena-sdk

Public MIT-licensed TypeScript contracts for trusted Virtual API Arena authors. No engine dependency. Node 22+ and ESM. Install the published package:

```sh
npm install @virtual-api/arena-sdk@0.1.1
```

Write a handler in TypeScript:

```ts
import type { Handler } from '@virtual-api/arena-sdk';

const create: Handler = ({request,database,logger}) => {
  const body = request.body;
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return {status:400,body:{error:'Expected an object'}};
  }
  const item = database.collection('items').insert(body);
  logger('ITEM_CREATED');
  return {status:201,body:item};
};
export default create;
```

Compile to JavaScript ESM (for example tsc --target ES2023 --module NodeNext --outDir functions src/create.mts). Bind the resulting functions/create.mjs in manifest.json:

```json
{"name":"Example","version":"0.1.0","openapi":"openapi.yaml","bindings":{"createItem":"functions/create.mjs"}}
```

Use import type for a purely compile-time dependency: emitted JavaScript needs no SDK at runtime. Optional defineHandler and defineArena identity helpers are available; if used at runtime, install the SDK alongside the Arena in the derived image. defineArena does not write files or validate the manifest; serialize the returned object yourself. The engine validates the manifest at startup.

The request body is JSON; narrow it to the Arena's schema before using it. Path and query parameters are HTTP strings (repeated query values can be arrays), headers are normalized by Node. Database methods are synchronous, host scoped and individually atomic. No context access after completion/cancellation. Handler response JSON is structurally validated at runtime; contract-specific response schema conformance remains the Arena author's responsibility.

See the [Arena guide](https://github.com/primeiraacademiadev/virtual-api/blob/main/docs/arena.md) and [handler guide](https://github.com/primeiraacademiadev/virtual-api/blob/main/docs/handlers.md). Trusted code only; no production authorization, sandbox or real fiscal issuance.
