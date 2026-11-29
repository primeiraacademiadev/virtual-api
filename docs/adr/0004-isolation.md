# ADR 0004 — Virtual Hosts and Virtual Clients

Status: Accepted

## Decision
The default host shares state for requests without a registered virtual-client header. Explicit client associations route requests to isolated hosts; multiple clients may share one host. test-uuid is correlation only and does not select a host. Isolated hosts use absolute TTL; activity does not renew it. POST /virtual-hosts/:id/extend-ttl adds a positive duration to the existing expiry, within the maximum remaining TTL. The default host does not expire.

## Consequences
Reset recreates initial Arena data. Expiration/removal cleans associations, host data, hooks and interceptions; bounded observability survives. The current implementation rejects formerly associated clients with HTTP 410 while their bounded tombstone is retained (one hour, at most 10,000 entries); afterwards unknown clients use default. Explicit reassociation clears a tombstone. This is logical isolation, not authorization. The tombstone retention policy is an initial implementation choice subject to acceptance review in issue #4.
