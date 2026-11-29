# Application Log

The application log is a byte-bounded, in-memory structured event journal. It is distinct from the transaction journal, which owns request/response payloads. Runtime data is not persisted.

## Record

Each record includes logId (positive sequential integer, starting at 1 per process), runId (runtime UUID), timestamp (UTC ISO 8601), level (INFO/WARN/ERROR), component and event. Correlation fields, when applicable, are virtualHost, virtualClient, testUuid, transactionId and operationId. Database events include collection, count and source (handler or management); queries, patches and row payloads are not copied into these events. Custom trusted handlers must not log secrets or real data.

Lifecycle events cover engine, hosts, client associations, request start/finish/error, handler start/finish, database operations, hook registration/matching/removal and interception lifecycle. The transaction journal has its own independent sequence named id.

## Retention and configuration

LOG_BYTES defaults to 2000000 bytes and must be a positive integer. Retention measures serialized UTF-8 record bytes, not total JavaScript heap usage. Oldest entries are evicted first. An entry larger than capacity is not retained; preceding history is cleared to preserve a contiguous retained suffix and the missing range is reported. Restart creates a new runId and resets the sequence. TRANSACTION_BYTES is independent.

## REST and SSE

GET /logs?after=0&limit=100&runId=...&filter=... returns {runId,reset,first,last,cursor,gap,missing,bytes,maxBytes,entries}. after is the last scanned cursor, not the last matching logId. limit is 1–1000. Filter is a URL-encoded JSON object with exact dotted-path matching; level, component, event, virtualHost, virtualClient, testUuid and operationId also accept direct query parameters. Filters combine with AND. GET /logs/info provides current retention metadata and one retained entry when available.

Use the returned cursor and runId on the next poll. first and last describe the unfiltered retained start and latest allocated sequence; an empty journal has first=last+1. gap is true if records were lost before the requested cursor could consume them; missing contains inclusive from/to IDs or null. Filtering never creates a gap. reset is true when the supplied runId differs or after is beyond the latest allocated ID; the server restarts scanning at zero.

GET /logs/stream accepts the same parameters. SSE data frames carry the same page format, emitted every 500 ms. The event ID is runId:cursor; automatic browser reconnection sends Last-Event-ID, taking precedence over initial query cursor. Consumers compare runId and discard prior history on restart.

## Console

Logs and transactions use shared history merging for polling and SSE. Polling advances cursor and sends runId, avoids overlapping requests and refreshes every second. SSE reconnects using event IDs. Local history has a configurable 1–10000 entry limit; local text search and server JSON filters are separate. Missing ranges appear as explicit markers; a restart clears prior history and shows a restart marker. Local retention can evict markers along with records. Changing context, filter, transport or depth resets the local history and reloads from retained server history.

## Verification

Unit tests cover sequence independence, byte eviction, filtered pagination, run changes, console history merging and database metadata. HTTP tests verify correlated handler events, polling restart and SSE resume. Browser rendering remains part of the console acceptance in issue #11.
