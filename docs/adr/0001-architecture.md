# ADR 0001 — Standalone architecture

Status: Accepted

## Context
External API dependencies make automated tests unreliable and difficult to control. Virtual Inbox solves a different protocol problem.

## Decision
Virtual API is independent of Virtual Inbox and shares no runtime dependency with it. Use Node.js/TypeScript for the engine and SDK, React for the console and npm workspaces for the monorepo. Maintain distinct engine, console, SDK and Arena components. Use Node 24 in CI and Docker, commit the npm lockfile and install with npm ci.

## Consequences
Components evolve independently without introducing provider-specific code into the engine. The initial platform is not a SaaS offering. See ADRs 0002–0008 for the remaining decisions.
