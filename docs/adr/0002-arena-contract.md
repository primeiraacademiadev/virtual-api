# ADR 0002 — Engine and Arena separation

Status: Accepted

## Decision
The generic engine loads a trusted Arena directory containing a versioned manifest, OpenAPI contract, optional synthetic JSON collections, JavaScript operation bindings and default hooks. Provider-specific behavior belongs in the Arena, not the engine. A contract alone is sufficient for basic simulation.

## Consequences
Arenas can be maintained and extracted independently. The example Arena is a generic reference; TOConline is delivered separately under issue #13. Runtime does not modify Arena files.
