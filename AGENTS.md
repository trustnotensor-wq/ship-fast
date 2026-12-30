## CRITICAL RULE - FAST, PARALLEL INVESTIGATION

1. Every shell command, including commands run by subagents, must have a timeout of **5 seconds or less**. Split longer work into bounded, incremental commands.
2. Always launch multiple focused subagents in parallel for discovery, codebase exploration, and planning; do not duplicate their assigned searches in the parent agent.
3. Subagents must be explicitly instructed to use only bounded commands with a 5-second-or-less timeout. Stop them immediately if that limit cannot be honored.

## CRITICAL RULE - USE THE TS7 NATIVE TYPECHECK, NEVER `bunx tsc`

The repo's typecheck runs on **TypeScript 7's native compiler** (`node_modules/typescript7/bin/tsc`), which is an order of magnitude faster than the classic `tsc` that `bunx tsc` resolves (TS 6.0.3). A full `bunx tsc --noEmit` takes minutes and blocks the conversation; the TS7 path finishes in seconds.

1. **Never run `bunx tsc --noEmit` (or bare `tsc`) for a project typecheck.** It is slow and resolves the wrong compiler.
2. **Always use the project script:** `bun run typecheck` (runs `node_modules/typescript7/bin/tsc -p tsconfig.typecheck.json --noEmit --pretty false`).
3. To filter output, pipe the script, not a raw tsc: `bun run typecheck 2>&1 | grep -E 'FirstGenToast|HomePage\.tsx|Dashboard\.tsx' | head -20`.
4. This is a local-dev convenience only — CI still owns the exhaustive typecheck gate on every push.

## CRITICAL RULE - OXC CONFIG LIVES IN THE RC FILES

Lint and format configuration lives in **`.oxlintrc.json`** and **`.oxfmtrc.json`** — NOT in `vite.config.ts`. The config file imports them so `vp lint`/`vp fmt`, standalone `oxlint`/`oxfmt`, and the oxc IDE extension share one source of truth. Only vite-plus-specific keys (`options.typeAware`, `jsPlugins`, `vite-plus/*` rules) stay inline in `vite.config.ts`. Edit rules/options in the rc files; never re-add `prettier`/`eslint` configs or duplicate settings into `vite.config.ts`.

## CRITICAL RULE - SHARED VARIABLES GO THROUGH INFISICAL FIRST

Infisical is the source of truth for every environment variable shared by the Ship Fast team.

1. Before changing a shared variable for local development, staging, production, or a Dokploy deploy, update the correct Infisical environment first.
2. Pull or inject the value from Infisical into the target runtime, then deploy or redeploy.
3. Never leave Dokploy, a checked-in `.env*`, or a local shell export as the only copy of a team-shared variable.
4. A direct runtime edit is allowed only for incident recovery; immediately backfill the same value to Infisical before calling the work complete.

## CRITICAL RULE - CONTINUE ACTIVE WORK WHEN NEW PROMPTS ARRIVE

1. A new user prompt never cancels or switches away from active work unless it explicitly says `stop`, `cancel`, `abort`, `never mind`, or `do this instead`.
2. Keep the active task running until its verified terminal state; treat a related prompt as additional requirements.
3. For a separate new task, immediately delegate it to a parallel sub-agent while the active task continues. The parent agent must keep the original task moving and must not silently stash, reset, overwrite, discard, or replace its worktree changes.
4. If parallel capacity is unavailable, queue the separate task, state that capacity limit briefly, and continue the active task.

## CRITICAL RULE - CHECK GIT HISTORY FIRST

**BEFORE IMPLEMENTING ANYTHING:**

1. ALWAYS check git history to see if the feature/fix was already implemented
2. If it exists in history, use that implementation - DO NOT reimplement
3. If unsure whether it was done, ASK THE USER before implementing
4. NEVER remove or change existing working functionality
5. Implementation is the LAST resort, not the first action

**Command to check history:** `git log --oneline -20` and `git show <commit>` to see what was done
**Command to check if file was changed:** `git log --oneline -- <filename>`

This rule exists because 95% of requests are for features that were already working and got broken by unnecessary reimplementation.

