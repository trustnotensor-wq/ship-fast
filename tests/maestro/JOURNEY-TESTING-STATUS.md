# Journey Testing — Status

**Last updated:** 2026-08-27 · **Suite:** 9 flows across 3 tiers, green · **Maestro CLI:** 2.9.0

## What runs today

```bash
bun run test:journeys          # smoke tier — needs nothing but a dev server
bun run test:journeys:seeded   # auth + generation — needs the setup below
bun run journeys:mock          # OpenAI-compatible stub, port 4010
bun run journeys:server        # journey app on :3100 (local Convex + mock)
bun run journeys:seed          # Clerk test user + sign-in ticket
```

Six hand-authored flows in `tests/maestro/flows/ship-fast/smoke/`, all verified
passing repeatedly against a local dev server:

| Flow                  | Proves                                                                    |
| --------------------- | ------------------------------------------------------------------------- |
| `homepage-loads`      | Prompt form renders; a prefilled prompt enables the submit CTA            |
| `nav-home-to-pricing` | Home → Pricing actually lands on pricing (asserts ₹999, not the nav word) |
| `pricing-shows-tiers` | Both tiers with authoritative prices (₹999 / ₹0)                          |
| `gallery-loads`       | Public gallery renders its page chrome                                    |
| `remix-from-gallery`  | Remix carries a gallery prompt back into the homepage form                |
| `legal-pages`         | Terms and Privacy render their own content                                |

The ten auto-generated flows this replaces were tautological — they tapped
"Pricing", then asserted "Pricing" was still visible, which passes even when
navigation never happens.

**Residual flake:** roughly 1 run in 3–4, `pricing-shows-tiers` fails with
`No message with id NNN received within 30000ms`. That is a Maestro Web beta
CDP timeout during page load, not an assertion problem. CI is advisory for now.

## Mocking — journey runs cost nothing

Every outbound provider URL now derives from a `*_HOST` value, so pointing
those at `scripts/journey-mock-llm.ts` swaps the socket and nothing else: the
engine still runs its single real code path, moderation still runs, the
structural validator still runs. This is endpoint configuration, not behavior
gating, and it required unifying six call sites — two of which (the OpenRouter
generation call and the Groq moderation call, both on the money path) had
hardcoded literals.

`__fixtures__/journey/llm/homepage.golden.html` is the replayed response. It is
hand-authored to satisfy the same contract real model output must satisfy, and
`journey-golden-fixture.test.ts` guards that: it passes `validateGeneratedHtml`
with zero issues and scores 10/10 on `scoreCandidate`.

**Verified end to end:** with hosts pointed at the stub, the real production
pipeline generated a site — both candidates, selected score 10/10, structural
validation passed, persistence received real source, completed in ~6s, **zero
provider spend**. Moderation safe/blocked and generation error scenarios all
drive correctly from `POST /__control`.

## Maestro Web gotchas — each cost real debugging time

**Selectors**

- The hierarchy exposes only `bounds`, `resource-id`, `text`, `url`.
  Arbitrary `data-*` attributes are **invisible**. `resource-id` resolves from
  `id` → `data-testid` → `aria-label`, so `id: my-testid` is the way to select.
  Bespoke attributes like `data-plan="pro"` cannot be matched — the journey
  hooks added for this suite are `data-testid` for that reason.
- CSS attribute values must be **unquoted**: `[data-plan=pro]` matches,
  `[data-plan="pro"]` does not. Prefer `id:` over `css:` regardless.
- Text matching is anchored: `Terms` never matches the heading
  `Terms of service`.
- Beware text that appears twice — `tapOn: text 'Generate'` matches the
  headline "Prompt. Generate. Launch." before the button.

**Interaction**

- `assertVisible` does **not** scroll. Below-the-fold elements need
  `scrollUntilVisible` (with `visibilityPercentage`, since the default demands
  100% visibility) — but that proved flaky on the pricing page.
