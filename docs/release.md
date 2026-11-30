# Release procedure

The engine/console image and both SDK packages share a stable SemVer. Arena versions are independent. All releases must identify the exact commit on main.

## Prepare

For a subsequent release, from the repository root on a feature branch, update the root and all workspace versions and lockfile together (for example npm version 0.2.0 --workspaces --include-workspace-root --no-git-tag-version). Add the corresponding CHANGELOG.md section. Run node scripts/check-release-version.mjs and the complete CI. Merge only accepted changes.

For the first release, all versions are already 0.1.0. After merge and successful CI:

    git checkout main
    git pull --ff-only
    git tag -a v0.1.0 -m "Virtual API 0.1.0"
    git push origin v0.1.0

Release workflow validates tag, version, changelog and main ancestry, then calls the full reusable CI against the exact tagged SHA. The Docker job publishes ghcr.io/primeiraacademiadev/virtual-api:0.1.0 with OCI source, revision and version labels. No latest tag is published. Existing version tags are not overwritten. Set GHCR package visibility to public if public consumption is intended; verify anonymous pull from a clean environment. Record the digest in release notes.

## First npm publication

Until the owner configures trusted publishing, leave the repository variable NPM_TRUSTED_PUBLISHING unset. Tag push publishes Docker only. From the validated tagged checkout, the npm organization owner performs:

    npm ci --ignore-scripts
    npm login
    npm whoami
    npm publish --workspace @virtual-api/client-sdk --access public
    npm publish --workspace @virtual-api/arena-sdk --access public

Review the tarballs using npm pack before publishing; CI independently validates their contents. Complete npm authentication/2FA locally. Do not share credentials or OTPs. Check both published versions using npm view.

For each npm package, configure its trusted publisher as GitHub Actions, owner primeiraacademiadev, repository virtual-api, workflow release.yml, environment npm-release. Configure the GitHub environment npm-release with appropriate approval and deployment protections. Use an npm CLI version supporting trusted publishing (11.5.1 or newer) and a supported Node runtime. Then set repository Actions variable NPM_TRUSTED_PUBLISHING=true. Future version tags can publish both SDKs via OIDC. No npm access token is required in GitHub. Verify publishing provenance and registry metadata.

## Recovery

The Release workflow supports manual dispatch from main with an existing tag and target npm, docker or all. The same acceptance gate runs for that exact tag. npm skips already existing package versions so a partially completed two-package publication can be resumed; verify existing versions are the intended packages before resuming. Docker refuses to overwrite existing version tags. If a Docker version is already present, select npm only as needed. Never move a published Git tag; correct release defects with a new version.

Trusted publishing was exercised for 0.1.1; both SDKs became public after registry review. The tag's immediate verification failed; bounded polling was added subsequently on main. Record release outcomes in GitHub Releases, including compatibility notes and the published OCI digest.

## Consumer acceptance

From an unrelated directory, install the exact npm versions and pull the exact image tag. The TOConline Arena repository independently compiles its handlers with the Arena SDK, build a derived image and exercise it using the Client SDK. No Virtual API source clone is allowed for this external acceptance.

## Registry validation delay

A successful npm publish can precede public registry availability while automated review runs. The release job polls the exact version with bounded retries; it does not republish during verification. If verification times out, inspect both package versions in npm before retrying. Do not retry publishing while a submitted version is still validating. Once both versions are public, rerun only the failed npm job; the existing-version checks skip publication. Never rerun the successful immutable Docker publication or move the tag. The original tagged workflow is unchanged by later fixes on main.
