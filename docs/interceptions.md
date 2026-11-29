# Interactive response interception

Register an INTERCEPT hook on a Virtual Host in either BEFORE or AFTER phase. The request is paused until resolved, cancelled or timed out. BEFORE replacement skips the handler; AFTER replacement or DROP leaves committed mutations intact. CONTINUE resumes the handler (BEFORE) or sends the original response (AFTER).

## Management API

GET /interceptions returns pending interceptions, including id, transactionId, virtualHost, virtualClient, testUuid, operationId, phase, request, optional original response and expiresAt (epoch milliseconds). GET /interceptions/stream provides SSE snapshots. Both support the usual filters. POST /interceptions/:id resolves the request with one of:

- {"type":"CONTINUE"}
- {"type":"DROP"}
- {"type":"RESPONSE","status":418,"headers":{"x-test":"synthetic"},"body":{"unexpected":true}}

Successful resolution returns 204; a second or late resolution returns 404. Invalid resolution returns 400 and leaves the request pending. Status must be an integer 200–599, headers must have valid HTTP names and string values, without duplicate case-insensitive names or transport framing headers (content-length, transfer-encoding, connection). Body is optional JSON and cannot be supplied for HEAD or status 204, 205 or 304. Unknown resolution fields are rejected.

The OpenAPI response schema does not constrain an injected response: syntactically valid JSON may deliberately violate the schema, and undocumented HTTP statuses are allowed. Malformed HTTP framing or malformed JSON is not supported by this editor.

Resolution, timeout and cancellation compete synchronously for the same pending entry; the first valid terminal action removes it. The monotonic deadline is checked even if the timer callback has not yet run. Timeout returns 504, client disconnect or host reset/removal/expiry cancels the request. All release the pending slot. Already committed database changes are not rolled back.

## Configuration

INTERCEPTION_TIMEOUT_MS defaults to 300000 (5 minutes); each INTERCEPT hook may override timeoutMs. INTERCEPTION_CAPACITY defaults to 100 pending requests across the engine; excess returns 507. Console fetch timeout remains independently configurable. See [Configuration](configuration.md). Closing the management console does not cancel the simulated consumer request; another console or SDK can resolve it until its deadline.

## Console

The editor displays phase, remaining seconds, original request and response, HTTP status, JSON headers and optional body. OpenAPI examples/defaults seed the editor; object properties, arrays, enums, booleans, numbers and strings have typed controls, with JSON fallback for composite or unsupported schemas. Raw JSON mode permits intentional contract violations. Invalid JSON is reported before sending. Resolved, expired and in-flight submissions disable actions; the server remains authoritative. Browser acceptance remains #11.

Application logs and transaction hook decisions identify the resolution and reason without duplicating payloads. Use synthetic data exclusively.

## Tests

tests/interceptions.test.ts covers invalid resolution retry, exactly-once concurrent HTTP resolution, capacity, timeout, disconnect, SSE visibility, noncontract response and AFTER DROP preserving committed data.
