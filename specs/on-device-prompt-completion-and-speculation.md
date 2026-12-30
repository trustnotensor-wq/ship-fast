# On-device prompt completion & speculation

Status: implemented (v1.0.0) · Owner: core-app · Requires-network: no (offline-friendly)

## Problem

ShipFast's homepage pre-warms a generation **draft** while the user types so
that pressing Generate feels instant. The old design gated speculation on a
server-side LLM classifier (`/api/prompt-language`) with a 400 ms debounce —
a timer, not a judgement. It either fired on every thinking pause, abandoned
prompt, and non-generation prompt (pure cost), or it fired so late that the
speed win vanished.

This spec moves the "is the user done typing a generation request?" decision
**fully on-device**, driven by a tiny model that runs on every keystroke with
no debounce and no network round-trip.

## Decision contract

At every keystroke the app computes:

```
score = model.scoreText(rawPromptText)              # calibrated P(finished request | text)
fused = score / (score + (1-score) * e^(-idle/τ))   # Bayesian text × idle fusion
fire  = score ≥ floor ∧ idle ≤ maxIdle ∧ fused ≥ θ
```

`score` is a property of the **text** (whole-text intent + trailing typing
state, learned, multilingual, no word-list rules). `fused` folds in observed
silence: a confident prompt fires on the very next tick; an ambiguous one
earns a short pause; junk never fires (`floor`). No debounce anywhere.

Policy (picked on validation typing sessions in the model workspace):

| constant    | value     |
| ----------- | --------- |
| `θ` (theta) | `0.85`    |
| `τ` (tauMs) | `2500` ms |
| `floor`     | `0.3`     |
| `maxIdleMs` | `8000` ms |

## Model artifact & format

|           |                                                                                                                          |
| --------- | ------------------------------------------------------------------------------------------------------------------------ |
| Format    | `pcm-fthash-mlp/1` (extendable: the format's major number is the compat contract)                                        |
| Version   | `1.0.0` (semver: MAJOR = runtime/format break, MINOR = weights retrain, PATCH = metadata)                                |
| Payload   | int8-quantized weights (base64) + scales + sizes + Platt params + policy                                                 |
| Raw bytes | **157,287**                                                                                                              |
| Gzipped   | **≈ 90,862** bytes                                                                                                       |
| Weights   | ≈ 118k params (hashed embedding pool → 57×48 ReLU MLP → sigmoid)                                                         |
| Inference | measured **19 µs / keystroke** (0.11% of a 16 ms frame); one-time load+parse 13.6 ms; worst-case 5000-char prompt 1.4 ms |

Locations (served from `public/`):

- Manifest: `/models/prompt-completion/manifest.json` (≈ 205 B)
- Artifact: `/models/prompt-completion/1.0.0/model.json`

The artifact is **data, not code** — it contains zero word lists and zero
rules. It is wheeled by self-describing tensors; `createCompletionScorer`
validates format, sizes, and tensor lengths before use.

## Caching & update semantics

Client storage is **Cache Storage** (immutable single blob — the browser's
native primitive for exactly this; same origin quota as IndexedDB, no 5 MB
localStorage ceiling).

- `manifest.json` is served `no-cache` and revalidated on every page load.
- Versioned artifacts are served `public, max-age=31536000, immutable` and,
  once installed, **never hit the network again**.
- Load (`loadCompletionModel`, a module-level singleton, kicked off eagerly
  from `usePromptCompletion` on HomePage mount):
  1. fetch manifest (`no-cache`) → current version.
  2. `cache.match(versionedUrl)` hit → parse + build scorer; done.
  3. miss → download, **verify sha256 against the manifest**, install into
     the cache, **prune** every other versioned entry for this model.
  4. manifest unreachable (offline/outage) → fall back to the newest
     previously cached version; nothing cached → feature degrades off.
- Every failure mode degrades to "no model" (no crash, no blocked typing).

**Updating the model** = bump semver in `manifest.json` (and the artifact
URL) and commit the new artifact. Clients pick it up on their next load with
a single ≈ 90 KB download only when the version changes; the versioned URL
guarantees no client is ever served stale bytes.

**Update path for this workspace**: train in `/tmp/prompt-complete-model`
(`python3 train.py`), package (`python3 package_app_release.py`), copy
`app_release/{model.json,manifest.json}` into
`public/models/prompt-completion/` with a bumped version + recomputed sha256,
and re-run the parity test.

## Integration contract

- `src/features/home/hooks/use-prompt-completion.ts` owns the model load and
  the decision engine, returning `{ modelStatus, score, complete }`.
  `complete` is the fire signal.
- `usePromptHomeController` (the prompt box):
  - fires speculative generation the moment `complete` flips true (fingerprint
    - abort-on-supersede machinery is unchanged — typing changes the
      fingerprint, the effect's cleanup **aborts the in-flight draft request,
      which propagates the cancel to the AI calls it holds open**, so nothing
      continues to be paid for);
  - a later server verdict of `blocked` or `coherent:false` tears down
    whatever speculation already started (fingerprint → null → cleanup).
- `usePromptLanguage(prompt, classificationReady)` gates the **server-side
  `/api/prompt-language` call** (language + moderation + coherence) on
  `complete`: it fires immediately when the prompt is finished, never on
  mid-typing fragments. There is no debounce.

### What was removed

- the `400 ms` debounce and the debounced effect;
- the `completion` field from `/api/prompt-language` (client + server types,
  the Groq system-prompt completion instruction, the JSON-schema field, the
  parser) — the current LLM call returns only language + safety + coherence;
- `SPECULATIVE_COMPLETION_THRESHOLD = 0.98` gating and the classification
  dependency of the speculation gate;
- the legacy rule-based `prompt-completion-detector.ts` (untracked dead code).

## Cancellation & cost

Speculation minting is cheap (draft session + one classification on
promotion), drafts never start generation until the user promotes them, and
the on-device gate removes the pre-model waste (abandoned + non-generation
firing was 100%/96% with a 600 ms debounce vs 2%/4% with the model —
`eval_sessions.py`). Superseded prompts abort their requests via the existing
`AbortController` path, which cancels the downstream AI work.

## Evidence

- **Parity**: `completion-model-runtime.test.ts` pins the installed-artifact
  scores to the Python reference over 129 exported vectors — `max |Δ = 0.0076`
  (int8 quantization), `mean 0.00058`, plus canonical high/low invariants and
  fusion math.
- **Store**: `completion-model-store.test.ts` — cache hit serves without
  download; semver bump downloads + prunes; sha mismatch refuses install;
  offline falls back or degrades.
- **Decision**: `use-prompt-completion.test.ts` — instant fire, idle fire,
  junk floor, reset-on-keystroke, degraded fallback.
- **Bench (product)**: 93.9% on the train-disjoint benchmark; session
  simulation 88% instant-fire / 0 ms p50 latency vs 600–2000 ms debounce.
- **Performance**: 19 µs/keystroke (0.11% of a frame); 13.6 ms one-time load.

## Testing

```
bun scripts/bench/bench-prompt-completion.ts
bunx vitest run --config vitest.config.ts \
  src/features/home/services/completion-model \
  src/features/home/hooks/use-prompt-completion.test.ts
```

A regression in the reference implementation shows up as a parity failure; a
regression in the caching/update logic shows up as a store-test failure.

## Future (out of scope here)

- replace `openai/gpt-oss-safeguard-20b` on the classify call with a small
  on-device translation model + OpenAI moderation baked into `sessions/create`,
  and delete the safeguard call entirely;
- an order-aware char-level GRU for the very tail of novel phrases.