## CRITICAL RULE - PROTECTED BRANCHES: NEVER PUSH TO `main` OR `develop` DIRECTLY

`main` and `develop` are protected. **All changes reach them only through pull requests.**

1. NEVER `git push origin main` or `git push origin develop` — the pre-push hook blocks it locally, and `.github/workflows/protect-main.yml` marks any direct `main` push with a red ❌ on the commit (private repo on a free plan — no GitHub rulesets, this is the server-side tripwire).
2. ALWAYS create a feature branch first: `git checkout -b <type>/<slug>` (`fix/…`, `feat/…`, `chore/…`), commit there, `git push -u origin <branch>`, then `gh pr create`.
3. If you already committed on local `main`/`develop` by mistake, recover — do NOT lose work:
   - `git checkout -b <type>/<slug>` (carries the commits onto the new branch)
   - `git push -u origin <branch>` + `gh pr create`
   - `git checkout develop && git reset --hard origin/develop` (only after the branch is pushed)
4. NEVER force-push or delete `main`/`develop` refs.
5. `ALLOW_PROTECTED_PUSH=1` bypass is bound to the repo owner's GitHub identity (`LivioGama`) — it will not work for anyone else; agents must NEVER attempt it.

## CRITICAL RULE - SLACK NOTIFICATION BODIES

1. Never create, replace, or redesign a Slack notification body, Block Kit layout, attachment, or file-share format while fixing delivery, channel, thumbnail, or URL behavior.
2. Reuse the existing notification template and payload shape from the current code or the last known-working Git commit.
3. If the existing template cannot support the requested delivery behavior, stop and report the exact platform limitation; do not invent an alternative notification format.

## CRITICAL RULE - ONE ENGINE DIRECTION, NO ENV-VAR GATING, NO LEGACY PRESERVATION

The user has mandated this explicitly (2026-08-24). It overrides older habits in this file.

1. **Never gate engine behavior behind environment variables.** No feature flags, no
   `SHIPFAST_*` behavior switches, no opt-in/opt-out env knobs for prompts, lanes,
   selectors, or repair behavior. Evaluation harnesses pass explicit function
   arguments; production runs exactly one code path. Infra configuration (API keys,
   model ids, ports) is not behavior gating and may stay in env.
2. **Never use env vars for configuration booleans, model selection, prompt selection,
   or any toggle the user wants to flip easily.** Env vars require server restarts,
   are hard to discover, and are invisible in the code. Use a plain `const` boolean or
   value directly in the source file instead. The user can see it, flip it, and hot-reload
   takes effect immediately. Env vars are for secrets and infra only — never for
   configuration the user wants to control during development.
3. **One live generation path.** The engine moves aggressively in one direction —
   currently the `world` lane. When a new direction is proven better through the
   evaluation harness + retained screenshots, it REPLACES the old one in the same
   commit series. Do not keep the old lane "just in case".
4. **Git history is the only archive.** Never preserve dead lanes, legacy prompts,
   fallback branches, or deprecated code paths in the working tree for
   reversibility. Reverting means `git revert`/`git show`, not a runtime switch.
5. **Every engine decision is documented, permanently.** Each engine change —
   promotion, removal, failed experiment, tuning — MUST land with a row in the
   commit message, recording what was tried, the evidence paths, the outcome, and
   the boundary. Git history is the ledger. Failed approaches stay on record so no
   future model retries them.
6. **Experiments are commits, not flags.** An experiment lands env-free on a branch
   or behind an explicit harness argument, is measured with the evaluation scripts,
   and is then either promoted (replacing the old path) or reverted.

## CRITICAL RULE - NO `as any` CASTS — FIX THE UNDERLYING TYPES

**NEVER use `as any` to silence type errors.** No exceptions.

1. If a type doesn't fit, fix the type definition or the call site — don't cast.
2. If an input type is missing optional fields, add them to the interface or use `Pick`/`Partial`.
3. If a test needs a partial input, construct it with the real type and omit only fields that are genuinely optional.
4. `as any` hides bugs, breaks type safety, and makes refactors unsafe. The type error is telling you something — listen to it.
5. This applies to all code: production, tests, temp scripts, everything.

