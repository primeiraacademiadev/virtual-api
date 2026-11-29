# ADR 0004 — Virtual Hosts and Virtual Clients

Status: Accepted (revised in issue #4)

## Decision
Requests without a virtual-client header use the Default Host. Every supplied virtual-client must be explicitly associated with one active host, including the Default Host. Unknown clients return HTTP 409; formerly associated clients return HTTP 410 while a bounded tombstone is retained. No supplied client ever implicitly falls back to default. Explicit reassociation clears its tombstone. Multiple clients may share a host. test-uuid is correlation only.

Isolated hosts use absolute TTL; activity does not renew it. POST /virtual-hosts/:id/extend-ttl adds a positive duration atomically to the existing expiry, within the maximum remaining TTL. Default does not expire.

## Consequences
Reset recreates initial Arena data and invalidates old request database handles, preserving client associations and expiry. Expiration/removal cleans associations, host data, scoped hooks, interceptions and active requests. Bounded observability survives. Tombstones are retained for CLIENT_TOMBSTONE_TTL_SECONDS (3600 default) and bounded by CLIENT_TOMBSTONE_CAPACITY (10000 default); oldest entries are evicted first. Expired or evicted tombstones revert to 409, never default routing. Explicit detach also creates a tombstone. This is logical isolation, not authorization.
