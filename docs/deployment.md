# Deployment and instance customization

The image runs as node and binds simulation port 8080 and management/console port 3000. The container selects the trusted Arena via ARENA_DIR. Run on an internal trusted test network only. Management has no production-grade authorization; restrict access using the infrastructure, not Virtual Host identifiers.

## Long-lived Kubernetes instance

Use one replica with a Recreate strategy (or otherwise guarantee one active instance). The database, associations, journals and rules are process-local; load balancing replicas is not state replication. Use a ClusterIP service, management network restrictions and controlled port-forward or internal ingress. Configure memory requests/limits after measuring workload: serialized retention budgets are not RSS limits. Check /health on management port for startup/readiness/liveness. For non-loopback access enforce appropriate network and TLS policy externally.

Use ConfigMaps or Secrets for synthetic fixture overrides. Mount each JSON file individually read-only with subPath under the manifest's database directory; do not shadow the entire directory unless supplying every required collection. Ensure node can read mounted files. Restart/roll out after seed or env changes; subPath mounts do not receive live ConfigMap updates.

Example deployment fragment for the bundled example (adapt names, namespace and policies):

```yaml
strategy:
  type: Recreate
replicas: 1
template:
  spec:
    containers:
      - name: simulator
        image: ghcr.io/primeiraacademiadev/virtual-api:0.1.1@sha256:7c762b9711b37f8cb01f84e645b704d4d774cc4b4af87127fb22b30383e6ac75
        ports:
          - name: simulation
            containerPort: 8080
          - name: management
            containerPort: 3000
        readinessProbe:
          httpGet:
            path: /health
            port: management
        volumeMounts:
          - name: seeds
            mountPath: /app/arenas/example/database/items.json
            subPath: items.json
            readOnly: true
    volumes:
      - name: seeds
        configMap:
          name: synthetic-seeds
```

This is a Deployment spec fragment, not a complete manifest. Create the referenced ConfigMap with items.json containing an array of objects. For derived images, inspect ARENA_DIR and manifest.database; e.g. /arena/database in TOConline Arena.

## State and reset

Startup reads seeds once. Management CRUD changes memory only. Database-only reset restores the creation baseline and retains associations/hooks; host reset restores Arena seeds and clears scoped controls, cancels in-flight work and retains associations/TTL. Restart discards all runtime state. Coordinate resets with consumers that persist provider IDs or tokens; re-bootstrap before resuming tests.

## Routing

A consumer that cannot send virtual-client can use Default Host directly. For isolated parallel tests, provide separate simulator instances or trusted test-side proxies that inject a uniquely associated virtual-client on every request (including redirected/download requests as applicable). Never send simulator headers to the real provider. No implicit fallback for unknown clients. See [hosts](virtual-hosts.md).

See [configuration](configuration.md) for all resource and timeout settings.
