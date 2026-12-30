# Validate the final generated artifact before persistence

Date: 2026-09-25.

## Contract

Homepage and subpage generation must validate the final transformed HTML before passing it to persistence. Validation of the model's earlier response alone is insufficient because media normalization, document repair, interaction repair, and viewport runtime injection can change the artifact.

Use the existing `validateGeneratedHtml` and `partitionValidationIssues` contracts. Fatal issues reject the artifact with `FatalValidationError`. Repairable diagnostics remain nonfatal; this change does not redefine their classification or prove arbitrary UI functionality.

The homepage check runs after narrow-viewport injection and before selected-photo download tracking or `completeGeneration`. Failure follows the existing `failGeneration` path. The subpage check runs after interaction repair and before `onPageCompleted`; other successful subpages remain eligible for persistence.

## Observed verification

- `rtk timeout 5 bun /tmp/verify-runner-final-artifact.ts --corrupt`: the actual production runner receives valid controlled model HTML; a fault is injected only into the last viewport transform. Before the guard, the broken artifact reached `completeGeneration` once. After the guard, `invalid_script_syntax` caused failure, zero completion writes, and one failure notification.
- `rtk timeout 5 bun /tmp/verify-runner-final-artifact.ts`: the same runner without the injected defect completed and wrote one artifact.
- `rtk timeout 5 bun /tmp/verify-subpage-final-artifact.ts`: three valid raw responses passed initial validation. The retained broken repair artifact was then injected for one page. Final validation rejected it before its callback; valid and repairable-only siblings remained. Six real validator calls and one failure log were observed.
- `rtk timeout 5 bun /tmp/verify-runner-site-timing-production.ts`: the real runner and subpage orchestration still persisted Home, About, and Contact while recording the controlled Pricing failure and withholding an all-pages confirmation.

Provider HTTP, planner results, and persistence are controlled dependencies in these checks. They exercise production orchestration and validation, not real model reliability, live Convex writes, deployment, or whole-site timing. Browser checks of the final board artifact are separately recorded in the checkpoint evidence.

The successful runner artifact was served at the temporary `http://localhost:3000/__quality-board.html` and loaded in the existing Comet tab. Console showed no errors (six extension warnings). A native drag followed by a click in the destination to finish the pending drop moved the task into Done. The unshimmed JSDOM attempt on this artifact could not execute the viewport runtime because JSDOM lacks `window.matchMedia`; the native check exercised that runtime with the browser API available.

## Boundary

This closes a verified persistence-ordering gap. It cannot guarantee visual quality, accessibility, factual accuracy, arbitrary application semantics, or generation under twelve seconds. A runtime error not detected by the current validator remains outside this gate's proof.
