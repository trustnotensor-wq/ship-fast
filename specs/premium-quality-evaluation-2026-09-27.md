# Premium generation evaluation — 2026-09-27

## Acceptance contract

The user reiterated that generated websites must be premium quality. The previously clarified target remains: first page within 10 seconds, with matching subpages delivered progressively. Basic structural checks do not establish premium visual quality. No existing product requirement is changed by this evaluation.

## Results and decisions

| Experiment                                                                                                                                   | Observed result                                                                                                                                                                 | Decision and boundary                                                                                                                                           |
| -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Restore historical visual/craft guidance, loosen conflicting typography constraints, request complete reading journey; Gemini 3.1 Flash Lite | Hotel first artifact 8.46s, five subpages by 17.73s. Browser inspection still showed a basic hero/rooms/enquiry structure. Portfolio failed all candidates on JSX leakage.      | Not promoted; quality and reliability bar unmet.                                                                                                                |
| Same prompt, explicit literal HTML serialization                                                                                             | Portfolio first artifact 7.17s, five subpages by 15.95s. Artifacts valid, but visual inspection did not establish premium quality.                                              | Useful hypothesis for output reliability; one successful sample is insufficient for promotion.                                                                  |
| Same prompt, GPT-OSS-120B                                                                                                                    | Hotel first artifact 4.91s, five subpages by 14.78s. Comet showed a generic full-photo hero, room cards and enquiry form; extra emitted routes also exceeded the five-page cap. | Not promoted; speed alone is insufficient.                                                                                                                      |
| Gemini 3.8 Flash                                                                                                                             | Provider returned HTTP 404, explicitly “Model blocked by guardrail”. The check after the user said they would enable it returned the same rejection.                            | Evaluation blocked. No account restriction changed or bypassed.                                                                                                 |
| Gemini 3.7 Flash and GLM 4.7                                                                                                                 | Provider returned HTTP 404, explicitly “Model blocked by guardrail”.                                                                                                            | No usable output; not evaluated for quality.                                                                                                                    |
| Production prompt plus serialization instruction only                                                                                        | Portfolio first artifact 78.38s, five subpages by 88.10s.                                                                                                                       | Fails timing. The single production prompt edit was reverted; it was not promoted. This observation does not establish that the instruction caused the latency. |

No production model change or premium prompt replacement was retained from these experiments. Earlier progressive-multipage and mobile-navigation changes remain separate work.

## Confirmed defect

Three retained rejected portfolio candidates placed array `.map()` expressions, JSX attributes and interpolation directly in the HTML body. One constructed image URLs by incrementing photo IDs. Running the production validator on those exact files confirmed real malformed output, not an ordinary JavaScript-template false positive. Validation gates were preserved.

## Reproduction and evidence

- Evaluation harness: `/tmp/shipfast-premium-check.ts`; prompt variant: `/tmp/shipfast-premium-prompt.ts`.
- The harness uses the production `runPlaygroundGeneration`, real provider/media calls and local file persistence. It does not call session creation, production persistence or Slack notification paths.
- Alternative models are passed as explicit harness arguments and substituted only in evaluation requests. The runner's model label in logs/usage still names its original default; `EVAL_MODEL` records the actual substituted request model. Those labels must not be treated as proof of the requested provider model.
- Failed raw candidates: `/tmp/shipfast-multipage-quality-premium-portfolio-traced/raw-0.html`, `raw-1.html`, `raw-2.html`.
- Logs: `/tmp/shipfast-premium-hotel.log`, `/tmp/shipfast-premium-portfolio-traced.log`, `/tmp/shipfast-premium-portfolio-serialized.log`, `/tmp/shipfast-premium-oss.log`, `/tmp/shipfast-premium-flash38-enabled.log`, `/tmp/shipfast-premium-production-portfolio.log`.
- Browser captures: `/tmp/shipfast-premium-oss-top.png`, `/tmp/shipfast-premium-portfolio-serialized.png`. Comet's existing tab was used; screenshots are visual evidence of individual samples, not broad quality acceptance.
- Historical guidance was inspected in `ef18222dd922` before experimenting; its earlier functional checks did not prove premium quality within this deadline.

The `/tmp` files are local evaluation evidence, not a permanent archive. Premium quality, consistent ten-second first-page delivery, and an end-to-end live session run remain **unverified**. Gemini 3.8 evaluation is pending access through the existing OpenRouter guardrail.
