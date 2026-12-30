# Static reading-fragment acceptance guard

Date: 2026-09-25. This is a narrow addition to [planned subpage navigation](planned-subpage-navigation-2026-09-25.md), not a complete interaction or content-quality validator. That earlier specification is unchanged.

## Observed failure

The retained generated Projects page at `/tmp/multipage-ui-current-projects.html` contains four “Read more →” links to `#project-a`, `#project-b`, `#project-c` and `#project-d` without corresponding static targets. These hash links were outside the earlier page-route audit. Parent native inspection reported ineffective reading actions; the source audit independently identifies the four absent targets.

## Contract and limits

The existing static navigation audit additionally diagnoses a missing nonempty fragment target when its link text starts with the bounded English reading patterns: `Read`, `Continue reading`, or `View [the/full] article/essay/story/post`. It recognizes exact and URL-decoded IDs and legacy named anchors. Links in templates, downloads, bare `#`, other labels and malformed fragment encodings do not become missing-fragment failures.

Any authored executable script anywhere in the document, an inline event handler, or a recognized action binding on the anchor/ancestor makes an absent reading target **unverified**, rather than proving it broken. Non-executable JSON scripts and marked host storage/interaction runtimes do not mask the check. Other executable host scripts can still make the document ambiguous; this deliberately conservative gate is not comprehensive. It does not execute handlers, infer dynamic content, cover every language, or inspect cross-page fragments.

An existing target is accepted regardless of its prose depth or whether the target provides the promised reading experience. The guard therefore proves only a bounded absence finding; it does not prove substantive content, accessibility, click behavior or premium quality.

Missing-fragment diagnostics use the existing single navigation correction attempt alongside unknown page destinations. Both attempts retain the original brief, homepage, media inventory and route contract. Corrected output repeats the existing media normalization, HTML repair and final validation path. Persistent failures withhold that page from its persistence callback; valid siblings can still persist. There is no silent target insertion, guessed remapping, or second correction budget. Existing provider retries remain separate, and correction adds latency.

## Module evidence

Parent ran the production-module fixtures below; the architecture agent inspected their result files and current production source for this specification.

| Command                                                                                                               | Observed result                                                                                                                                                                                                                                                                                                                                                                           |
| --------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rtk timeout 5 bun --tsconfig-override <repo>/tsconfig.json /tmp/verify-planned-site-reading-fragments-production.ts` | Four real missing targets diagnosed; 15 conservative boundary cases and four reading-label variants passed. Non-executable JSON did not mask an absent target.                                                                                                                                                                                                                            |
| `rtk timeout 5 bun --tsconfig-override <repo>/tsconfig.json /tmp/verify-subpage-reading-fragments-production.ts`      | Controlled correction: four calls across three pages, three callbacks, four supplied substantive targets, original reading links/images retained. Persistent invalid Projects withheld while Studio/Contact persisted. Valid pages used three calls total; syntax revalidation and cancellation withholding passed. Only engine `generateText` mocked; real media/HTML pipeline executed. |

Results: `/tmp/planned-site-reading-fragments-production-result.json` and `/tmp/subpage-reading-fragments-production-result.json`. Controlled corrected artifact: `/tmp/reading-fragments-corrected-projects.html`. The fixture's supplied substantive content is not evidence that the guard requires or a live model reliably produces such content.

## Live provider outcome: correction failed

Parent ran `/tmp/probe-project-reading-live.ts` through actual production orchestration with a real provider for Projects. Studio/Contact and retrieved assets were retained inputs; persistence was local files, not Convex.

`/tmp/project-reading-live-result.json` records two Projects calls (5428.44 ms and 4828.29 ms), 10289.76 ms total, and writes only for `/studio` and `/contact`. Parent inspection found remaining unplanned nested routes after correction; Projects was withheld. Raw responses are `/tmp/project-reading-live-response-1.html` and `/tmp/project-reading-live-response-2.html`.

This demonstrates a failed recovery and withheld invalid page, **not successful complete-site generation**. The module fixtures do not establish whole-site timing, fresh native browser behavior, Convex writes, meaningful long-form content or premium layout quality. No production coordinator promotion follows from this evidence.

## Implementation

- [Audit](../../src/features/generation/server/planned-site-navigation.ts)
- [Existing correction loop](../../src/features/generation/server/subpage-orchestration.ts)
