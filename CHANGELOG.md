# Changelog

All published Virtual API artifacts share a stable SemVer version. Arena versions are independent. See ADR 0009.

## [0.2.1]

- Improve console Virtual Host navigation with an explicit All hosts scope and compact client details.
- Introduce correlated HTTP transaction and chronological event views with progressive details, local filters, bounded history, pause/resume and SSE/polling fallback.
- Preserve history gap and engine restart notices independently of retained records.
- Add activity model and browser acceptance coverage (#38).

Compatibility: no changes to simulation API contracts, SDK interfaces, persistence format or host association semantics. Existing persistent scenario dumps remain compatible; runtime logs and transactions remain ephemeral.

## [0.2.0]

- Add optional manual and periodic full scenario dumps for the Default Host with Arena-declared collections, consistent capture, atomic file publication and configurable retention.
- Restore and validate the selected dump before admitting simulation requests; expose readiness separately from liveness.
- Keep isolated hosts, authentication/session collections and runtime controls ephemeral according to Arena configuration.
- Extend the Arena manifest SDK with persistence declaration and validator.
- Add persistence management status, save, list and download endpoints. No per-request durability; changes after the last successful dump can be lost.

Compatibility: ephemeral remains the default. Persistent-host resets are refused; missing or invalid saved state fails closed unless initialization is explicitly authorized for a new scenario.

## [0.1.1]

- Support structured JSON media types, including JSON:API and problem details, with representation-specific request validation (#24).
- Support URL-encoded scalar request forms and Explorer encoding (#25).
- Support text/HTML, binary PDF and octet-stream responses, redirects and binary Explorer previews (#26).
- Preserve repeated query values and redact known credential query fields in retained history (#27).
- Harden simulation response headers, separate management JSON serialization, allowlist console assets, run the container as non-root, and restrict build inputs and CI installation.
- Resolve SonarCloud security and reliability findings.

Compatibility notes: explicit response security headers are enforced; repeated declared scalar query parameters are rejected. Form history bodies are redacted. Binary response bodies use canonical Base64 in the SDK and decoded bytes on the wire. No Accept negotiation or arbitrary form nesting. Trusted synthetic-data testing only.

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
