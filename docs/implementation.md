# Virtual API developer guide

Node 24 recommended. Run npm ci --ignore-scripts, npm run build, npm test, npm start. Management and console: http://127.0.0.1:3000; simulated API: http://127.0.0.1:8080. Default Arena is a synthetic items example, not TOConline. Set ARENA_DIR to an alternative trusted directory. Docker: docker build -t virtual-api . then docker run --rm -p 127.0.0.1:3000:3000 -p 127.0.0.1:8080:8080 virtual-api.

Configuration: API_PORT, MANAGEMENT_PORT, BIND_ADDRESS, ARENA_DIR, HOST_TTL_SECONDS, LOG_BYTES, TRANSACTION_BYTES. Maximum remaining host TTL is 30 days; individual hooks default to a configurable 64 KB limit. Limits include 100 hosts, 10,000 clients, 5 MB database per host, 1 MB request, 200 active simulation requests, 100 SSE streams and interceptions, 1,000 rules by default and 10,000 statistics groups.

Arena manifest maps operation IDs to trusted ES module handler files. Handlers receive request, database, operation, client, signal and logger, and return status, headers, body. JSON collections are loaded from database/*.json. The initial runtime targets OpenAPI 3.0 JSON bodies and simple path/query/header parameters; external and circular refs, non-JSON-only request bodies and array/object parameters are rejected; advanced serialization and full schema conformance are not guaranteed. Never use real customer data or untrusted Arena code. Handler timeout is cooperative: JS can continue running if it ignores cancellation.

Management routes: GET /health, /project, /endpoints, /functions, /virtual-hosts. POST /virtual-hosts with name, ttlSeconds, empty. GET/DELETE /virtual-hosts/:id; POST /virtual-hosts/:id/reset and /extend-ttl (durationSeconds); GET/POST /virtual-hosts/:id/clients (clientId); DELETE /virtual-hosts/:id/clients/:clientId. Database routes under /virtual-hosts/:id/database/:collection support GET/POST/PATCH/DELETE; PATCH takes filter and patch. GET /hooks, POST /hooks, DELETE /hooks/:id; GET /interceptions, POST /interceptions/:id with type CONTINUE, DROP or RESPONSE. GET /logs, /transactions, /statistics and their /stream variants. Filters are JSON objects in the filter query parameter, matching dotted paths by exact value. Journal cursor via after, limit; compare runId and gap on reconnect.

Hooks match exclusively within the admitted Virtual Host (omission means Default Host), by operation and selectors; greater specificity wins, then priority, then insertion order. One rule per phase. BEFORE response short-circuits the handler. AFTER faults may hide an already committed mutation. Statistics retain aggregate counts independently of journal. SSE sends periodic snapshots or incremental journal pages.

This is a trusted-network developer tool, not a production service. The SDK exposes the management API with typed host/rule/response objects and async SSE iteration. See tests/runtime.test.ts for automation examples.

See [Application Log](application-log.md) for the structured log schema, cursor and runId protocol, retention gaps, and console history behavior.

See [Arena authoring and OpenAPI runtime](arena.md) for the manifest schema, supported contract subset, request validation and default-response precedence.

Explicit client association is mandatory when a virtual-client header is supplied. Unknown clients return 409 and retained former associations return 410; neither falls back to default. See [Virtual Hosts](virtual-hosts.md).

See [Host-scoped JSON database](database.md) for configuration, CRUD, filters, reset semantics and management API.

See [JavaScript operation handlers](handlers.md) for context, response validation and independent timeout configuration.

See [Transaction journal](transactions.md) for outcomes, retention, truncation and correlation.

See [Hooks](hooks.md) and [Configuration](configuration.md).

See [Interactive interception](interceptions.md) for exactly-once resolution, configurable pending capacity and editor semantics.

For the complete management API mapping, typed SDK and standalone Docker acceptance, see [SDK guide](sdk.md). Configuration defaults and limits are maintained in [Configuration](configuration.md).
