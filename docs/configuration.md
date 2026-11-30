# Configuration reference

All values are read at engine startup from environment variables. Numeric settings are positive safe integers; byte units are decimal (1 MB = 1000000 bytes). Restart to change configuration. State and journals are ephemeral.

| Variable | Default | Meaning |
| --- | ---: | --- |
| ARENA_DIR | arenas/example | Trusted Arena directory |
| BIND_ADDRESS | 127.0.0.1 | Listener address (container may override) |
| API_PORT | 8080 | Simulated HTTP listener |
| MANAGEMENT_PORT | 3000 | Management and console listener |
| LOG_BYTES | 2000000 | Application log serialized retention budget |
| TRANSACTION_BYTES | 100000000 | Global transaction journal serialized retention budget |
| TRANSACTION_ENTRY_BYTES | 5000000 | Maximum serialized transaction entry, capped by total journal capacity |
| REQUEST_BODY_BYTES | 1000000 | Incoming body byte limit, both simulated and management APIs; HTTP 413 on excess |
| HANDLER_RESPONSE_BYTES | 1000000 | Serialized handler body limit (JSON-compatible representation); HTTP 500 on excess |
| DATABASE_BYTES | 5000000 | Serialized database capacity per Virtual Host; HTTP 507 on excess |
| HOST_TTL_SECONDS | 3600 | Default absolute TTL for non-default hosts; max 30 days remaining |
| CLIENT_TOMBSTONE_TTL_SECONDS | 3600 | Retention of former client associations |
| CLIENT_TOMBSTONE_CAPACITY | 10000 | Maximum retained former associations |
| HANDLER_TIMEOUT_MS | 30000 | Handler protection timeout |
| INTERCEPTION_TIMEOUT_MS | 300000 | Default interactive interception timeout |
| INTERCEPTION_CAPACITY | 100 | Maximum pending interactive interceptions across the engine |
| STATISTICS_GROUP_CAPACITY | 10000 | Maximum retained dimensional statistics groups |
| CONSOLE_TIMEOUT_MS | 360000 | Console HTTP fetch timeout |
| HOOK_CAPACITY | 1000 | Maximum active hooks across the engine |
| HOOK_RULE_BYTES | 64000 | Maximum serialized registered hook size |
| HOOK_MAX_DELAY_MS | 60000 | Maximum injected delay per hook (milliseconds) |

Timeout milliseconds must not exceed 2147483647. Transaction entry effective capacity must be at least 1024 bytes. Per-hook interception timeout overrides the default; independent BEFORE and AFTER waits can require a longer console timeout. The HTTP server request reception timeout is currently fixed at 30 seconds; it does not cap handler or interception execution.

## Sizing the transaction journal

Approximate retention at default 100 MB: 100000 entries at 1 kB average; 10000 at 10 kB; 1000 at 100 kB; 100 at 1 MB. Actual counts depend on metadata and serialized content. Oldest entries are evicted FIFO. Individual oversized entries omit fields with explicit truncation metadata, rather than changing the actual HTTP response.

Journal budgets measure serialized UTF-8 bytes, not actual heap or process RSS. Allow additional memory for JS objects, copies, concurrent requests, database seeds, SSE buffers and console history. The journal is global, not per host; database limits are per host.

Example for larger JSON documents:

```sh
TRANSACTION_BYTES=200000000 TRANSACTION_ENTRY_BYTES=12000000 REQUEST_BODY_BYTES=5000000 HANDLER_RESPONSE_BYTES=5000000 npm start
```

Docker example (trusted local listeners only):

```sh
docker run --rm -p 127.0.0.1:3000:3000 -p 127.0.0.1:8080:8080 -e TRANSACTION_BYTES=200000000 -e TRANSACTION_ENTRY_BYTES=12000000 -e REQUEST_BODY_BYTES=5000000 -e HANDLER_RESPONSE_BYTES=5000000 virtual-api
```

Request and handler response limits protect execution; journal limits protect retention. They are independent. Handler validation and wire representation limits are distinct: text and decoded binary output also pass through transport byte checks. Deliberate JSON hook overrides and JSON OpenAPI defaults are not subject to handler validation. To retain full 5 MB requests and 5 MB responses together, allocate more than 10 MB per journal entry for metadata. Use synthetic data only.

See [Deployment](deployment.md) for mounting and Kubernetes operating guidance.

See [Transaction journal](transactions.md), [Application Log](application-log.md), [Virtual Hosts](virtual-hosts.md), [Database](database.md), and [Handlers](handlers.md).
