# JavaScript operation handlers

Trusted Arena modules (.js/.mjs) export a default synchronous or asynchronous function. Bind in manifest.json using operationId or uppercase METHOD /path. Duplicate bindings to the same operation and unknown operations are rejected. Modules are loaded at startup; no upload or runtime file modification API exists.

## Context

The public HandlerContext, HandlerRequest, HandlerResponse and database interfaces are exported by @virtual-api/arena-sdk. The engine consumes the same source contracts. The context includes request (method, path, params, query, headers, body), operation (OpenAPI definition), database (host-scoped API), client (virtualClient and testUuid), virtualHost, transactionId, operationId, signal (AbortSignal) and logger(event, details). Request and operation are copied. Database operations remain individually atomic. Context database and logger are revoked after completion, failure, timeout or cancellation; retained collection handles are also guarded. Already committed writes are not rolled back.

Example:

    export default async ({request, database, logger}) => {
      const item = database.collection('items').insert(request.body);
      logger('ITEM_CREATED');
      return {status: 201, headers: {'x-source': 'arena'}, body: item};
    }

## Response

Return an object with integer status 200–599, optional string-valued HTTP headers and optional JSON-compatible body (see Non-JSON responses). Invalid structure, invalid headers, forbidden framing headers, invalid JSON, bodies over HANDLER_RESPONSE_BYTES (default 1 MB) or bodies on 204/205/304 produce HTTP 500. Response structure is validated; handler output is not checked against the OpenAPI response schema. Hooks can deliberately override output for negative tests. Unexpected exceptions produce HTTP 500; engine HttpError statuses are preserved. Lifecycle logs distinguish success, error, timeout and cancellation.

## Independent time budgets

- HANDLER_TIMEOUT_MS: 30000 (30 s). Starts only when the handler starts; BEFORE/AFTER hook waits are excluded. Timeout produces 504, aborts the handler signal and revokes context access. This is engine protection, not the fault simulation mechanism.
- INTERCEPTION_TIMEOUT_MS: 300000 (5 min). Default for interactive interception; a hook can explicitly override timeoutMs. An unresolved interception returns 504.
- CONSOLE_TIMEOUT_MS: 360000 (6 min). Browser HTTP request budget, exposed with other values in GET /project and used by console fetch. SSE is not subject to this fetch timeout. Increase if a simulated call needs both BEFORE and AFTER interceptions, whose budgets are independent. The console uses this budget for API Explorer calls.
- Positive integer milliseconds, maximum Node timer value 2147483647. Node requestTimeout is an incoming-request reception limit, not a response execution limit.

Client disconnect or host reset/removal cancels active requests; host TTL remains independent. Async code can cooperate using signal. Arbitrary trusted JavaScript runs in the same process: a synchronous infinite loop cannot be interrupted by these timers, and external side effects are not reversible. No workers, sandbox, or untrusted code execution is introduced. Arena authors must avoid blocking the event loop and use only synthetic data.

## Tests

tests/handler.test.ts covers async context/CRUD, late mutation rejection, timeout, cancellation, exceptions, response validation, default interception budget and HTTP behavior with independent BEFORE interception and handler budgets.

## Non-JSON responses

Return a string body with a text Content-Type for plain text or HTML. For application/pdf or application/octet-stream, return a canonical Base64 string as body; the engine decodes it at the HTTP boundary. The same JSON-compatible representation is used in hooks and interception resolutions. To return a redirect, set status 302 and headers.Location; omit body when unnecessary. No SDK type change is required for handler bodies.