**Instead of `as any`:**

- Use `Partial<T>` when most fields are optional
- Use `Pick<T, 'field1' | 'field2'>` when you only need a few fields
- Add the missing fields to the type definition
- Use a properly typed test fixture/factory function

This rule exists because `as any` casts have hidden real bugs and type mismatches that surfaced in production.

## CRITICAL RULE - ALWAYS VERIFY YOUR WORK

**AFTER IMPLEMENTING ANYTHING:**

1. NEVER claim something is fixed without verification
2. Do NOT assume your fix works - verify it with real inputs
3. If verification fails, DO NOT claim success - report the failure
4. If the user asks you to test with a specific tool (agent-browser, etc.), USE THAT TOOL

**agent-browser is opt-in, never automatic.** Do NOT launch agent-browser on
your own initiative after every change. Instead:

- Suggest it when a visual/interactive check would add value: "Want me to
  verify in the browser?"
- Wait for the user to confirm before running it
- If the answer is obvious (user asked for a UI fix, user said "test it"),
  suggest clearly and proceed only after a yes
- Typecheck, curl, and shell-based verification stay automatic — only
  agent-browser requires the user's go-ahead

This rule exists because claiming unverified fixes wastes time and breaks trust,
but auto-launching a browser session on every change is noisy and slow.

## CRITICAL RULE - CODE FIRST, TESTS LATER — LET THE USER TEST BEFORE WRITING TESTS

**The user wants to test the code themselves before any unit tests are written.** Do not jump to writing tests immediately after implementing.

1. **Always generate the production code first.** Deliver working, runnable code before anything else.
2. **Let the user test manually before writing unit tests.** After delivering code, STOP. Do not write tests yet. Tell the user the code is ready for them to test.
3. **Ask before writing tests.** Only write unit tests after the user has tested the code and confirmed it works — or explicitly asked for tests. The user decides when tests are needed.
4. **Never block delivery on test coverage.** If the user asks for a feature, ship the feature. Tests come after user verification, not before.
5. **This overrides the default "write a failing test first" workflow.** That workflow is for bugs with clear reproduction steps. For new features and changes, the user tests first.

This rule exists because the user wants to validate behavior in the real environment before committing to test assertions. Premature tests often assert the wrong contract and become maintenance burden.

## CRITICAL RULE - MINIMIZE LOCAL TEST RUNS — CI OWNS EXHAUSTIVE GATES

**The user wants to build product, not watch tests run.** Local test runs consume time and context. GitHub Actions runs the full typecheck, test suite, and build on every push — do NOT duplicate that work locally.

**BEFORE implementing:**

1. Check git history for past solutions (`git log --oneline -20`, `git show <commit>`)
2. If the feature existed before, restore it from history — do not reimplement

**AFTER implementing:**

1. Write a unit test that covers the fix or restored behavior — but do NOT run it locally unless the user asks or CI is unavailable
2. Push and let GitHub Actions run the exhaustive gates (typecheck, full test suite, build)
3. If CI fails, fix the reported errors and push again — do not run the full suite locally to reproduce
4. The ONLY acceptable local test run is a single targeted file (`vp test run src/path/to/File.test.tsx`) when you need to verify a specific behavioral change before pushing. This should take seconds, not minutes.
5. NEVER run `vp test` with no file args, `turbo build`, `turbo test`, or any full-suite command locally unless the user explicitly asks

**WHEN YOU DO RUN TESTS LOCALLY — ALWAYS USE BACKGROUND EXECUTION:**

Test suites in this project are slow (30s–5min). NEVER run them in the foreground where they block the conversation. Always:

1. Launch test commands with `timeout: 0` (background mode) so the shell returns immediately with a shell ID.
2. Continue working on other tasks (code edits, analysis, report writing) while tests run in parallel.
3. Check results with `get_output` only when notified of completion or after a reasonable interval.
4. If a foreground run is unavoidable for a single quick file (<10s), use a short timeout — but default to background for anything that might take longer.

```bash
# ✅ Correct — background, non-blocking
rtk vp test run src/path/to/File.test.tsx   # with timeout: 0

# ❌ Wrong — foreground, blocks the conversation for minutes
rtk vp test   # foreground, no timeout set
```

