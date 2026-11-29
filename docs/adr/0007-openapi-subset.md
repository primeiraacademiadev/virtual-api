# ADR 0007 — Supported OpenAPI subset

Status: Accepted

## Decision
Initial support targets OpenAPI 3.0.x with JSON request/response content, standard HTTP methods, literal path segments and whole-segment path parameters, and simple scalar path/query/header parameters. Use AJV for schema validation. Internal non-circular references are supported; external and circular references, cookie parameters, array/object parameter serialization and non-JSON-only request bodies are outside the initial subset. OpenAPI 3.1 and Swagger 2.0 are not supported. Advanced serialization, multipart, binary streams and full schema-driven example generation are not promised.

## Consequences
Unsupported contracts should fail explicitly rather than silently misrepresenting provider behavior. Runtime conformance and negative tests are tracked under issue #3. Deliberately invalid simulated responses remain available for consumer negative testing.
