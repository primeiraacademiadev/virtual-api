# Hooks and fault injection

## Scope

Every hook belongs to exactly one Virtual Host. Omitted virtualHost is normalized to "default". Explicit null, empty identifiers and nonexistent hosts are rejected. There is no cross-host hook or fallback to Default Host hooks. New hosts do not inherit hooks. Arena startup hooks belong to Default Host (the only host available at startup). Reset, expiry and deletion remove the affected host's hooks; database-only reset preserves them.

GET /hooks lists all active rules unless filtered, for example ?virtualHost=default. POST /hooks registers a rule; DELETE /hooks/:id removes it. Global administration is a view, not a global execution scope. The console registers against the selected host or Default Host when in global administration.

## Selection

For each phase, consider only matching rules of the admitted host. All selectors must match (AND). Sort by descending number of distinct selector conditions plus one for an operationId constraint, then descending explicit priority (default zero), then insertion order (oldest first). Exactly one rule may execute per phase. Empty or absent selectors match all eligible requests of that host and phase.

Selectors: operationId, headers, path (alias params), query, body. Header names are case-insensitive; values are compared strictly. Path and params refer to extracted path parameters. Dot-separated paths traverse own JSON properties; missing differs from null. Object key order is immaterial, array order and types matter. Duplicate normalized conditions count once; conflicting duplicates and empty path segments are rejected.

## Actions

BEFORE is evaluated after request validation and before the handler; AFTER is evaluated following successful handler/default response generation. ERROR (400–599) and RESPONSE (200–599) replace the response; BEFORE replacement bypasses handler and AFTER. DELAY waits the specified milliseconds then continues. DROP closes the connection; AFTER DROP does not roll back committed writes. INTERCEPT suspends for interactive resolution (see #9). Hook responses can intentionally violate OpenAPI response schemas for negative tests.

Example registration:

```json
{"virtualHost":"default","phase":"BEFORE","operationId":"createItem","selectors":{"headers":{"test-uuid":"synthetic-test"},"body":{"name":"example"}},"priority":10,"remainingMatches":2,"action":{"type":"ERROR","status":503}}
```

remainingMatches is optional; if absent the rule is unlimited. Selection and occurrence consumption are synchronous and atomic in one engine process, before any async wait; the final match removes the active rule. matchedCount is exposed on active rules. Exhaustion/removal and matching are logged; retained transaction hook decisions remain available after rule removal.

## Capacity

HOOK_CAPACITY defaults to 1000 active rules across the engine, HOOK_RULE_BYTES to 64000 serialized bytes per registered rule (including metadata), and HOOK_MAX_DELAY_MS to 60000. All are configurable at startup. See [Configuration](configuration.md). These are protection limits, not injected fault settings. A delay is limited by the configured maximum, and all timers are bounded by Node's timer range.

Tests in tests/hooks.test.ts exercise host isolation, deterministic precedence, normalized selectors, capacity, concurrent occurrence consumption and BEFORE/AFTER mutation semantics. Browser acceptance belongs to #11.
