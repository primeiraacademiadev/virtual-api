# Create an independent Arena

An Arena is a directory of trusted OpenAPI 3.0.x, JSON fixtures and optional compiled ESM handlers. It has its own version and licensing decision. The engine is not a library dependency.

## Minimal project

Create arena/openapi.yaml:

```yaml
openapi: 3.0.3
info:
  title: Example inventory
  version: 0.1.0
paths:
  /items:
    get:
      operationId: listItems
      responses:
        '200':
          description: Items
          content:
            application/json:
              schema:
                type: array
                items:
                  type: object
```

Create arena/manifest.json:

```json
{"name":"Inventory","version":"0.1.0","openapi":"openapi.yaml","database":"database","bindings":{"listItems":"functions/list.mjs"}}
```

Create arena/database/items.json containing [] and arena/functions/list.mjs containing:

```js
export default ({database}) => ({
  status:200,body:database.collection('items').find()
});
```

Run from the project root (POSIX shell):

```sh
docker run --rm -p 127.0.0.1:3000:3000 -p 127.0.0.1:8080:8080 \
  -v "$PWD/arena:/arena:ro" -e ARENA_DIR=/arena ghcr.io/primeiraacademiadev/virtual-api:0.1.1@sha256:7c762b9711b37f8cb01f84e645b704d4d774cc4b4af87127fb22b30383e6ac75
```

GET /items returns the host's array. Use management port 3000 for inspection and edits. Invalid contracts fail at startup; see [supported subset](arena.md).

## TypeScript and distribution

Use Node 24 for development, install TypeScript and @virtual-api/arena-sdk@0.1.1 as dev dependencies. For .mts sources, compile with tsc --target ES2023 --module NodeNext --rootDir src --outDir arena/functions. Import Handler using import type, so no SDK runtime dependency is emitted. See [handler guide](handlers.md).

Build a derived image after compiling:

```dockerfile
FROM ghcr.io/primeiraacademiadev/virtual-api:0.1.1@sha256:7c762b9711b37f8cb01f84e645b704d4d774cc4b4af87127fb22b30383e6ac75
COPY arena/ /arena/
ENV ARENA_DIR=/arena
USER node
```

Use docker build -t inventory-arena:0.1.0 . and test the image from a separate process using the published Client SDK. Pin the engine digest; version and publish the Arena independently. Do not redistribute proprietary components without appropriate rights.

Instance-specific JSON is supplied through mounts or management CRUD, not provider code. See [deployment](deployment.md). The [TOConline Arena](https://github.com/primeiraacademiadev/tocoline-arena) demonstrates an independent project with OAuth, fiscal state and binary responses.
