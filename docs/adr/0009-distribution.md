# ADR 0009 — Distribution and extensibility

Status: Accepted (distribution plan approved by product owner).

## Context

The initial standalone Virtual API MVP is accepted. The first external Arena, TOConline, is maintained in a separate repository. Arena authors and test consumers must not need the engine source repository.

## Decision

Maintain the engine, console and both SDKs in the Virtual API monorepo. Distribute:

- Engine and console together as a versioned OCI image at ghcr.io/primeiraacademiadev/virtual-api.
- Management client as @virtual-api/client-sdk, a public MIT-licensed npm package containing compiled ESM and TypeScript declarations.
- Arena authoring contracts as @virtual-api/arena-sdk, a public MIT-licensed npm package containing shared public TypeScript interfaces. The engine consumes these same contracts; internal implementation is not exposed.
- Each Arena in an independent repository, with its own version, manifest, OpenAPI document, synthetic fixtures, trusted JavaScript handlers and tests. During development, mount the Arena directory read-only. For distribution, derive an OCI image from an explicit Virtual API version and copy the Arena into it.

The SDKs have different purposes: client SDK communicates over the management HTTP API; Arena SDK defines the in-process authoring contract. Neither depends on private engine source at consumer build time. Arena handlers are trusted code, not sandboxed plugins.

Initially use one SemVer version for the three Virtual API artifacts (starting at 0.1.0), with Git tags vMAJOR.MINOR.PATCH. Arena versions are independent and explicitly identify a tested engine version. Publish versioned tags and avoid overwriting released versions. Any incompatible API or authoring-contract change must be documented in release notes; during 0.x, minor releases may introduce incompatibility. Prefer pinning image digests for reproducible deployment.

GitHub Actions will validate the code, package tarballs and container before release. GHCR publication uses the repository workflow identity with packages:write. npm publication uses Trusted Publishing via OIDC after initial owner-authorized bootstrap, using release.yml and the npm-release environment. No long-lived npm tokens in GitHub. Registry availability, initial publication and environment permissions are verified before enabling automated npm releases.

## Licensing and boundaries

Engine and console remain proprietary. Both SDKs are MIT. Arena licenses are independent; distribution of a derived image does not grant rights to redistribute proprietary engine components beyond the applicable license. Public registry visibility is not a license grant. Use synthetic data only. Production authorization, SaaS and licensing enforcement remain out of scope.

## Acceptance

An external Arena repository installs the SDK packages from npm and builds from the released image without a Virtual API source checkout, then runs isolated HTTP acceptance tests. TOConline Arena is the first such consumer.

## Consequences

Release CI, package build metadata, shared contracts and compatibility documentation must be maintained. The initial publication requires npm account owner participation. No new simulation capability is implied by this ADR.
