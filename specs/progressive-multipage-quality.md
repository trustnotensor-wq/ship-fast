# Progressive multipage generation quality

## Contract

On 2026-09-27 the user specified high-quality multipage output and clarified the timing requirement: **first page within 10 seconds; remaining pages progressively**. This supplements `specs/PRODUCT-SPEC.md` and `specs/generation-prompt-language-spec.md`; it does not weaken their visual, accessibility, interaction, or validation requirements.

Ordinary website briefs receive a bounded page plan even when they do not literally contain “website”. Explicit page lists and explicit single-page navigation take precedence. Self-contained algorithmic tools retain their existing detection. Homepage navigation must expose the planned routes. Matching subpages preserve the site's visual identity and preferred language and arrive independently through the existing persistence callback.

Optional LLM page planning has a five-second abort signal and still overlaps homepage generation. The existing candidate count, quality gates, generation failure deadlines and parallel subpage architecture are unchanged. No additional serial model request is introduced.

The mobile layout runtime must preserve authored navigation toggles. It must not force a controlled collapsed menu or its duplicate desktop links visible over the page. Hidden navigation without a recognized controller retains the existing reveal fallback.

## Implementation

- `src/features/generation/server/subpage-orchestration.ts`: bounded default page planning, planner cancellation, language instructions, document language fallback and mobile runtime parity for subpages.
- `src/features/generation/server/navigation-scope.ts`: explicit visible links for each planned route; preserve section-navigation requests.
- `src/shared/narrow-viewport-runtime.ts`: recognize explicit `aria-controls` panels and authored DOM class toggles before revealing hidden navigation.

## Observed evidence

The local harness `/tmp/shipfast-multipage-quality-check.ts` called the production `runPlaygroundGeneration` with real providers and stock media. Persistence callbacks wrote HTML and timing evidence locally; no production database, Slack notification, deployment or session API was exercised.

Five category runs after the explicit route-link instruction:

| Brief                           | First artifact persisted | All five subpages persisted | Under 10 seconds |
| ------------------------------- | -----------------------: | --------------------------: | ---------------- |
| Fjord House hotel               |                    8.44s |                      18.76s | Yes              |
| Form House fitness studio       |                    7.57s |                      18.25s | Yes              |
| Mira Clay portfolio             |                   16.67s |                      26.55s | No               |
| Northstar SaaS dashboard        |                   10.08s |                      18.72s | No               |
| Maison Olive restaurant, French |                    9.84s |                      20.54s | Yes              |

Portfolio needed the existing validation reattempt after both initial candidates were rejected for template/JSX leakage. The failed raw candidates were not retained, so their exact contents are not established. Discriminating probes of the actual validator accepted ordinary JavaScript template strings inside scripts and rejected raw JSX/template leakage in markup. Validation was not weakened to meet timing.

After the final generic-brief default and mobile changes, the brief “A boutique hotel in Norway called Fjord House, with refined editorial typography, atmospheric photographs, useful room descriptions, and a local reservation enquiry.” produced a homepage in **8.53s**, with `/about` and `/contact` links, followed by five subpages by **18.58s**. One candidate was rejected; the other succeeded without an additional round. Evidence: `/tmp/shipfast-multipage-generic-confirmed.log` and `/tmp/shipfast-multipage-quality-generic-confirmed/`.

Direct production-function calls also observed:

- Ordinary hotel brief → `/about`, `/contact`.
- Calculator and explicit single-page website → no automatic subpage plan.
- Explicit `Pages: /, /rooms, /book` → `/rooms`, `/book`.
- Already-aborted page planner → empty refinement in approximately 0.54ms.

Comet rendered the generated hotel artifact at desktop and in a 390px iframe. Desktop links exposed `/about` and `/contact`; images loaded. A mobile defect was reproduced: the old reveal attributes forced the authored menu open. With the revised runtime, the panel began hidden, opened on its actual button click, and closed on the next click. The 390px document had 390px scroll width and no broken images. Screenshot: `/tmp/shipfast-quality-mobile-fixed.png`.

## Acceptance boundary

**The full quality-and-speed requirement is not yet met.** Three of the five category samples met the first-artifact target; this is not a population latency guarantee. These timings end at a local persistence callback, not a user's first browser paint, and exclude real persistence/subscription/render latency. The category batch preceded the final generic fallback and mobile fix; the final hotel run exercised those changes together.

Some subpages omit links to sibling routes introduced only by LLM refinement; those existing warnings remain visible. Named-control checks also fail on some generated candidates. Desktop/mobile inspection of one hotel cannot establish accessibility, interaction correctness or premium visual quality across all generated sites. Hindi/Malayalam output, live session navigation/persistence and deployed behavior remain unverified. Local evidence under `/tmp` is not a permanent artifact archive.
