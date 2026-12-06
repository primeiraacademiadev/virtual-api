# Scenario persistence
Default mode is ephemeral. Only the Default Host can be persistent. Arena manifest persistence declares schemaVersion, collections and optional synchronous validator module. The validator receives the full restored/captured collection map including configuration.
 
| Variable | Default |
| --- | --- |
| PERSISTENCE_MODE | ephemeral (manual/auto optional) |
| PERSISTENCE_DIRECTORY | required when enabled |
| PERSISTENCE_INTERVAL_SECONDS | 60 |
| PERSISTENCE_RETENTION | 5 |
| PERSISTENCE_ALLOW_INIT | false |
| PERSISTENCE_RESTORE_ID | latest dump |

Dumps are complete versioned JSON files, written via temporary file, fsync and rename; retention only follows a successful save. One writer per directory. The operation gate drains active handlers and management database operations, copies state, then admits new operations before disk I/O. Changes since the last dump may be lost, including sequence advances. Save explicitly at validation boundaries. No replay or per-request durability.

Management: GET /ready (200 only READY; otherwise 503); GET /health (process liveness); GET /persistence/status; GET /persistence/dumps; GET /persistence/dumps/:id; POST /persistence/save (201, 409 if disabled or busy). Restore before accepting simulation or mutation requests. Invalid/missing dump fails closed unless initialization was explicitly enabled for a new scenario. No automatic fallback. To choose another dump, stop process and set PERSISTENCE_RESTORE_ID; this may regress externally known state. Persistent host resets are blocked. Non-persistent collections and controls retain existing ephemeral behavior. Storage durability depends on operator's filesystem or volume.
