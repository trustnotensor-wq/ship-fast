# Fixed global prompt character budget

The Kimi feedback synthesis worker and manual promotion tool share one fixed
maximum size for each global prompt block. A stricter explicit synthesis
baseline still lowers that block's allowed size.

The immutable initial counts come from
`~/.local/share/ship-fast/quality-loop/2026-10-17/rating-trigger-proof/live-worker-proof/provider-proposal.json`
at `batch.beforeBlocks`:

| Block     | Initial characters | Fixed maximum (`floor(initial × 1.4)`) |
| --------- | -----------------: | -------------------------------------: |
| universal |              4,198 |                                  5,877 |
| design    |              2,424 |                                  3,393 |
| mobile    |                346 |                                    484 |
| prevent   |              3,010 |                                  4,214 |
| images    |              2,412 |                                  3,376 |

This ceiling is global because the worker's source-derived current blocks are
not a durable historical baseline. Before this policy, `prevent` grew from
3,010 to 3,328 characters after source guidance was added, which would have
raised its source-relative maximum from 4,214 to 4,659. Re-reading changed
source as the baseline on each synthesis or promotion would let successive
edits expand their own future allowance.

`maxGlobalBlockCharacters` applies the fixed ceiling and the supplied baseline's
existing 1.4× limit, taking the smaller result. The synthesis prompt, response
validator, and manual promotion check use this same calculation. Prompt source
changes do not raise the fixed maximum.

Native `bun run typecheck` passed. An offline operational check observed the
actual synthesis request advertising a 4,214-character prevention limit even
with the larger current source as its supplied baseline. A 4,215-character
replacement was rejected by both synthesis response validation and promotion;
promotion wrote zero files. All five ceilings stayed fixed when supplied
baselines were tripled, and a smaller explicit baseline retained its stricter
limit. The two intercepted request fixtures made zero provider calls.

Evidence: `live-worker-proof/reviewed-prompt-and-budget-verification.json` under
the retained proposal's evidence directory. This proves enforcement, not the
quality of a future Kimi proposal or generated website.
