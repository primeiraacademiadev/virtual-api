# Troubleshooting

| Symptom | Check |
| --- | --- |
| Cannot pull image | Exact tag/digest, registry visibility and credentials; do not assume public repository implies public package |
| Startup fails | ARENA_DIR, mounted file permissions, manifest paths, OpenAPI subset, valid seed arrays and database capacity |
| 409 / 410 | Explicit client association missing / detached or expired; re-associate deliberately |
| 400 / 415 | Required parameters/body, scalar duplicate values, declared media and schema; see arena.md |
| 501 | No valid generated default; supply example or handler |
| 507 | Host database capacity; inspect database/@info, reduce synthetic data or adjust DATABASE_BYTES |
| 504 | Handler/interception timeout; inspect transactions and logs; budgets are independent |
| No expected hook | Correct host, phase, operationId, selectors and remaining matches; BEFORE response bypasses handler |
| Missing old transactions | Bounded retention, cursor gap or restart; inspect runId and truncation |
| State lost after restart | Expected: seeds are loaded afresh, no persistence |
| Browser cannot render HTML | Intentional sandbox; Explorer displays text, not active HTML |

Consult [configuration](configuration.md), [transactions](transactions.md), [hooks](hooks.md) and [deployment](deployment.md). Never include real secrets or data in issue reports.
