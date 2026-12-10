# Console

The management listener serves the console. The **Virtual Host** selector starts at **All hosts**, which lists hosts, hooks, interceptions, transactions, statistics and logs across hosts. Select a Virtual Host (including Default) to access its endpoints, API Explorer, database and contextual observability. Hosts administration remains available in either context. Register hooks in an explicit host context.

Each page instance generates a unique console client ID. Selecting a host associates that ID; moving context atomically reassigns it. Returning to All hosts detaches it. On page closure, a keepalive DELETE attempts best-effort cleanup; abrupt browser/network termination may prevent delivery, so non-default host expiry and explicit detach remain authoritative. No client ID is persisted or shared between tabs. Expiry or external detach is shown explicitly; execution is disabled until the user explicitly selects or reassociates a host. A missing association never falls back to Default.

Host changes clear the editor, filters, selection, and local history. Transactions and Logs stay selected when changing hosts, with fresh host-scoped histories. The full console client ID is available under Client details. The console disables actions while switching and guards asynchronous refresh results by generation. All management operations use public APIs.

## Transactions and Logs

Transactions is the primary HTTP view: each correlated request is a compact row with time, method/path, result, duration, host and retained event count. Expand it for correlation identifiers, request and response, and related technical events. Payloads and raw JSON are progressively disclosed. Logs is the chronological application journal, including engine events with no transaction. A related-transaction link switches between the views without losing the scoped histories. If either journal lacks a record, the console does not invent a completion state or imply that its local history is complete.

Search covers endpoint, operation, event, correlation IDs and metadata. HTTP status, log level, client and test UUID have structured filters. Advanced local filters retain exact dotted-field JSON matching and optional payload text search. In Transactions, a group matches an exact filter if its summary or one related event matches the whole filter; in Logs the filter matches individual events. These controls filter retained local history (not the whole server journal); server-side exact queries are still available through the management API. The host selector alone scopes both streams at the server. All hosts includes engine/unassigned events. Correlation is by run ID and transaction ID, never by journal sequence number.

Live SSE is the default with polling fallback; Pause actually suspends both transports and Resume continues from their independent cursors. The local depth applies separately to the two journals. Increasing it extends future retention, not already discarded local data. Gap and restart notices are kept separately from retained rows. Switching host clears both histories and all filters. A host-specific view does not fall back to Default or include events from other hosts. No persistent data or engine contract is changed.

## API Explorer

Select a loaded operation, enter JSON objects for path parameters, query parameters and headers, and optional JSON body. Execute displays HTTP status, response headers and body preview or transport error. The console controls the virtual-client header. This is intentionally not a general-purpose HTTP client.

Public API: POST /virtual-hosts/:id/explore with clientId, operationId, optional params, query, headers and body. Only loaded operations on the local simulated listener can be invoked; caller cannot supply destination URLs or override virtual-client or transport framing. The selected host and association are checked before forwarding and again at admission. The call traverses the ordinary simulation pipeline, including contract validation, handlers, hooks, transactions and statistics. A response envelope has status, headers, bodyText and truncated, or null status and transportError. HTTP errors from the simulated API are represented inside the envelope; management errors retain their HTTP status. Preview bytes are bounded by REQUEST_BODY_BYTES. Timeout uses CONSOLE_TIMEOUT_MS. Switching contexts does not roll back already admitted requests.

## Browser acceptance

CI uses Ubuntu 24.04 for the browser job and installs pinned Playwright 1.56.0 and Chromium in a separate browser job. Run locally after npm ci and npm run build:

```sh
npm install --no-save --package-lock=false playwright@1.56.0
npx playwright install chromium
node --experimental-strip-types --test browser-tests/*.test.mjs
```

Tests exercise two independent tabs, host associations, isolated Explorer mutations, logs/statistics, reassociation and expiry without fallback. Browser automation verifies functionality, not pixel-level visual acceptance. No new authentication model is introduced; trusted test networks only.

For local Windows debugging using installed Chrome without downloading Chromium, set BROWSER_CHANNEL=chrome (CMD: set BROWSER_CHANNEL=chrome). Set BROWSER_HEADED=1 to show the browser; headless is the default. CI uses the bundled Chromium. Clear PWDEBUG for unattended execution.
