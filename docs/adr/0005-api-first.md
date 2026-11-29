# ADR 0005 — API-first control

Status: Accepted

## Decision
All console operations use the public management API; the SDK uses the same API. Simulated and management HTTP listeners are separate so external provider paths cannot collide with control endpoints. Polling and SSE provide equivalent filters for live observability. The console registers its own unique virtual-client for the selected host and must never silently change an expired context to default.

## Consequences
Automated tests can perform the same control operations as human operators. UI completion and acceptance are tracked in issue #11; this ADR specifies the intended architecture, not a claim that every feature is complete.
