# ADR 0006 — Trusted environment and synthetic data

Status: Accepted

## Decision
Virtual API is initially a developer/test tool for trusted users and trusted Arena code. No production-grade authentication, authorization, tenant security boundary or sandbox for untrusted JavaScript is required. Bind to loopback by default and restrict container/network exposure. Never use real customer data, live credentials, access tokens or personal data in fixtures, logs, requests or public source control. Use synthetic fixtures and test-only values. Do not commit local environment files.

## Consequences
Observability is intentionally accessible to test operators. Host routing is not a security boundary. SaaS or untrusted execution requires separate architecture and security decisions. Secret scanning is a useful control but cannot certify that data is synthetic.
