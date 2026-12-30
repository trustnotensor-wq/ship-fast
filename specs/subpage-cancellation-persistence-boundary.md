# Subpage cancellation and persistence boundary

## Problem and scope

A live local-file generation probe reported its Projects page missing when its 26-second deadline expired, then wrote that page after the report. The parent observed the late callback at approximately 26.021 seconds. The retained report settled at 26,004.542 ms, records an AbortError for the Projects transport, and omits Projects; the Projects HTML file also exists. Both artifacts are retained rather than rewriting the report as an on-time success.

The correction is confined to `generateSubpagesInParallel`. Cancellation must prevent a not-yet-started page completion callback from receiving late generated output. It does not undo persistence already in flight or make a timed-out site complete.

## Behavior

- Check the caller signal before each page begins work, so an already-cancelled request does not dispatch that page's provider call.
- Check the caller signal after provider generation returns. If cancellation happened while the provider was pending, discard the returned output instead of proceeding toward persistence.
- Check again immediately before `onPageCompleted`, after the existing repair and final validation pipeline.
- Keep parallel `Promise.allSettled` failure isolation, successful-page return shape, existing validation and repair behavior, and ordinary successful callbacks unchanged.

The guard is a cancellation observation boundary, not a transaction rollback. A callback invoked before cancellation may already be committing data; this change cannot retract it. Provider-side computation, billing, or network cancellation is not guaranteed by a local signal check. Completion/status meanings, backend schema and timeout budgets are unchanged.

## Evidence observed on 2026-09-25

The parent executed `/tmp/verify-subpage-abort.ts` against the production orchestration export with retained complete Contact HTML and a controlled provider. The valid path made one model call, invoked one completion callback and returned one page. Cancellation before invocation made zero model calls, zero writes and returned no pages. A controlled provider that cancelled the signal before returning made one call, zero writes and returned no pages. The fixture blocked unexpected network access. These are actual orchestration checks with controlled dependencies, not a fresh live provider or backend persistence run.

The preceding live probe used the actual runner and providers but local-file persistence callbacks. Home was saved at 8,047.825 ms, Contact at 13,549.908 ms and Studio at 15,051.267 ms. Its snapshot at 26,004.542 ms reported Projects missing; the parent separately observed the late Projects callback and retained file. The homepage `completed` result did not mean every page had completed. No browser presentation or complete-site 10–12-second acceptance was established.

The live failure artifacts are pre-correction evidence. No fresh model run after these cancellation checks is claimed here. Evidence resides in the local Git-ignored `artifacts/complex-composition-2026-09-25/` archive. Existing approved product specifications are unchanged.