- A **disabled** element is never "visible". On 2.4.0 asserting one hung
  forever; on 2.9.0 it fails fast. Type into the form first.
- Maestro taps **do** fire React handlers (verified with the gallery Remix
  button).

**Version — upgrade from 2.4.0 was mandatory**

- On 2.4.0 `inputText` **hangs forever**, which blocks every sign-up, sign-in
  and generation journey. Fixed in 2.9.0.
- `takeScreenshot` still fails on web. Automatic failure screenshots do work —
  `~/.maestro/tests/<run>/<flow>/screenshots/` — and are the main diagnostic,
  alongside `screen-hierarchy/*.json`.

**Environment**

- Runs are windowless. Maestro's driver builds a local `ChromeDriverService`,
  so it always spawns its own browser and **cannot** be pointed at Comet, a
  remote browser, or a grid — a visible window would steal focus on every run.
  `~/.claude/hooks/agent-browser-guard` carries a narrow exemption allowing
  that flag for `maestro` only.
- `--screen-size 1440x900` is required. At the default viewport the app renders
  its narrow layout and hides content the flows assert on.
- One `maestro test` invocation reuses **one** browser for all flows and cleans
  up on success; it leaks processes on timeout or crash (36 accumulated during
  development). Batch flows into a single invocation.
- The dev server binds **IPv6 only** and Chrome resolves `localhost` to IPv4,
  so flows default to `http://[::1]:3000`. Retarget with
  `-e BASE_URL=…` — never by rewriting the flow files.

## Authenticated runs — seeded test user (working)

Journey flows cannot drive Clerk's modal: this instance's only sign-in first
factor is `email_code`, so there is no password path and a flow cannot complete
an OTP round-trip. Instead a **sign-in ticket** is minted for a dedicated test
user; Clerk's hosted page consumes it, creates a real session, and redirects
back. The app sees an ordinary Clerk session — nothing is faked.

```bash
bun run journeys:mock &                       # stub LLM on :4010
# local Convex backend on :3210 (see below)
bun run journeys:server &                     # app on :3100, IPv4
eval "$(bun run journeys:seed --print-env)"   # JOURNEY_TICKET / JOURNEY_APP_URL
maestro test --headless --screen-size 1440x900 \
  -e TICKET="$JOURNEY_TICKET" -e APP_URL="$JOURNEY_APP_URL" \
  tests/maestro/flows/ship-fast/auth/
```

`tests/maestro/flows/ship-fast/auth/signed-in-session.yaml` passes: the app renders
`auth-user-button` and no longer offers `auth-sign-up-button`.

**Constraints that cost time and are easy to trip over**

- The redirect target must be **IPv4**. Clerk rejects an IPv6 literal, and
  `vite dev` binds IPv6 only unless given `--host`.
- `packages/ship-fast-engine/src/env.ts` loads `.env`/`.env.local` with
  `override: true`, so an exported `CONVEX_URL` loses to the file. The journey
  server sets `VITEST=true`, which is the single flag that disables that
  auto-load — it is read in exactly one place in the codebase.
- **The Convex CLI edits `.env.local` behind your back.** Pointed at the local
  backend it either _deletes_ `CONVEX_DEPLOYMENT` or _rewrites_ it to
  `local:…` — both happen, depending on the invocation. Restore it to
  `dev:adventurous-mastiff-582` after every local-Convex command, and check the
  value rather than just its presence: a guard that only re-adds a missing line
  will happily leave a rewritten one in place, which silently repoints the
  developer's own server at the local backend on its next restart.
  Write-protecting the file does not help — the CLI hard-fails with `EACCES`.
  The authoritative value is in Infisical (`infisical secrets get
CONVEX_DEPLOYMENT --env=dev --plain`).
  **Use `bash scripts/journey-convex.sh <args>` for every local-Convex
  command.** It snapshots `.env.local`, runs the CLI, and restores the snapshot
  byte-for-byte — continuously, for as long as the process lives, because
  `convex dev` is a watch process that never exits and writes at startup.
  `bun run journeys:doctor` checks the file independently and names the fix.