**PREFER INCREMENTAL / AFFECTED TESTS OVER THE FULL SUITE:**

The full test suite is slow. Use `scripts/test-affected.mjs` to run only tests affected by your changes:

```bash
# Run only tests affected by uncommitted changes (default)
bun run test:affected

# Run only tests affected by changes since a branch/ref
node scripts/test-affected.mjs --base develop
node scripts/test-affected.mjs --base HEAD~3

# Only staged changes
node scripts/test-affected.mjs --staged

# See which tests would run without executing them
node scripts/test-affected.mjs --dry-run
```

The script:

1. Finds changed source files via `git diff`
2. Finds colocated test files (`*.test.ts` / `*.test.tsx` siblings)
3. Finds test files that import the changed file (reverse dependency lookup)
4. Runs only those test files with `vp test`

**Rule of thumb:** If you changed 3 files, you should run ~3-10 test files, not 200. Use `--dry-run` first if unsure of the blast radius.

**SUBAGENT VERIFICATION — DO NOT RUN TESTS LOCALLY:**

1. Subagents MUST NOT be delegated to "run typecheck" or "run tests" as a standalone step. That is CI's job.
2. If a subagent needs to verify a specific behavior, it may run ONE targeted test file (`vp test run src/path/to/File.test.tsx`) — nothing more.
3. A subagent verification step should take seconds, NOT minutes. If it exceeds 30 seconds, it is running the wrong command.
4. Subagents must NEVER run full suites, `turbo build`, `turbo test`, or bare `vp test`.
5. Separate "run checks" from "fix failures": a subagent should report failures back, not auto-fix in a retry loop.

**WHEN CI FAILS:**

1. Treat the failing test as evidence of a product/code regression first, not as text to rewrite.
2. Fix production code, wiring, generated artifacts, or test setup unless you can prove the test assertion is stale or incorrect.
3. Only change a test when the product requirement changed, the test asserts the wrong contract, or the test points at an old module boundary after a verified refactor.
4. If changing a test, explain the proof that the test was wrong and preserve equivalent coverage for the intended behavior.

**Test patterns for this project (when writing tests, not running them):**

- Use `vitest` (imported from `vite-plus/test`, run via `vp test`) with `describe`/`it`/`expect`
- Behavioral tests: import public functions, components, actions, or scripts and test inputs/outputs, rendered DOM, API side effects, command plans, or generated artifacts directly
- Do NOT add source-assertion/source-grep tests. Tests must not read production source files and assert strings or regexes to prove wiring, branches, imports, or implementation details exist.
- Reading fixtures, snapshots, generated output, or built artifacts is allowed only when that file content is the runtime artifact under test.
- Tests live next to the code they cover (`*.test.ts` sibling files)

This rule exists because features keep getting broken by refactors and reimplementations. Maestro end-to-end flows and spec alignment are the permanent guard against regression — unit tests were deliberately removed (ba069af52) and must not be reintroduced.

## CRITICAL RULE - PRODUCT SPEC IS AN INVARIANT

`specs/PRODUCT-SPEC.md` and any approved product-spec document are the product
contract. Implementation and regression tests MUST conform to them.

1. For every new feature, create a tracked specification as part of delivery
   after the implementation is verified. Creating a new spec needs no advance
   user notification or approval.
2. Before modifying an existing product requirement, acceptance criterion,
   evidence status, or other content in an existing spec, state the proposed
   change and obtain explicit user approval. Never alter a spec merely to make
   implementation or tests pass.
3. If a spec is ambiguous, incomplete, or conflicts with observed behavior,
   stop and ask the user for confirmation. Do not infer a product-contract
   change.
4. Treat a code/spec mismatch as a regression or implementation gap unless the
   user explicitly approves a spec change. Never weaken, delete, or rewrite a
   regression test so it contradicts an approved spec.
5. Delivery must name every spec created or, with prior approval, updated, and
   provide the evidence that verifies the implementation against its stated
   scope.

This rule prevents implementation, tests, and documentation from silently
drifting apart.

