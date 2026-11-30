# Arena authoring and OpenAPI runtime

An Arena is a trusted, independently maintained directory. Set ARENA_DIR to its path. A contract-only directory may contain just openapi.yaml (JSON or YAML syntax); name and version are derived from OpenAPI info. Otherwise manifest.json is mandatory and validated when present.

## Manifest

Required string fields: name, version, openapi. Optional: database (directory of JSON collections; default database), bindings (map operationId or METHOD /path to relative .js/.mjs file exporting a default handler), hooks (array of startup hook objects for Default Host only). Unknown top-level fields are rejected. Explicit paths must exist and resolve inside the Arena, including symlinks. Each collection file contains an array of JSON objects; filename without .json is the collection name. No runtime file writes. Trusted handlers are not sandboxed.

Example:

    {"name":"Synthetic Arena","version":"1.0.0","openapi":"openapi.yaml","database":"database","bindings":{"createItem":"functions/create.mjs"}}

## Contract and routing

OpenAPI 3.0.x is structurally validated at startup. Internal non-circular references only; external references, TRACE, callbacks, operation/path server overrides, unsupported media types, partial-segment path templates, cookie/array/object parameters and unsupported parameter serialization are rejected. Root servers metadata is not used for routing: the paths are served directly on the simulation listener. Supported media are listed below; declarations must be concrete, not wildcards. Static routes take precedence over templates; equally specific overlapping routes are rejected. Operation IDs must be unique; unknown function bindings are rejected. GET /endpoints on the separate management listener lists the loaded operations.

Scalar path/query/header parameters are validated using coercion for HTTP text only, and the handler receives original strings. Header names are case-insensitive. JSON body validation is strict, without coercion; flat form scalar validation allows coercion. Required missing values, invalid schemas or malformed supported bodies return 400; unsupported request media return 415. Advanced OpenAPI features outside this subset are not simulated.

## Media support (0.1.1)

| Representation | Requests | Responses |
| --- | --- | --- |
| application/json and concrete application/*+json | Strict JSON | JSON |
| application/x-www-form-urlencoded | Flat scalar form, UTF-8, no duplicate/empty or prototype-sensitive field names | Not supported |
| concrete text/* | Not supported | UTF-8 string |
| application/pdf, application/octet-stream | Not supported | Canonical padded Base64 in handler/hook; decoded bytes on HTTP |
| multipart, other binary types, wildcards | Not supported | Not supported |

Matching ignores media type case and parameters. No Accept negotiation. Query names are literal, including brackets; declared scalar duplicates reject with 400, undeclared repetitions become arrays. Binary defaults require explicit non-empty Base64 examples or handlers. Text defaults use string values. Redirects can use Location; Explorer does not follow them. Simulation responses enforce CSP sandbox and nosniff. See [ADR 0007](adr/0007-openapi-subset.md) and [handlers](handlers.md).

## Default responses

When no handler is bound, select the lowest explicit 2xx response, then 2XX, then the lowest other explicit 2xx–5xx, then default (200). Responses with no content or status 204/304 or HEAD have no body. For JSON content, try explicit media examples first; then schema example/default/enum and bounded deterministic schema candidates. Every candidate is validated against the response schema before being returned. Generation covers common object, array, numeric, boolean, string and format constraints on a best-effort basis. It is not an exhaustive constraint solver. When no valid bounded candidate exists, return HTTP 501. Hooks and interactive interception may intentionally override a response with invalid data for negative testing.

## Verification

tests/arena.test.ts covers contract-only loading, manifest failures, external references, ambiguous paths, unsupported media, strict body validation, automatic defaults, HTTP 501, listener separation and unchanged contract files. Browser acceptance is part of CI.

## Independent TypeScript development

Use @virtual-api/arena-sdk for manifest and handler types. Compile handlers to .mjs or ESM .js before mounting or copying the Arena into the engine image. Use import type to avoid any SDK runtime dependency. See [Arena SDK README](../packages/arena-sdk/README.md). Install the published matching version, npm install --save-dev @virtual-api/arena-sdk@0.1.1. See the [Arena tutorial](arena-tutorial.md).