## Local Convex backend — where the fresh allowance comes from

The shared cloud dev deployment has no allowance left: anonymous returns
`remaining: 0`, and even a brand-new signed-in account reports
"0 free generations left this month". The local backend has its own database,
so a journey run starts clean — the same page then reports
**"5 free generations left today"**.

One-time setup:

```bash
# functions (needs Node 20/22/24 for "use node" actions; nvm has v22.22.3)
PATH="$HOME/.nvm/versions/node/v22.22.3/bin:$PATH" \
  bunx convex dev --once --env-file /tmp/journey-convex.env
```

where `/tmp/journey-convex.env` holds `CONVEX_SELF_HOSTED_URL` and
`CONVEX_SELF_HOSTED_ADMIN_KEY` (admin key is in
`.convex/local/default/config.json`). The deployment then needs the dev
deployment's environment mirrored onto it — without it, any function guarded by
a server-only shared secret fails with `FORBIDDEN: This operation can only be
called from the server.` 32 variables are copied, with the provider hosts
pointed at the mock and `APP_BASE_URL` at `:3100`.

## Generation tier — working, seeded through the API

`tests/maestro/flows/ship-fast/generation/preview-renders.yaml` passes: a completed
generation renders `preview-stage`, `preview-device-frame` and
`preview-device-shell` in the dashboard.

The session is created by `journey-seed.ts --with-session`, which posts to the
same public API the UI calls. The engine still runs its real pipeline —
moderation, two candidates, craft scoring (10/10), structural validation — with
only the provider socket replaced, so the artifact is genuine and the run is
free. The mock records exactly three calls per run: one moderation, two
generation candidates.

```bash
export JOURNEY_APP_URL=http://127.0.0.1:3100/
eval "$(bun scripts/journey-seed.ts --with-session --print-env)"
bun run test:journeys:seeded   # or pass -e TICKET/-e APP_URL/-e SESSION_ID
```

**`workspace` is the idempotency key.** `POST /api/sessions/create` must carry a
unique `workspace`; reusing one — including the empty default you get by
omitting it — fails with `DUPLICATE_WORKSPACE: This generation request was
already used for a different session`, surfaced to the user as the generic
"Generation could not start. Try again."

## Submitting from the homepage — works (root cause was CORS)

`generation/generate-from-homepage.yaml` clicks the real Generate button and
asserts the site that comes out. It passed 3 runs in a row.

This looked for a long time like a broken button: the click landed, the form's
submit event fired, React's handler ran (`defaultPrevented: true`), the request
left the browser — and then the page just sat there with no error and no
navigation. The request was being rejected with:

    403 {"error": "Origin is not allowed."}

`src/shared/http/cors.ts` builds an **exact** origin allow-list from
`APP_ALLOWED_ORIGINS` + `APP_BASE_URL`. The journey server runs on
`http://127.0.0.1:3100`, which was in neither, so every browser-issued
`POST /api/sessions/create` was refused. Two things disguised it:

- **curl was unaffected**, because it sends no `Origin` header and
  `isAllowedAppOrigin` returns true when the header is absent. So "the API works
  but the button doesn't" pointed at the UI, when the difference was the header.
- **The UI surfaces nothing.** A 403 here produces no toast, no console error,
  no state change — indistinguishable from a dead button.

`scripts/journey-server.sh` now exports both variables. Worth knowing beyond
testing: any new origin — a preview deployment, a tunnel, a staff tool — hits
the same silent 403.

Two findings from chasing it that are still worth keeping:

- Maestro's `enabled:` selector filter is **broken** on web: `enabled: true`
  fails even against a plainly-enabled link, so it cannot assert button state.
- The placeholder disappearing does **not** prove the prompt reached React
  state — it hides on `!prompt && !promptFocused`, so focus alone hides it.