## CRITICAL RULE - SYNC PRODUCT SPEC BEFORE COMMIT/PUSH

This is an instruction-only pre-commit/pre-push rule. Do not add or modify Git hooks.

Before creating a commit or pushing project changes:

1. Compare the complete working-tree diff and recent commits with
   `specs/PRODUCT-SPEC.md`.
2. Update the product spec for every new or changed user-visible behavior,
   product decision, acceptance criterion, or supported workflow.
3. Keep evidence status accurate. Mark source/test evidence as observed only
   when inspected; leave live, deployment, provider, and end-to-end claims
   `Not proven` until directly verified.
4. Record the affected requirement and evidence boundary in the spec or a
   linked project specification. Do not silently reinterpret an existing
   requirement to make code fit.
5. Treat unresolved code/spec drift as a pre-commit blocker. Resolve it or
   report the exact gap before pushing.

This rule keeps product documentation synchronized without installing a hook or
changing the repository's Git automation.

## SYNC EXISTING GITHUB PROJECT TASK STATUS

When a matching card already exists in GitHub Project #1 ([Ship Fast launch control](https://github.com/orgs/ShipFastAI/projects/1)), keep it synchronized with implementation work.

1. If a matching card is found and access is available, set it to `In Progress` while code, tests, configuration, or deployment work remains.
2. Update an existing card when scope, blockers, implementation evidence, or verification results change. Include commit SHA, commands/URLs run, realistic inputs, and observed outputs.
3. Set an existing card to `Done` only after its acceptance criteria pass through the real relevant path. Use `Need Review` for unresolved decisions, missing access, or failed verification.
4. If no matching card exists or Project access is unavailable, continue implementation without creating a card or blocking delivery.
5. Never create duplicate cards or change an existing product requirement without user approval.

Use the GitHub CLI/API with `--owner ShipFastAI` and project number `1` when synchronizing an existing card.

## Learned User Preferences

- Prefer direct, low-friction generation flow: do not open sign-up/auth overlay unless the backend explicitly indicates authentication or quota exhaustion (use explicit server signals such as error codes—not generic 429s or unrelated rate limits).
- Prefer prompt guidance that is subtle and non-blocking, with delayed helper text rather than hard minimum-length enforcement; do not treat clearly substantive project descriptions as invalid for being too short or generic.
- Do not auto-open generated pages or spawn macOS `open` / external browser tabs after kimi/playground runs — the gallery grid at `http://localhost:7420/` in the Cursor embedded browser is enough.
- Optional gallery entrypoint: `http://localhost:7420/` (start with `bun .forge/kimi-gallery/serve.mjs` when needed). Do not enable `autoOpenOnStart` for project browser.
- Prefer concise changes for recurring UX behaviors over pre-emptive client-side gating.
- Homepage engine work must stay **generic**: route by site kind / grammar / structural patterns, not by hardcoded briefs (e.g. “blog-dogs”, “KubeMeter”). Users can ask for infinitely many site types; do not accumulate one-off rules per vertical.

## Learned Workspace Facts

