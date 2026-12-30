# Architecture Plan: Concurrent, coherent multipage generation

Status: experimental implementation under the user’s existing authorization to replace the failed generation architecture. Production promotion requires retained runtime and visual evidence.

## Goal

Generate complex websites and usable application interfaces, including separate pages and photographic/video scrollytelling, with a complete-site target of 10–12 seconds and no quality shortcut.

## Evidence and references

- Current runner publishes home before starting subpages; the final page duration is unmeasured.
- Fresh four-page Fieldwork: homepage visible in 8.788 seconds; working archive controls, but failing email validation and journal layout defects. Repairs alone do not establish the quality goal.
- Existing dedicated story director, scene builder, typed artifact and deterministic assembler are reusable; generic subpages bypass them.
- Read: specs/PRODUCT-SPEC.md; specs/generation-prompt-language-spec.md; approved specs/arch-plan/progressive-generation/2026-09-01-task-planned-progressive-generation.md; current generation-runner.ts, subpage-orchestration.ts, story-agent.ts, story-contract.ts and retained editorial prototype.
- Design references: https://www.usehallmark.com/ and https://neuform.ai/templates. Apply structure-first design and portable design-system context; no copying assets or claiming visual equality.

## Structural decisions

1. One validated site identity owns semantic colors, display/body/label fonts, spacing/type scale, brand, language and complete navigation. Page layouts remain independent. No universal page template or per-vertical branches.
2. The existing planning responsibility produces identity plus page tasks. A controlled experiment starts home and other page workers from this shared contract concurrently, removing the completed-homepage dependency. This scheduling experiment differs from the approved older homepage-style-transfer plan; do not change that approved document or promote scheduling until evidence establishes the replacement.
3. Shared chrome is assembled deterministically. Every page includes Home and its planned sibling routes, a current-page indicator, accessible mobile navigation and the same identity. Models supply page content, not competing global navigation systems. Explicit editorial-masthead, edge-nav and workspace-rail choices change chrome structure while preserving content and route semantics; each requires native viewport review.
4. Explicit story pages reuse the existing director/scene builder and deterministic runtime, with the shared palette reaching the artist before drawing and shared font/theme variables applied to the artifact. Other pages receive isolated requirements and retain page-specific layouts and functional controls.
5. Known interactive modules have a single executable owner. Typed local-draft and gallery artifacts own their controls, validation, persistence and accessible viewer behavior; visual workers supply surrounding composition and explicit slots without competing scripts. Keep functional requirements verbatim and separate from visual composition data. Promote each artifact only after its real assembled path and native browser behavior are exercised. This does not establish support for every possible application interaction.
6. Retrieve verified photos/videos once and share the inventory. Preserve credit, subject relevance, reduced-motion alternatives and video controls. Unsupported content and failed validation must remain explicit; never silently substitute a basic successful-looking page.
7. Timing distinguishes homepage availability, page persistence acknowledgements, full-page settlement and actual browser presentation. A failed or missing page never counts as complete. Preserve the existing early homepage checkpoint while measuring the current path. No silently truncated page inventory.

## Interfaces and data flow

Brief + language + reference direction → identity/page planner, with media retrieval concurrent → validated identity + page tasks + verified media → parallel page workers → shared assembly and validation → independent persistence acknowledgements → full-run summary.
Story workers consume scoped narrative tasks and identity; ordinary workers consume their own requirements. The existing declarative backend contract and the approved backend-task/finalization requirements remain active; this UI experiment does not claim backend completion.

## Implementation and verification scopes

- Measurement: isolated state machine and actual runner callbacks; test out-of-order completion, write failure, missing pages and cancellation. Then observe real complete-site logs.
- Identity/chrome: strict schema and safe deterministic renderer; exercise distinct editorial, commerce and workspace identities plus malformed inputs. Verify matching tokens/navigation across independently authored home, archive, story and contact, at desktop/mobile widths.
- Page execution: reuse specialist story assembly and existing ordinary-page provider layer with scoped tasks. Controlled model fixtures prove fan-out and failure boundaries before real provider runs.
- Promotion: compare retained realistic multipage, story, commerce, editorial and app outputs. Check working controls, no missing pages, relevant imagery, responsive layout, keyboard/reduced-motion behavior, console failures and complete-site latency. Compile/typecheck alone is insufficient. Promote one proven path, without environment flags or a retained legacy runtime lane.

## Boundaries

No production quality or latency improvement follows merely from this plan or a parser test. External provider variance, late media loading and backend delivery remain measured risks. No new packages, build/dev server, deployment, commit or push is required for isolated experiments. Preserve unrelated working-tree changes.
