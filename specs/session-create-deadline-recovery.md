# Session creation deadline recovery

Status: implemented locally; controlled integration and a read-only native transport probe verified on 2026-09-25. Live recovery of a timed-out generation request has not been exercised. No Convex mutation, schema change, deployment, or timeout increase was performed for this change.

## Scope

The runtime Convex HTTP client now aborts its own deadline with a `ConvexHttpTimeoutError`. Its conventional `AbortError` name and default 5,000 ms deadline remain unchanged. Caller signals remain combined with the transport deadline through the pre-existing `AbortSignal.any` behavior. A generic `AbortError` is not the new deadline marker.

Only the `sessions.create` mutation block in `createSessionCreateResponse`, including its existing anonymous retry after `InvalidAuthHeader`, translates that exact marker into HTTP 504 with code `SESSION_CREATE_TIMEOUT`. This block precedes model-spend admission and generation dispatch. A timeout from later work does not receive this code. Existing authentication and quota responses remain unchanged.

The shared launch client recognizes the combination of HTTP 504 and that exact code, then uses its existing retry helper: at most two attempts, separated by 450 ms, with the same payload object and workspace. The existing 12,000 ms client timeout and existing network/message-based retry branches are unchanged; this change does not establish their safety or add generic HTTP 500/503 retry behavior. Speculative draft promotion uses its existing path and is not newly wrapped in this retry helper.

## Idempotency boundary

The existing Convex creation helper checks workspace, request identity, and owner identity before generation admission and insertion. Matching rows are returned; mismatched requests throw `DUPLICATE_WORKSPACE`. The new server code is restricted to an error before model admission or dispatch, even when the mutation may already have committed. Repeating this request still repeats the HTTP rate-limit/moderation path. This is not a general exactly-once dispatch guarantee and does not authorize replay after an unknown downstream failure.

## Executed evidence

Each command used `rtk timeout 5 bun` and ran the production exports, with external dependencies controlled unless explicitly noted:

- `/tmp/verify-convex-exact-deadline.ts`: actual Convex HTTP transport distinguished its own deadline from an unrelated caller `AbortError` and unknown transport error; success remained intact and the default timer stayed 5,000 ms.
- `/tmp/verify-session-create-exact-timeout.ts`: actual route and transport emitted the typed 504 before admission/dispatch. Generic abort, unknown error, and a deadline thrown by downstream admission remained ordinary untyped 500 responses. Successful creation dispatched once.
- `/tmp/verify-session-create-retry-code.ts`: actual HTTP client and retry helper retried the exact status/code, retained byte-identical request bodies, and stopped after two attempts. Generic 500/503/504, wrong-status code, auth, and quota responses did not gain a retry. Existing network/client-timeout behavior remained present.
- `/tmp/verify-session-create-timeout-recovery.ts`: actual client retry → route → Convex transport, with a controlled backend that committed a row before withholding its response. The second request recovered the same workspace row: two requests, two mutation attempts, one row, one model admission, one dispatch. Owner header and body matched across requests; the owner credential remained outside the JSON body. Unknown, generic-abort, and downstream errors produced no retry. The fixture used a 10 ms transport deadline and did not measure live latency or execute the Convex database implementation.
- `/tmp/verify-convex-native-deadline.ts`: actual native fetch and installed Convex SDK issued one read-only `launchControl:getStatus` query to the known development deployment with a 1 ms deadline. Rejection preserved `ConvexHttpTimeoutError` identity. No mutation was issued.

No browser recovery, live credit accounting, full-system retry, or latency guarantee is claimed. Existing approved product specifications were not changed.