- **Initial engine reference:** The original ship-faster engine is at `the ship-faster repo (sibling checkout)` (git: https://github.com/AbhiShake1/ship-faster.git). Use this for checking original implementations, patterns, and architectural decisions before reimplementing features.
- Environment/secrets are managed with **Infisical** (self-hosted at `https://infisical.ship-fast.ai`). For commands that need real env vars, use `infisical run --env=dev -- <cmd>` or `bun run dev` / `bun run build` (already wrapped). `.env.local` is generated — update secrets in Infisical and run `bun run secrets:pull`; do not commit generated env files.
- **Dev Convex** (cloud): `https://adventurous-mastiff-582.convex.cloud` — `CONVEX_DEPLOY_KEY=dev:adventurous-mastiff-582`. **Prod Convex** (cloud): `https://enduring-rat-447.convex.cloud`. No self-hosted Convex. Full setup in `specs/architecture/dev-staging-setup.md`.
- **Emptying dev/staging generation data is safe and supported:** when the dev/staging database is full of duplicate generations, run `bun run wipe:dev` (or `wipe:dev:dry` for a dry run, `wipe:staging` for staging). This hard-deletes **only** generation data — every session plus its full cascade (tasks, modules, previews, edits, exports, deployments, thumbnails, storage blobs) via the `deleteSessionGraph` helper. It never touches billing, users, referrals, settings, or infra tables. The script is `scripts/wipe-dev-generations.mjs` and the Convex functions are `sessions:listAllSessionsInternal` / `sessions:wipeAllSessionsInternal`. **NEVER run it against prod** — the script hard-blocks prod URLs/keys, and you must never bypass that guard. This is dev/staging only.
- `.cursor/settings.json` may set `cursorProject.defaultUrl` to `http://localhost:7420/` but `autoOpenOnStart` should stay `false`.
- Workspace has a GitHub MCP configuration in `.cursor/mcp.json` using `bunx` and `@modelcontextprotocol/server-github` with token env var.
- Local MCP plugin metadata indicates a configured tldraw integration under `.cursor/projects/<worktree>/mcps/plugin-tldraw-tldraw`.
- The app has recurring runtime behavior around preview hot-reload events (`preview_reload`, `client_reload`) and websocket-driven dashboard updates.
- Session and homepage flows have repeatedly aimed to avoid iframe-embedding the homepage behind a session; prefer URL or view-state changes without iframes where possible.

## Homepage generation

- **Authoritative product contract:** begin with `specs/PRODUCT-SPEC.md`. Its launch criteria require dashboards for generation performance, business metrics, infrastructure health, and cost.
- **Current generation implementation:** begin with `src/features/generation/server/generation-runner.ts` and its colocated tests/specifications.
- **Removed legacy paths:** `playground-engine-ui-ship/`, `.forge/ship-native/`, `.forge/ship-gallery/`, and `packages/ship-fast-engine/src/pipeline/phase-homepage.js` are absent. Do not search for or invoke them.
- **Discovery rule:** query GitNexus first; use bounded, scoped `rg` only when graph results are insufficient. Never use recursive `grep` or `find .`.

## Engine design — general, not per-use-case

Ship Fast cannot predict what websites users will describe. Inputs are open-ended (blog, store, fleet ops, hotel, portfolio, … and endless variants). Therefore:

- **Build generic mechanisms:** site-kind inference (`blog`, `commerce`, `software`, …), page grammars, planner genomes, shared contracts, stitch/repair, and audits keyed on **structure** (e.g. “publication index = featured story + archive grid”), not on named examples.
- **Do not hardcode infinite verticals:** avoid new `if (slug === 'blog-dogs')` branches, fixed copy decks, or stub content lists tied to one demo brief. Prefer fallbacks derived from the user brief + site kind.
- **Regression tests use exemplars, production stays general:** stress briefs like `blog-dogs` are for CI/gallery only; fixes must generalize to any blog/publication brief.
- **Safety nets repair missing structure, not a single brand:** post-process injectors should detect absent _patterns_ (no post grid on a blog home) and fill with brief-aware generic placeholders—not permanent “dog blog” templates in core logic.

When adding engine behavior, ask: _“Does this work for the next arbitrary prompt?”_ If not, lift it to a site kind or layout grammar instead.

## Agent-browser

never run agent-browser headless. Always use parameter --headed

<!-- convex-ai-start -->

This project uses [Convex](https://convex.dev) as its backend.

When working on Convex code, **always read
`convex/_generated/ai/guidelines.md` first** for important guidelines on
how to correctly use Convex APIs and patterns. The file contains rules that
override what you may have learned about Convex from training data.

Convex agent skills for common tasks can be installed by running
`bunx convex ai-files install`.

<!-- convex-ai-end -->
<!-- pixel:warp-retrieval:begin -->

This repository has a Pixel index (`.pixel/`). Retrieval starts with Pixel: `pixel search-content -F '<identifier>'` for exact identifiers, `pixel find-code '<concept>'` for behavior-described code, and `pixel impact '<symbol>'` before renames — a native grep/rg over indexed code is a missed retrieval; native tools stay available for everything Pixel does not cover, and two fruitless pixel calls mean switch to grep.
<!-- pixel:warp-retrieval:end -->
