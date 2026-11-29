# Statistics and monitoring

Statistics are cumulative in memory from engine startup and independent of the application log and transaction journal. No time series or persistent metrics store. Every simulated HTTP request reaching the server callback is counted, including admission/routing/contract rejections. Malformed requests rejected by Node before the callback are outside this scope.

## Counters

Requests = pending + completed. Completed includes HTTP responses and transport drops. Statuses count completed HTTP responses by numeric status; drops count completed requests without an HTTP response. Outcomes use the transaction journal classifications. Latency measures elapsed server processing time including hooks and interception waits, for all completed requests, including drops. minMs, averageMs and maxMs are null until a request completes; totalMs is the sum. An individual request is finalized at most once.

## Dimensions and cardinality

Each detailed group is keyed by virtualHost, virtualClient, testUuid and operationId; missing values are null. STATISTICS_GROUP_CAPACITY defaults to 10000 and is configurable at startup. Existing groups continue to accumulate once full; new combinations contribute to overflowTotals instead of creating new groups. No automatic eviction or host-expiry reset. Global totals and endpoint totals remain exact because they are maintained separately. Endpoint cardinality is bounded by the loaded Arena plus the unmatched/null bucket. With overflow, filters on host/client/test may produce partial totals: exact=false is a conservative warning, not an estimate. Global and operationId-only totals remain exact. overflow and overflowTotals describe the engine-wide lost dimensional detail even when filtering.

## API

GET /statistics and GET /statistics/stream return the same full snapshot structure with runId, counters, exact, overflow, overflowTotals, maxGroups, retainedGroups, groups and endpoints. Filter by virtualHost, virtualClient, testUuid or operationId using query parameters or the JSON filter parameter (supports null). Other filter dimensions are rejected. SSE sends complete snapshots, not deltas; replace the previous snapshot on every message including after reconnect or engine restart. Polling uses the same snapshot semantics. No cursor is required. runId changes on restart.

The console displays counts, pending/completed, transport drops, status classes, outcome distribution, endpoint bars and latency minimum/mean/maximum. Partial filtered results are visibly flagged. Browser verification remains #11.

## Tests

tests/statistics.test.ts verifies cardinality overflow, exact global and endpoint totals, duplicate completion protection, rejection accounting, latency and polling/SSE equivalence after reconnect.

See [Configuration](configuration.md) and [Transaction journal](transactions.md).
