# Authored interaction ranking and prototype boundaries

Date: 2026-09-25. Status: narrower production ranking signal; mocked runner selection observed and selected counter artifact exercised in Comet.

This specification records a focused generation-quality change and a separate, unpromoted dispatcher experiment. It supplements [generated UI runtime quality](generated-ui-runtime-quality.md) and [generated app CRUD guidance](generated-app-crud-guidance.md). It does not change approved product acceptance criteria or certify arbitrary generated behavior. The documentation agent inspected the helper and runner wiring. The architecture agent subsequently executed the runner selection fixture and local overhead measurement described below. Browser results are attributed to the parent operator; the architecture and documentation agents did not independently control the browser for this verification.

## Production ranking change

[`authored-interaction-evidence.ts`](../src/features/generation/server/authored-interaction-evidence.ts) exports `hasAuthoredInteractionEvidence`. [`generation-runner.ts`](../src/features/generation/server/generation-runner.ts) uses it in `scoreCandidate` while retaining the existing `real_interactivity` check name. The check also excludes a candidate with an `unresolved_reading_action` issue.

The helper parses actual HTML and executable JavaScript rather than treating the mere presence of a script as interaction evidence. It recognizes narrowly described authored event attributes, parsed listener/property registrations with syntactically nonempty callbacks, compiled static registrations tied to actual elements, native destinations/forms, and resolved explicit framework targets. It excludes inert data scripts, comments, constant-only scripts, empty callbacks, unresolved callback references in parsed registrations, and recognized owned repair runtimes from the corresponding evidence paths.

This is a ranking signal, not a new fatal rejection rule. Here, “excluded” means that a tested shape does not earn this evidence signal; it does not mean the entire candidate is rejected. The name `real_interactivity` is retained for compatibility and must not be presented as behavioral certification.

## Observed helper evidence and integration boundary

The parent ran `/tmp/verify-authored-interaction-evidence.ts`: 27 scratch cases passed, including six old false-positive shapes that now return false. The production helper and its `scoreCandidate` call were inspected for this record.

The architecture agent ran `rtk timeout 5 bun /tmp/verify-runner-authored-interaction.ts`, then the parent independently reran it. This exercises actual `runPlaygroundGeneration` with mocked provider/media responses and a captured `completeGeneration` callback. Both candidate documents have identical visible HTML. One contains an authored counter click listener; the other contains longer inert JSON and comments. All score checks except interaction evidence match. The runner made two mocked model calls, selected the authored candidate at score 9 over the inert candidate at score 8, and invoked `completeGeneration` once with the authored source. Under the previous script-presence criterion both candidates would score 9, so the existing length tie-break would select the longer inert document. No external provider was called.

The parent served that persisted selected source in the existing Comet session. The parent observed the counter change from 0 to 1 after mouse activation and from 1 to 2 after keyboard activation. This establishes the selected fixture's counter behavior in that browser observation; it does not establish fresh model output quality, arbitrary app behavior, or live generation latency.

The architecture agent separately measured 100 calls to the production helper against `/tmp/atlas-crud-fresh-2026-09-25.html` using a bounded `rtk timeout 5 bun -e` invocation. The retained document was 41,272 bytes. All calls returned positive interaction evidence; measured total was 168.37 ms, mean 1.684 ms, median 1.304 ms, 95th percentile 3.092 ms, and maximum 14.231 ms. This is the actual retained-artifact path, including possible early returns; it is not a worst-case AST parsing bound, full runner benchmark, or browser timing.

A positive result establishes only recognized static wiring or native-control evidence. It does not execute callbacks, prove a registration is reached, resolve every receiver or lexical scope, establish callback side effects, or validate business semantics. Dynamic markup, external scripts, complex callback resolution and CSS visibility are not comprehensively established. Atlas still returns positive wiring evidence while its all-record total, requested due date, naming, navigation and mobile defects remain. Those failures remain acceptance failures.

## Separate inert-dispatch prototype — NOT PROMOTED

The parent exercised a scratch dispatcher with manually supplied inert event markup. This experiment does not implement a general conversion from authored inline attributes or JavaScript-generated templates. No production dispatcher change or CSP relaxation is recorded here.

In both strict and permissive Comet fixtures, the parent observed 19 actions, one property handler call, one separate listener call, and one submit call. Cancellation, input and change cases passed. Three unknown handler bodies remained unresolved; the prototype did not fabricate replacement behavior or certify arbitrary JavaScript expressions.

The strict fixture's overall verdict was **FAIL** because its full violation list included a Comet font-src block for a font from `frontend-cdn.perplexity.ai`. There were no script violations in that observation. The permissive fixture was **PASS**. The unrelated font failure is retained rather than relabeling the entire strict fixture as passing.

The prototype preserves the distinction between property-assigned handlers and independent listeners. Broader promotion requires evidence for transformation, event delivery, cancellation and preservation of authored handlers under the actual generated-document path. The current evidence provides no permission to use eval, a Function constructor, loosen CSP, add allow-same-origin, silently discard unsupported authored handlers, or rewrite JavaScript templates with a broad regular expression.

## Acceptance status

The new helper narrows one ranking signal and has reported focused fixture coverage. It does not establish complete generated-app functionality, a safe general dynamic-handler converter, fresh production browser behavior, or a universal quality/latency guarantee. The mocked runner selection and parent-observed counter activation are established only within the fixtures above; the inert dispatcher remains unpromoted.
