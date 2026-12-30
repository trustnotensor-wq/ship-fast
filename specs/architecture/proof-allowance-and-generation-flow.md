# Proof Allowance & Generation Flow

Status: reference

## Purpose

Document the two systems that govern the free-generation experience so future
work does not need to re-derive them from source:

1. **Proof allowance** — the conversion gate that limits free users to two
   valuable AI actions, and the counter that reports progress in the shell
   navbar.
2. **Generation flow** — the IntroLoader choreography that covers the
   dashboard while a site is generated, including the sound and reveal
   timing.

## Proof Allowance

### Product contract (specs/PRODUCT-SPEC.md)

- Free users get **two valuable events**: one complete site generation
  (Proof 1) plus one meaningful refinement (Proof 2).
- No recurring daily/monthly free resets. Failed work consumes no proof
  action.
- Anonymous visitors receive the same two-event journey. The IP-hash bucket
  is abuse prevention only, not the primary allowance counter.
- Limit messaging: state "Free build 1 of 2" during Proof 1 and "Last free
  refinement" before Proof 2. Do not preface generation with allowance
  messaging.

### What counts as a proof event

| Event               | Recorded when                                                                                                                                     | Where                                                                                                                                             |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Proof 1 (`proof-1`) | First successful generation completes (`previewVersion === 1`)                                                                                    | `convex/lib/session_generation_state_helpers.ts` → `completeGeneratedSession`                                                                     |
| Proof 2 (`proof-2`) | Second successful generation completes (`previewVersion === 2`), OR the first edit/refinement produces a new preview (`nextPreviewVersion === 2`) | `convex/lib/session_generation_state_helpers.ts` → `completeGeneratedSession`; `convex/lib/session_edit_mutation_helpers.ts` → `applySessionEdit` |

Key consequence: **every successful generation is a proof event.** The first
generation records Proof 1, the second records Proof 2. A refinement that
produces a new preview also records Proof 2 (whichever happens first consumes
the second proof slot). After two proof events the admission gate blocks
further free generation.

### Owner identity

Proof events are keyed by the **union** of `userId` (signed in) and
`anonymousClientIdHash` (anonymous), mirroring the session ownership model.
`clientIpHash` is stored on the event but is **not** used by
`getProofEventCount` for counting — it is abuse-prevention metadata only.

- `anonymousClientIdHash = hashOwnerSecret(anonymousClientId)`.
- `anonymousClientId` is a stable browser-local value persisted in
  `localStorage` under `ship-fast-anon-client-id`
  (`src/features/session/services/session-create-payload.ts`).
- When an anonymous user claims their sessions, proof events transfer to the
  signed-in user by matching `anonymousClientIdHash`
  (`convex/proofEvents.ts` → `transferProofEventsOnClaim`).

### The gate

`loadGenerationAdmission` (`convex/lib/session_creation_helpers.ts`) blocks
session creation for non-paid, non-admin users when
`getProofEventCount(...).completedProofEvents >= MAX_PROOF_EVENTS` (2), with
code `PROOF_ALLOWANCE_EXHAUSTED`. The gate uses the real
`anonymousClientIdHash` from the session-creation args, so it counts
correctly for anonymous users.

The gate is bypassed when `areGenerationLimitsDisabled()` is true
(`DISABLE_LIMIT === 'true'` or `IS_DEV === 'true'`). Neither is set in
`.env.staging`, so limits are active in staging.

### The counter (shell navbar)

The `ProofStageLabel` component (`src/features/conversion/components/ProofStageLabel.tsx`)
renders "Free build N of 2" / "Last free refinement" in the dashboard
topbar. It is fed by `useProofEvents(undefined, ...)` in
`src/features/dashboard/components/Dashboard.tsx`.

**Resolved:** `useProofEvents` is called with the real `anonymousClientId`
(via `getOwnedAnonymousClientId()` in `Dashboard.tsx`), so `getMyProofEvents`
resolves the correct `anonymousClientIdHash` and the counter reflects actual
proof progress for anonymous users.

### Data model

`proofEvents` table (`convex/schema.ts`):

- `actionId` — stable per action (e.g. `${sessionId}:proof:1`), idempotent
  so retries do not double-count.
- `actionClass` — `proof-1` | `proof-2`.
- `sessionId`, `userId`, `anonymousClientIdHash`, `clientIpHash`,
  `succeeded`, `createdAt`.
- Indexes: `by_actionId`, `by_userId_createdAt`,
  `by_anonymousClientIdHash_createdAt`, `by_clientIpHash_createdAt`,
  `by_sessionId`.

## Generation Flow (IntroLoader)

### Purpose

While a site is generated, the `IntroLoader`
(`src/components/GenUI/IntroLoader.tsx`) covers the dashboard with a
choreographed reveal: a mock browser frame slides up, holds until the site is
ready, grows to full shell, then fades the dashboard in.

### Mounting

`Dashboard.tsx` renders `IntroLoader` when:

- the session is not missing and generation did not fail, AND
- for a generation flow (`startedFromGenerationFlow`): reveal is not complete;
- for a direct entry: preview is not ready+loaded.

`startedFromGenerationFlow` is true when a one-shot launch marker exists in
`sessionStorage` (`ship-fast:generation-launch:<sessionId>`, max age 30s),
set by `rememberGenerationLaunchHandoff` and consumed by
`takeGenerationLaunchHandoff`
(`src/features/session/services/generation-launch-handoff.ts`).

### Choreography stages

| Stage    | Trigger             | Duration                       |
| -------- | ------------------- | ------------------------------ |
| `slide`  | mount               | 2500ms + 500ms roll-in         |
| `hold`   | slide completes     | waits for `previewReady`       |
| `grow`   | `previewReady` true | 1500ms                         |
| `reveal` | grow completes      | 240ms, then `onRevealComplete` |

### Sound

`playSound` is true only for a generation flow (`startedFromGenerationFlow`).
The sound (`/assets/launch.mp3`) plays once per loader mount, after `isMounted`
is set, guarded by `soundPlayedRef`. Direct entries pass `playSound=false`
and stay silent.

### Reveal callbacks

- `onRevealStart` → `handlePreviewRevealStart` sets `isDashboardActive(true)`
  (the dashboard begins fading up beneath the grown frame).
- `onRevealComplete` → `handlePreviewRevealComplete` sets
  `isPreviewRevealComplete(true)`, which unmounts the loader.

### Known limitation

The loader's slide stage begins with the frame at 58vh (below the viewport),
so the loader background (dark gradient) is visible for a moment before the
frame rises. This can read as a brief "empty" flash before the loading screen
and sound are perceived. The dashboard itself is `opacity-0` until
`isDashboardActive`, so it does not flash beneath the loader.

**Resolved:** the loader overlay now fades in on mount (`opacity-0` →
`opacity-100` over 400ms), so the dark background no longer flashes abruptly
before the frame rises and the sound plays.

## References

- Product contract: `specs/PRODUCT-SPEC.md` (Free allowance, Conversion
  Journey, Quota Management)
- Proof events: `convex/proofEvents.ts`
- Admission gate: `convex/lib/session_creation_helpers.ts`
- Proof recording: `convex/lib/session_generation_state_helpers.ts`,
  `convex/lib/session_edit_mutation_helpers.ts`
- Counter: `src/features/conversion/components/ProofStageLabel.tsx`,
  `src/features/conversion/use-proof-events.ts`
- Loader: `src/components/GenUI/IntroLoader.tsx`
- Dashboard wiring: `src/features/dashboard/components/Dashboard.tsx`
- Launch handoff: `src/features/session/services/generation-launch-handoff.ts`
