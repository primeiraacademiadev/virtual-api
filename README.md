# Virtual API

API virtualization for automated testing. Run independent synthetic HTTP providers (Arenas) using OpenAPI, JavaScript handlers, isolated in-memory state, fault injection and observability.

## Run the published release

Docker is sufficient; no source checkout or npm installation is needed.

```sh
docker run --rm --name virtual-api -p 127.0.0.1:3000:3000 -p 127.0.0.1:8080:8080 ghcr.io/primeiraacademiadev/virtual-api:0.1.1@sha256:7c762b9711b37f8cb01f84e645b704d4d774cc4b4af87127fb22b30383e6ac75
```

In another terminal, run `curl http://127.0.0.1:8080/items`. Open the console at http://127.0.0.1:3000. The simulated API listens on port 8080; management and console listen on 3000.

## Choose your path

| Goal | Guide |
| --- | --- |
| Run and control a simulator | [Getting started](docs/getting-started.md) |
| Build and distribute an independent Arena | [Arena tutorial](docs/arena-tutorial.md) |
| Configure and deploy an instance | [Deployment](docs/deployment.md), [configuration](docs/configuration.md) |
| Automate scenarios | [Client SDK and API index](docs/sdk.md), [hosts](docs/virtual-hosts.md), [database](docs/database.md), [hooks](docs/hooks.md), [interceptions](docs/interceptions.md) |
| Inspect requests and behavior | [Console](docs/console.md), [application log](docs/application-log.md), [transactions](docs/transactions.md), [statistics](docs/statistics.md) |
| Resolve problems | [Troubleshooting](docs/troubleshooting.md) |
| Implement handlers or contracts | [OpenAPI runtime](docs/arena.md), [handlers](docs/handlers.md), [Arena SDK](packages/arena-sdk/README.md) |
| Maintain the platform | [Developer guide](docs/implementation.md), [ADRs](docs/adr/README.md), [release](docs/release.md), [changelog](CHANGELOG.md) |

Reference independent Arena: [TOConline Arena](https://github.com/primeiraacademiadev/tocoline-arena).

## Architecture and boundaries

Engine: OpenAPI routing, host-scoped databases and controls. Console: React interface over the management API. Client SDK: external test orchestration. Arena SDK: TypeScript authoring contracts. Arenas are independently distributed provider contracts, handlers and synthetic fixtures.

Requests without virtual-client use Default Host; supplied clients require explicit association (unknown 409, former association 410 while retained). State is ephemeral. This is a trusted testing tool, not a production service, authentication boundary or sandbox. Never expose it to untrusted networks or use real credentials or personal data.

## Licensing

Engine and console are proprietary; both SDKs are MIT. Arenas are licensed independently; absent an explicit grant, public visibility does not grant redistribution rights. See [licensing ADR](docs/adr/0008-licensing.md) and component notices.
