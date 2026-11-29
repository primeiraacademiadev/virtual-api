# ADR 0008 — Component licensing

Status: Accepted

## Decision
Engine and console are proprietary, with no general license grant. SDK is MIT-licensed. Each Arena has its own licensing decision; without an explicit license, no general license grant is made. Public repository visibility does not itself make the proprietary components open source. Third-party dependencies retain their original licenses.

## Consequences
Component notices define the applicable terms. The root repository notice does not override the SDK MIT license or explicit Arena terms. Commercial distribution of the engine, console or individual Arenas requires authorization from the respective rights holder.

The Arena SDK introduced by ADR 0009 is also MIT-licensed; engine and console licensing is unchanged.
