# Generated interaction repair: drag intent

Date: 2026-09-25. Scope: `repairInteractiveCompleteness` in `src/features/generation/server/html-validation.ts`.

Generated board repair must emit executable JavaScript and attach its fallback only when the document establishes drag intent. Ordinary editorial sections, image stages, columns, and cards must retain their normal behavior.

## Observed defects

The emitted board and card selector declarations contained commas between concatenated strings, producing `invalid_script_syntax`. After restoring valid declarations, the runtime inspected its own marked script and incorrectly concluded that authored drag handlers already existed. Excluding that script exposed a further false positive: an ordinary `.lm-stage` received drop listeners and an editorial `.feature-card` became draggable.

## Behavior

- Serialize the board selector as one JavaScript string. Board/card selector declarations must parse.
- Exclude scripts marked `data-ship-fast-interaction-runtime` when detecting authored drag handlers. Preserve authored handlers.
- Recognize explicit `data-droppable`, `data-drop-zone`, or `data-sortable` targets, or exact board-specific class tokens. Generic substrings such as `stage`, `column`, `lane`, or `card` alone do not establish a board.
- Recognize an explicit draggable element independently of attribute quote style.
- Repeated repair retains one marked interaction runtime.

## Verification observed this session

`rtk timeout 5 bun /tmp/verify-interaction-repair-dnd.ts` exercised the production repair with a two-column release board and one task. Before the change it returned `invalid_script_syntax`; after the change it returned no fatal validation issues.

`rtk timeout 5 node /tmp/verify-interaction-repair-dnd-runtime.mjs` executed the emitted scripts and moved “Review responsive navigation” from Ready to Done, restoring opacity afterward, with zero script errors.

`rtk timeout 5 bun /tmp/prepare-lead-drag-boundary.ts` and `rtk timeout 5 node /tmp/verify-lead-drag-boundary.mjs` exercised eight production-repaired documents. Explicit drop/sortable targets, single-quoted attributes, and kanban columns moved the task. Authored handlers ran once each. Repeated repair retained one runtime. Image stages and editorial cards received no drag bindings. All scripts executed without JSDOM errors.

In the existing Comet window, `http://localhost:3000/__quality-board.html` loaded the final emitted selector and a native drag moved the task into Done. DevTools then reported `parent: "done"`, `opacity: ""`, `draggable: true`, and `dragover`/`drop` listeners on the destination. On `http://localhost:3000/__quality-lead-owned.html`, DevTools reported no stage listeners, zero draggable elements, and both independent sibling sections preserved.

These URLs are temporary local review artifacts. Native screenshots were inspected in-session; screenshot bytes are not part of the retained archive.

## Boundary

This verifies the production repair function and its emitted runtime, including a native browser gesture. It does not establish universal generated-app correctness, keyboard/touch drag support, backend persistence, provider reliability, production deployment, or a 12-second whole-site guarantee. The surrounding lead-media composition remains an isolated experiment.
