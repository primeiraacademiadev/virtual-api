# Virtual Hosts and Virtual Clients

## Routing

Without a virtual-client header, requests use Default Host. A supplied header must identify one explicitly associated client; an unknown client returns 409 Conflict, and a former association with a retained tombstone returns 410 Gone. Empty, malformed or overlong identifiers return 400. There is no implicit fallback. test-uuid is correlation only.

The Default Host can have explicit associations and does not expire. Multiple clients can share one host. A client can belong to only one host at a time; associating it with another host atomically moves the association. Detach creates a tombstone; explicit reassociation clears it. When a tombstone expires or is evicted, routing returns 409 instead of 410.

## Management API

- GET /virtual-hosts: list hosts, expiry and associated clients.
- POST /virtual-hosts: create with optional name, ttlSeconds and empty (default false; seed is a deep copy of initial Arena collections).
- GET /virtual-hosts/:id: inspect a host.
- DELETE /virtual-hosts/:id: remove an isolated host.
- POST /virtual-hosts/:id/reset: restore initial Arena state, preserving expiry and associations.
- POST /virtual-hosts/:id/extend-ttl: body { "durationSeconds": 60 }; return updated host including expiresAt (Unix epoch milliseconds). Adds to existing expiry, not current time. Expired hosts return 404 and cannot be revived.
- GET /virtual-hosts/:id/clients: list clients.
- POST /virtual-hosts/:id/clients: body { "clientId": "synthetic-test" }; associate or move.
- DELETE /virtual-hosts/:id/clients/:clientId: detach.

## TTL and cleanup

HOST_TTL_SECONDS defaults to 3600. TTL is absolute and activity never renews it; maximum remaining TTL is 30 days. Default Host has no TTL. The engine sweeps expired hosts every 250 ms and checks expiry synchronously at routing and management boundaries. Association and expiry mutations are synchronous within one engine process. Requests retain their selected host and database generation; reset/removal/expiry cancels active requests, drops pending interceptions, removes scoped hooks, and invalidates stale handler database handles. Reassociation affects subsequent requests, not already admitted ones. Already committed operations are not rolled back. Bounded logs, transactions and statistics remain available.

CLIENT_TOMBSTONE_TTL_SECONDS defaults to 3600 and CLIENT_TOMBSTONE_CAPACITY to 10000; both are positive integers. Oldest tombstones are evicted when capacity is exceeded. History is in memory and lost on restart. After restart clients must explicitly register again.

Limits: 100 hosts including Default, 10000 active client associations, client IDs up to 256 characters. These are logical isolation mechanisms for a trusted testing environment, not authentication or authorization. The console explicitly associates its unique client with the selected context; browser lifecycle acceptance belongs to issue #11.

## Verification

tests/hosts.test.ts tests routing, explicit default association, detach/reassociation, bounded tombstones, independent seeds, reset invalidation, concurrent HTTP calls, cumulative TTL extension, and expiry cleanup of interceptions and hooks.

## Hook scope

Hooks are exclusive to their registered host. Omission means Default Host, not all hosts. New hosts do not inherit hooks. See [Hooks](hooks.md).