- Live-reload must be off for journey runs. Vite issues a **full page reload**
  for any file that cannot Fast Refresh (`src/routes/__root.tsx` is one), which
  cancels an in-flight request mid-run. `scripts/journey-vite.config.ts` wraps
  the real config with `hmr: false`.

## Coverage gaps — what these 9 flows do NOT cover

Ranked by revenue risk. A green suite does not mean the product is verified;
roughly 9 of the ~32 journeys the product spec implies are covered.

1. **Payment — no browser coverage at all.** Paywall → Razorpay → entitlement →
   unlocked features is untested end to end. This is the path that takes money.
   The billing _logic_ is well covered at unit level (301 tests across 27 files);
   what is missing is proof that a real customer in a real browser gets from "I
   want Pro" to "I have Pro". Razorpay's hosted modal cannot be driven by
   automation, so the workable shape is: assert the UI up to the hand-off, POST a
   signed webhook, then assert the entitlement flipped in the UI — which matches
   the spec, where the webhook is authoritative.
2. **Sign-up and sign-out.** Only _being_ signed in is covered, via a Clerk
   sign-in ticket. Nobody tests a real new user registering — the highest-volume
   first-run path. Sign-up must use a `+clerk_test` address and code `424242`;
   this instance has no password sign-in (`email_code` is the only first factor).
3. **The free→paid funnel** — the spec's core conversion loop: "Free build 1 of
   2", the Proof 2 refinement, "Last free refinement", allowance exhaustion, and
   the personalised "Claim and launch [project]" receipt that must appear
   _instead of_ a generic pricing page, and only after both proofs.
4. **Export and download**, including the Free-badge vs Pro-unbranded contract —
   a licensing promise, not a cosmetic difference. Signed-URL expiry and credit
   consumption are untested too.
5. **Deploy, GitHub push, commerce.** All reachable from the deploy popover
   (`deploy-action-*` testids exist), none exercised. These are what Pro is sold
   on.
6. **Failure paths.** Moderation rejection, generation failure (which per the
   spec must consume no credit), expired entitlement and the 30-day grace
   period, missing preview, and the fail-closed moderation-unavailable response.
   The mock already supports forcing these via `POST /__control`
   (`moderation: blocked`, `generation: error`), so the setup work is done.

Three limits that apply even where the suite is green:

- **Generation is mocked**, so quality regressions in real model output are
  invisible here — that is what `verify:homepage-quality` and the gallery bench
  are for.
- **Seeded tiers run against a local Convex backend**, so they do not exercise
  the real deployment's schema, indexes or environment.
- **CI runs only the smoke tier and is advisory** (`continue-on-error: true`), so
  it cannot block a bad merge today.

A fuller launch-readiness assessment, including the state of the unit suite and
a prioritised plan, is in `~/Desktop/ship-fast-test-coverage-assessment.md`.

## Other defects found while building this

- `.github/workflows/journey-tests.yml` captured `$?` **after** `|| true`, so
  the advisory PR comment reported PASSED unconditionally. Fixed.
- The staging job copied flows and `sed`-rewrote URLs into them because the
  exported `MAESTRO_TEST_URL` was never read. Replaced with `-e BASE_URL`.
- `scripts/verify-generation-agent-browser.mjs` and
  `scripts/verify-dashboard-browser.mjs` query `#preview-loading`,
  `#status-text`, `#url-text` — **none exist any more**. A missing
  `#preview-loading` reads as "loading finished", so those checks silently pass
  regardless of outcome. `verify-generation-agent-browser.mjs` also spends real
  credits on every run. Not fixed.
- `tests/smoke/paid-core-journey.test.ts` defaults `SMOKE_CONVEX_URL` to port
  3001; the local Convex backend listens on **3210**, so it skips rather than
  runs. Not fixed.
- `agent-browser` sessions were **not isolated** during this work — a session
  opened against `[::1]:3100` was later found on `localhost:3000`. Verify
  `location.href` before interacting with anything that costs money.
