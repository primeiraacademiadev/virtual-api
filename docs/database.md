# Host-scoped JSON database

Each Virtual Host owns independent in-memory collections of JSON objects. No SQL, indexes, joins, generated IDs or cross-operation transactions. Arena files are read-only; host creation clones initial fixtures unless empty is requested. Restart reloads the Arena. DATABASE_BYTES defaults to 5000000 serialized UTF-8 bytes per host (not total heap); seed and every successful write must fit. Oversized writes return 507 without modifying existing data.

## JavaScript API

The handler context exposes database.names(), database.info(), database.reset(), and database.collection(name). Collection methods: find(filter={}), findOne(filter={}), count(filter={}), insert(row), update(filter, patch), delete(filter). Reads return independent copies; insertion returns the inserted copy; update/delete return affected counts. No-op writes do not create collections. Collection names contain 1–100 ASCII word characters or hyphens. Only plain JSON objects may be rows, filters and patches. Non-finite numbers, undefined, functions, dates, cyclic values and sparse arrays are rejected. Nesting is limited to 100 levels.

Filters are AND equality on own properties, with dot-separated paths; missing is distinct from null. Object key order is immaterial; array order and JSON types matter. Empty filter matches all. Update is a shallow merge, replacing entire nested values. Operations are synchronous and atomic per engine process; concurrent sequences are not transactions. Reset via database.reset restores that database's creation baseline (empty if created empty); host reset restores Arena defaults and also invalidates in-flight contexts and scoped controls. Database-only reset retains associations, TTL and hooks.

## Management API

Base: /virtual-hosts/:id/database.
- GET base: collection names.
- GET base/@info: bytes, maxBytes, collections (name/count).
- POST base with no body: database-only reset, 204.
- GET base/:collection?filter=...: find; suffix /one returns one object or null; /count returns {count}.
- POST base/:collection: insert JSON object, 201.
- PATCH base/:collection: {filter:{...},patch:{...}}, both explicit, returns {count}.
- DELETE base/:collection?filter=...: delete matching, returns {count}.

filter is URL-encoded JSON; omitted means all. Invalid values return 400. The console offers collection discovery, capacity, JSON editor, explicit filters and confirmed database reset. Editing existing rows uses a filter and shallow patch; no implicit identity is assumed. SDK exposes corresponding methods. Database event logs contain counts and metadata, not duplicated payloads.

## Tests

tests/database.test.ts covers invalid JSON, equality semantics, capacity rollback, isolation, baseline reset, concurrent mutations and management API behavior. Browser acceptance remains issue #11.
