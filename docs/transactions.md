# Transaction journal

Independent in-memory circular journal of completed HTTP interactions admitted to the simulated HTTP server callback (including rejected routing and validation). Not a packet capture: malformed HTTP rejected by Node before the callback is excluded. Sequence id is assigned on completion; transactionId is a UUID assigned at entry and shared with application logs. runId identifies engine lifetime. Host expiry does not erase retained transactions.

Each entry contains id, runId, timestamp, transactionId, virtualHost, virtualClient, testUuid, operationId, request (method, path, rawPath, params, query, headers, parsed JSON body when available), response (status, headers configured on the server, body when applicable), durationMs, status, outcome, hooks (IDs) and hookDecisions (phase, action, result, status/reason and interceptionId when applicable). Rejected bodies may be unavailable; response null indicates no completed HTTP response. This is application-level data, not raw bytes or proof of remote receipt. Transport-generated headers may be absent.

Outcomes: HTTP (including deliberate hook HTTP errors), REJECTED (routing/contract/admission), HANDLER_ERROR, HANDLER_TIMEOUT, HOOK_DROP, CLIENT_DISCONNECTED, HOST_CANCELLED, INTERCEPTION_TIMEOUT, ENGINE_CANCELLED, ENGINE_ERROR. Status remains independent; null means no completed HTTP response.

## Retention

TRANSACTION_BYTES defaults to 100000000 serialized UTF-8 bytes, TRANSACTION_ENTRY_BYTES to 5000000, capped by total capacity. Effective minimum 1024 bytes. Oversized records omit whole fields in a deterministic order, with truncation.omitted and truncation.originalBytes; extreme records retain a minimal summary. Old entries are evicted FIFO only as needed. This is serialized data size, not total process memory. No disk persistence. See [Configuration](configuration.md) for sizing examples and independent HTTP body limits.

Authorization, proxy-authorization, cookie, set-cookie and x-api-key header values are redacted case-insensitively. No generic payload anonymization: use synthetic data exclusively, including URLs, identifiers and custom headers. Logs correlate by transactionId rather than duplicating request/response bodies.

## API

GET /transactions and /transactions/stream share cursor (after), runId, limit and filter semantics with application logs. Exact filters include transactionId, outcome, status (number or null in JSON filter), virtualHost, virtualClient, testUuid, operationId, request.method and request.path. GET /transactions/:transactionId returns retained detail or 404. GET /logs?transactionId=... returns correlated events. SDK provides transactions(filter, after, runId) and transaction(id). Console exposes local text search, structured filters, request/response/hook detail, truncation indicators and navigation in both directions. Browser acceptance remains #11.

Tests cover capacity, redaction, rejection, correlation and interruption causes.

For URL-encoded form requests, both request and response body values in completed transaction history are replaced with `[redacted]`. Live interception data and handler inputs remain visible in the trusted test environment; use synthetic credentials only.

## Query and redirect visibility (issue #27)

Query names are literal (including brackets), values are URL-decoded once. Repeated values are retained as arrays in handler/journal input; declared scalar query parameters reject repeated values with HTTP 400. Undeclared repeated values remain observable. The Explorer continues to submit scalar query parameters. Completed history masks known credential query keys (code, access_token, refresh_token, id_token, client_secret, password, token, signature, sig, x-amz-signature, x-amz-security-token) case-insensitively in the parsed query, raw request target and Location header query. Other parameters, HTTP challenges and ordinary redirects remain visible. Redaction is not a security boundary: opaque path segments, URL fragments, arbitrary payloads, custom headers and live interceptions are not generically anonymized. Use synthetic signed URLs and credentials exclusively. Wire responses and live handler inputs are unchanged.
