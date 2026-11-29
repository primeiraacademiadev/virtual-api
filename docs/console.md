# Console

The management listener serves the console. Global administration lists hosts, hooks, interceptions, transactions, statistics and logs across hosts. Select a Virtual Host (including Default) to access its endpoints, API Explorer, database and contextual observability. Hosts administration remains available in either context. Register hooks in an explicit host context.

Each page instance generates a unique console client ID. Selecting a host associates that ID; moving context atomically reassigns it. Returning to global administration detaches it. On page closure, a keepalive DELETE attempts best-effort cleanup; abrupt browser/network termination may prevent delivery, so non-default host expiry and explicit detach remain authoritative. No client ID is persisted or shared between tabs. Expiry or external detach is shown explicitly; execution is disabled until the user explicitly selects or reassociates a host. A missing association never falls back to Default.

Host changes clear the editor, filters, selection, and local history. The console disables actions while switching and guards asynchronous refresh results by generation. All management operations use public APIs.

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
