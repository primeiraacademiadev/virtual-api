# Virtual API

API virtualization for automated testing. Virtual API simulates external HTTP APIs from trusted OpenAPI contracts, synthetic fixtures and JavaScript handlers, independently of Virtual Inbox.

## Architecture

- **Engine** — OpenAPI routing, isolated virtual hosts, in-memory databases, hooks, fault injection, interception and observability.
- **Console** — React interface using the management API.
- **SDK** — TypeScript client for automated test orchestration.
- **Arena** — independently maintained provider contract, fixtures, handlers and defaults. The example Arena is supplied; TOConline is a separate delivery.

The simulated API and management API use separate listeners. State is ephemeral; restarting restores the initial Arena data. Only requests without a virtual-client header use the shared default host implicitly; supplied clients require explicit association. This is a trusted test environment, not an authorization boundary or a production service. Use synthetic data only.

## Quick start

Requires Node.js 24 (recommended) and npm.

```sh
npm ci --ignore-scripts
npm run typecheck
npm test
npm run build
npm start
```

Console and management API: http://127.0.0.1:3000  
Simulated API: http://127.0.0.1:8080

```sh
curl http://127.0.0.1:8080/items
docker build -t virtual-api .
docker run --rm -p 127.0.0.1:3000:3000 -p 127.0.0.1:8080:8080 virtual-api
```

Set ARENA_DIR to select a different trusted Arena. Do not expose either listener to untrusted networks.

## Documentation

- [Release procedure](docs/release.md)
- [Configuration reference](docs/configuration.md)

- [SDK and standalone acceptance](docs/sdk.md)
- [Developer guide](docs/implementation.md)
- [Application Log](docs/application-log.md)
- [Arena authoring and OpenAPI runtime](docs/arena.md)
- [Architecture decisions](docs/adr/README.md)
- [Licensing policy](docs/adr/0008-licensing.md)

## Licensing

Engine and console are proprietary. The SDK is MIT-licensed. Arenas are licensed individually; absent an explicit Arena license, no redistribution or other license is granted beyond applicable law. See component notices and the licensing ADR. Third-party dependencies retain their own licenses.

Explicit client association is mandatory when a virtual-client header is supplied. Unknown clients return 409 and retained former associations return 410; neither falls back to default. See [Virtual Hosts](docs/virtual-hosts.md).

See [Host-scoped JSON database](docs/database.md) for configuration, CRUD, filters, reset semantics and management API.

See [JavaScript operation handlers](docs/handlers.md) for context, response validation and independent timeout configuration.

See [Transaction journal](docs/transactions.md) for outcomes, retention, truncation and correlation.

See [Hooks and fault injection](docs/hooks.md) for host isolation, selectors, precedence and limits.

See [Interactive interception](docs/interceptions.md) for manual response control and negative testing.

See [Statistics and monitoring](docs/statistics.md) for aggregate counters, filtering and cardinality limits.

See [Console](docs/console.md) for host contexts, API Explorer and browser tests.
