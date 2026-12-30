# Shared-prompt palette consistency: bounded regression replay

## Result

**Not promoted.** The new page has a readable reservation button and was
preferred by an independent blinded screenshot reviewer. It also changes the
brief's £65 day ticket to **£65 + VAT**, so it fails the predeclared requirement
to preserve the brief's facts. A favorable visual preference does not override
that failure. No production prompt or existing product requirement changed.

This follows the [retained-render diagnosis](shared-prompt-decorative-space-render-audit-2026-10-18.md).
That diagnosis established a real palette mismatch: the retained page defines
`ember` but uses `bg-amber text-midnight` for its reservation controls. Their
background stays transparent while the text matches the dark page background.
Replaying the existing production `repairTextContrast` helper on that exact
HTML leaves it byte-identical, with no fixes. This is evidence about the helper,
not an end-to-end production generation.

## Candidate and protocol

Only the design block changed, from 2,424 to 2,521 characters. Exact replacement:

```text
Before: domain-metaphor palette tokens (bg/fg/line/acc/mut — coffee=cream/bean, space=void/amber) and fontFamily
After: domain-metaphor palette tokens (bg/fg/line/acc/mut) and fontFamily — custom color utilities must resolve to declared theme values; keep token names identical in config, markup, and hover/focus variants
```

The experiment reused the exact retained failing HTML and its saved preparation,
brief, and context. It generated **one** new page with the normal two-writer
Mercury race. The four other prompt blocks were identical in both arms.
Both arms retained the earlier **unpromoted** 3,525-character prevent block;
this is a known-failure regression replay, not a current-production comparison.
The retained baseline was not regenerated or selected from a fresh batch.

| Frozen input                        | SHA-256                                                            |
| ----------------------------------- | ------------------------------------------------------------------ |
| Retained failing HTML               | `80bbacc05dee38e829df69512fdea72f65a1dc8c022d731c03d11d2752746072` |
| New HTML                            | `71f806efd56747891289eab6aabcf8dafe0aa161b654ba5a8cb8a7df6a7711ce` |
| Saved preparation file              | `8869c9b67808684e2fec443dcdbe83aa321ad7209c850a430ba023dafd267bb6` |
| Trial baseline blocks               | `ebaa4cbca32066cea591c8dce71d81fb0603e67ba6f3a50a377cc6532f65affb` |
| Trial candidate blocks              | `5f42198a884d397aab913b73d57e2540e62dc2259ed136d983772bb74cfd74fe` |
| Separately frozen production blocks | `5159e650d3d8a4c4c43341d141b9e14d357d4a30670b321209c27a6168ae6ecd` |

Generation source was `2dc0f48fe7ac704d233397f2e48809b811dfdb63`.
Its `src/` and `scripts/` contents were verified identical to the earlier
baseline source `991d2ec9a5318b179fd9a9168fc4fad6d2965358`; intervening commits
only recorded evidence. The private driver SHA-256 was
`2600c2fef47a4387bdb62ba9074c6f81411470f072a9d08451a0be85d6c451d5`.
The manifest retains file hashes; generation metadata separately hashes
trimmed prompt/context strings and parsed/reserialized preparation. These
representations have different hashes without changing the frozen inputs.

Each arm received one primary Browserless request. The capture wrapper reused
the frozen canonical function, then waited five seconds naturally and captured
the same offsets again. It did not force styles or finish animations. Both
pages used 1,280 × 800 viewports, loaded fonts, no images, and four settled
frames. Recorded geometric coverage was 3,008/3,008 pixels for the baseline and
2,885/2,885 for the candidate; horizontal scroll width was 1,280 for both.

The settled PNGs were copied to anonymous Page P and Page Q folders. A fresh
read-only reviewer received only the brief, review criteria, and all eight
images. Page P was the retained baseline; Page Q was the new candidate.
The reviewer did not receive prompt wording, source, identities, or DOM styles.

## Observed outcome and limits

- The baseline's two reservation controls remain dark text on a transparent
  background, with opacity 1. Its computed text color is `rgb(10, 16, 24)`,
  matching the body background. The blinded reviewer saw fields without a
  visible reservation action.
- The candidate defines and uses `amber` consistently. Its visible `Reserve
Spot` button has `rgb(11, 17, 32)` text on `rgb(245, 158, 11)` background,
  opacity 1, and 172 × 46 bounds. It has one reservation button; the protocol
  did not require copying the baseline's control count.
- The reviewer preferred Page Q with moderate-high confidence, citing its
  readable action and clearer creative-technology identity. Both pages show
  the date, Watershed/Bristol, four timed agenda entries, and three speaker
  profiles in source. One candidate agenda entry is arrival/coffee, so the
  count does not independently establish four substantive sessions.
- The candidate's middle speaker name and role straddle a screenshot boundary
  and are not fully legible in the supplied frames. Source contains `Marcus
Thorne` and `Lead Engineer, Aether Labs`; that does not prove those details
  were visible to the screenshot reviewer. Geometric coverage is not proof
  that fixed navigation leaves every content pixel unobscured.
- The visible **+ VAT** is an invented price qualification, not illustrative
  speaker/program detail authorized by the brief. It prevents a passing
  no-regression result, even though the target button defect is absent.
- No reservation was submitted. Mobile behavior, hover/focus states,
  production-baseline transfer, repeatability, and future website-quality
  gains remain **Not proven**. Sampling variation prevents attributing the
  button improvement causally to this single prompt change.

## Spend boundary and decision ledger

The one-shot process exited 0 after **35.483 seconds**. It attempted exactly
four provider POSTs: two Mercury writers and two primary Browserless captures.
Both writer responses reached HTTP 200; one body was aborted when the other
writer won. Both captures returned HTTP 200. The network guard recorded no
denied extra requests, fallback, synthesis, JeV, or paid judge requests.
Generation took 12.288 seconds, with zero repair, regeneration, seam repair,
or block rewrite. No replacement page was generated.

The winner's provider response reports **$0.00081334**. The cancelled writer's
usage and Browserless billing were not established, so this is not the total
cost. Aggregate generation metadata includes usage from the reused saved
preparation and must not be reported as this run's billed calls or spend.
An earlier launch stopped before its started marker or any network request
because the configured Browserless host lacked a URL scheme; host normalization
was corrected before the single paid run.

| Tried                                                          | Evidence                                                                                     | Outcome                                                                                             | Boundary                                                                                         |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Replace palette examples with exact token-consistency guidance | Frozen inputs, request receipts, eight settled PNGs, DOM styles, independent blinded verdict | Target control readable; visually preferred; reject promotion because the £65 ticket acquired + VAT | One retained-failure replay under an unpromoted prevent block; no causal or global quality claim |

Private evidence:
`~/.local/share/ship-fast/quality-loop/2026-10-18/palette-regression-replay/`.
It retains the exact driver, manifest, HTML, raw responses, request ledger,
generation metadata, capture metadata/PNGs, anonymized review inputs, mapping,
and final disposition. No further paid calls were made for this decision.
