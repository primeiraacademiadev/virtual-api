# Changelog

All published Virtual API artifacts share a stable SemVer version. Arena versions are independent. See ADR 0009.

## [0.1.0]

Initial standalone release.

- Engine and console: trusted OpenAPI 3.0 JSON API simulation, isolated virtual hosts, TTL and client associations, host-scoped database, trusted handlers, hooks, fault injection and interactive interception.
- Observability: structured logs, transactions, statistics, SSE and polling.
- Console: host administration, contextual API Explorer and monitoring.
- Client SDK: compiled ESM management client with declarations and resumable SSE.
- Arena SDK: public manifest and handler contracts shared with the engine.
- Distribution: versioned OCI image and two MIT npm packages.
- Acceptance: engine, browser, external SDK tarball and standalone Docker tests.

Limitations: trusted test environments only, ephemeral state, restricted OpenAPI subset, no production authorization or sandbox. TOConline Arena is an independent delivery.
