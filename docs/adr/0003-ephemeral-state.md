# ADR 0003 — Ephemeral runtime

Status: Accepted

## Decision
All mutable simulation state, hooks, associations, statistics and journals reside in memory. Restart recreates initial state from read-only Arena fixtures. No persistent runtime database is required. Resource limits protect the test process; journal retention is separate from statistical aggregation.

## Initial limits
Log: 2 MB configurable; transactions: 5 MB configurable; database: 5 MB per host; 100 hosts including default; 10,000 clients; 200 active simulation requests; 1 MB request body; 100 pending interceptions; 100 SSE streams; 1,000 hooks of at most 64 KB each; 10,000 statistics groups. Default host TTL for newly created isolated hosts: 3,600 seconds configurable; maximum remaining TTL: 30 days. These are implementation limits, not a guarantee of total process memory.

## Extension: optional scenario dumps

The ephemeral default remains unchanged. An Arena may declare persistent collections and an operator may enable manual or periodic full dumps of the Default Host. The other runtime structures and isolated hosts remain ephemeral. See [persistence](../persistence.md).

## Consequences
Runtime changes are disposable; tests must not assume durability. Limits and retention behavior are documented and testable.
