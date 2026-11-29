# ADR 0007 — Supported OpenAPI subset

Status: Accepted

## Decision
Initial support targets OpenAPI 3.0.x with JSON request/response content, standard HTTP methods, literal path segments and whole-segment path parameters, and simple scalar path/query/header parameters. Use AJV for schema validation. Internal non-circular references are supported; external and circular references, cookie parameters, array/object parameter serialization and non-JSON-only request bodies are outside the initial subset. OpenAPI 3.1 and Swagger 2.0 are not supported. Advanced serialization, multipart, binary streams and full schema-driven example generation are not promised.

## Consequences
Unsupported contracts should fail explicitly rather than silently misrepresenting provider behavior. Runtime conformance and negative tests are tracked under issue #3. Deliberately invalid simulated responses remain available for consumer negative testing.

## Structured JSON media types (issue #24)

The supported JSON subset includes concrete `application/*+json` media types (for example `application/vnd.api+json` and `application/problem+json`), not wildcard declarations. Request matching ignores case and parameters such as charset, and validates the schema of the declared matching representation. Unsupported request representations return 415; malformed supported JSON returns 400. Default generation and the Explorer prefer `application/json` when declared, otherwise the first declared JSON representation. Handler and hook explicit response Content-Type headers remain authoritative; without one, the response status selects the declared representation. Response schemas are not enforced on handlers/hooks to preserve negative testing. Accept negotiation is not implemented. Management API remains JSON. Non-JSON transport is addressed separately.

## URL-encoded request forms (issue #25)

`application/x-www-form-urlencoded` is supported for requests only. UTF-8 percent decoding and plus-as-space are applied, then the declared schema validates the flat object; AJV scalar coercion is enabled for forms, not JSON. Duplicate or empty field names, malformed encoding and prototype-sensitive keys are rejected with 400. Nested objects, array/repeated fields and custom encoding styles are outside this subset. The existing body byte limit applies. Explorer accepts a JSON object of scalar values and serializes it to form encoding when selected by the Content-Type header or default representation. The transaction journal redacts both request and response bodies for form requests to avoid retaining credentials or tokens. Live interceptions and handlers still see synthetic values; custom handler logging must not emit secrets. No real credentials may be used. Responses remain JSON until #26.

## Non-JSON responses (issue #26)

Concrete text/* responses use UTF-8 strings. `application/pdf` and `application/octet-stream` use canonical padded Base64 strings in handlers, hooks, interceptions and OpenAPI examples; the HTTP transport emits decoded bytes. A binary default requires an explicit non-empty Base64 example or handler; no arbitrary PDF is fabricated. Other binary types remain unsupported. Default generation uses explicitly supplied scalar header examples/defaults, including Location for redirects. Redirects are not followed by the Explorer. The transport enforces the configured response byte limit; existing JSON representation limits remain in effect. The Explorer returns bodyBase64 for binary previews and never renders HTML. Response media selection is deterministic, not Accept negotiation. Intentional negative JSON responses remain possible; malformed Base64 or non-string text is rejected at transport.

Simulation responses carry enforced CSP sandbox and nosniff headers, including raw HTML: the body remains byte-faithful for clients, but active browser content is disabled. These two security headers cannot be overridden by Arena responses. The management console is served separately from an in-memory allowlist of built assets, not from request-derived filesystem paths.
