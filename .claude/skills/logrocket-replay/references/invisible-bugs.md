# Defects logs cannot catch

Every item here produced a session with **no exception, no failed request, and
no console error** — or produced one of those *and* the page was still visibly
broken. A frame is the only proof.

Read the frame before believing any `watch` summary. Each entry gives the
**visual signature** — what to look for in the PNG.

---

## 1. Stacking and paint order

### Overlapping elements
- **Signature:** two pieces of text occupying the same pixels; a wordmark,
  logo, splash or backdrop drawn *over* a modal's own heading or buttons.
- **Why logs miss it:** both elements are in the DOM, both "rendered", no error.
- **Usually:** a full-screen splash/loader/overlay left mounted at a `z-index`
  above the dialog it should sit behind; a `fixed` inset-0 backdrop without a
  matching `z-index`; portal rendering into a container that creates a stacking
  context.
- **Confirm:** the modal's own heading is still in the frame but not legible
  because something is painted over it.

### Backdrop above content, dialog below
- **Signature:** page is dimmed and unclickable, but no dialog is visible — or
  the dialog is visible *behind* the dim layer.
- **Confirm:** user clicks repeatedly and nothing responds; there is no visible
  focusable control under the cursor.

---

## 2. Content that is present but invisible

### White-on-white / transparent text
- **Signature:** a labelled control where the label or value is a blank
  rectangle. Input present, text absent.
- **Why logs miss it:** the DOM node has the right text content and the value
  is set. Only computed colour is wrong.
- **Usually:** a theme token resolving to the surface colour; `text-transparent`
  with no gradient; `opacity-0` left on after an enter animation; a CSS variable
  undefined at that scope so the property falls back to inherit.

### Unstyled native control
- **Signature:** a default white/grey OS input or button sitting inside a dark
  themed panel — visibly foreign, often with placeholder text that does not
  match the design.
- **Why logs miss it:** Tailwind preflight reset plus a missing class leaves a
  valid, focusable, correctly-sized input. Nothing errors.
- **Confirm:** compare against sibling controls in the same frame — if one is
  styled and its neighbour is not, it is a missing-class bug, not a design.

### Empty state that reads as broken
- **Signature:** a panel-sized hole where content should be — no copy, no
  illustration, no skeleton. Reads as a load failure even when it is a valid
  empty state.
- **Confirm:** distinguish from a skeleton by the absence of shimmer/placeholder
  geometry.

---

## 3. Data that never arrives, silently

### Preview / iframe / canvas stuck on a placeholder
- **Signature:** a large region showing a diagonal-stripe or dotted placeholder
  pattern, or a blank rectangle, while the surrounding chrome (sidebar, toolbar,
  header) is fully loaded.
- **Why logs miss it:** the failure is upstream. The image/snapshot endpoint
  returns 503/404, the client swallows it, the placeholder simply stays.
- **Confirm:** `net <recordingID> <sessionID> --min-status 400` for that session
  and look for the asset endpoint. Verified: blank striped canvas in
  `/generate/kh73j74svdc1azyczhtqdh15ws8fj41x` correlated with `503` on
  `/api/images/<sessionId>`.
- **Usually:** no error boundary around the media element, and no terminal state
  for the placeholder.

### Skeleton that never resolves
- **Signature:** shimmer persists far longer than the operation could take, or
  forever.
- **Confirm:** the age of the pending request in the HAR. Do **not** use
  `sessions` `durationMs` against keyFrame timestamps — those two clocks
  disagreed in 10 of 32 sessions. Diff `manifest[].videoTime` instead.

---

## 4. Copy and state contradictions

### Two states shown at once
- **Signature:** a heading that says one thing and subtext that says the
  opposite. Verified: heading *"We couldn't finish building this website"* with
  subtext *"Generation cancelled"*.
- **Why logs miss it:** both are legitimate strings from two different states;
  the component rendered both.
- **Usually:** a failure branch rendering over a still-mounted status branch, or
  two independent sources of truth for one piece of state.

### Error copy that does not match the error
- **Signature:** generic or wrong-message failure text — a network timeout shown
  as a validation error, a 403 shown as "something went wrong".
- **Confirm:** match the visible copy against the actual response status in the
  HAR.

### Placeholder leaking to the user
- **Signature:** real content fields showing `undefined`, `null`, `[object Object]`,
  `Lorem ipsum`, `TODO`, or a raw model name.

---

## 5. Controls that lie

### Dead click
- **Signature:** a button that looks enabled and primary but does nothing —
  no state change, no navigation, no request.
- **Also check** LogRocket's own signal: `issues --types deadClick`. The frame
  tells you *which* control; the issue tells you how many users hit it.

### Rage click
- **Signature:** repeated clicks on one target with no response.
- **Confirm:** `issues --types rageClick`, then watch a session to see what the
  user expected to happen.

### Invisible hit area
- **Signature:** the user clicks something that looks like a control and the
  click lands on the element behind it. Common with `pointer-events: none` on a
  wrapper, an overlay eating clicks, or a `div` styled as a button with no
  handler while a real button sits invisibly on top.

### Focus ring invisible
- **Signature:** keyboard navigation moves focus somewhere you cannot see.
- **Why logs miss it:** focus works perfectly. Only `outline: none` with no
  replacement makes it invisible.

### Submit disabled with no explanation
- **Signature:** a greyed primary button and no message saying why.

---

## 6. Layout

### Responsive breakage at a real viewport
- **Signature:** content clipped at the right edge, horizontal scrollbar,
  columns collapsed to unusable width, sidebar covering content.
- **Why logs miss it:** dev machines are wide. Only real user viewports expose
  it. Check `browserInfo` and `deviceName` in `sessions` output and compare
  across devices — same bug, different viewport, different frame.

### Text collision after truncation
- **Signature:** overlapping or interleaved glyphs where a label wrapped into
  its neighbour; a clipped headline running into the element below.

### Scroll trap
- **Signature:** the user scrolls and the page does not move, or the background
  scrolls while a locked overlay stays put.

### Grid misalignment
- **Signature:** card heights or gutters inconsistent within one row; the last
  item in a row not aligning with the grid.

### Off-screen or zero-size element
- **Signature:** content that should be in view is entirely absent while its
  container reserves space.

---

## 7. Media

### Broken image
- **Signature:** browser broken-image glyph, alt text at odd sizes, or an empty
  reserved box.
- **Note:** LogRocket's own `errorState` issue type does not reliably cover these.

### Icon renders at the wrong weight or size
- **Signature:** an icon visibly larger, bolder, or misaligned against its
  neighbours. Very common when a font subset for the icon fails to load and a
  fallback glyph is used.

### Animation frozen mid-transition
- **Signature:** an element caught at partial opacity, half-open, or offset,
  persisting rather than completing.

---

## 8. Trust and consent

### Modal that cannot be escaped
- **Signature:** an overlay with no visible close control, no `Skip for now`,
  no backdrop-click dismiss, no `Esc`. Verified in the launch-notify modal: the
  entire `/generate` chrome was unreachable behind it.
- **Why logs miss it:** no error, the DOM is correct, and the user simply
  leaves.

### Consent or notification capture blocking the product
- **Signature:** a marketing/notify/waitlist modal stacked on top of the primary
  task, on first visit, before the user has done anything.
- **Check:** does it appear on every load, does it survive a reload, is there any
  dismissal that persists?

### Destructive action one click away
- **Signature:** a delete/overwrite control styled identically to safe actions,
  with the real confirmation behind a second step or missing entirely.

---

## 9. Injected nodes that do not belong

A class of defect that only exists because *we* add something to the page after
the site has been generated. Nothing in the site's own markup explains it, so it
survives every content review.

### Stray attribution / credit text
- **Signature:** a line of small text at the very bottom of the generated page
  reading like `Photo by <Name> on Unsplash.` — unstyled, body-font size, often
  overlapping the final section instead of sitting below it.
- **Real instance:** `generation-runner.ts` appends a credit `<aside>` to
  `document.body` **after** the CSS-sanitisation pass, with no class and no
  inline style. Generated sites use `100vh` layouts, so the node lands on top of
  the last section. Measured contrast against a dark site: **1.11:1** — the text
  was effectively invisible, and on a light site it read as a bug.
- **Why logs miss it:** the HTML is valid, the links resolve, and the attribution
  is legally required, so nobody removes it.
- **Tell:** text that names a third party in a site the user asked for a
  specific topic. Ask "why is this word on this page?"

### Anything appended after CSS sanitisation
- **Signature:** an element that ignores the generated stylesheet entirely.
- **Why it miss it:** the sanitiser walks `style` and `[style]` elements, so
  nodes injected afterwards cannot be reached by page CSS.
- **Check:** for every `document.body.append(...)` in the generation pipeline,
  ask what the element looks like with no stylesheet.

### Native tooltips baked into captures
- **Signature:** a small bordered label such as `Generated website preview.`
  floating over the preview, near where a pointer would rest.
- **Cause:** an `iframe[title]` (correct for accessibility) whose native tooltip
  is captured because the pointer hovered it, or which is serialised into a
  gallery screenshot.
- **Why logs miss it:** the `title` attribute is correct and desirable. The
  defect is the capture, not the markup.
- **Check:** if a capture shows a label that names a *role* rather than content
  ("Generated website preview", "preview", "iframe"), suspect a tooltip.

### Legal/compliance text treated as chrome
- **Signature:** required attribution, consent text, or licence notices rendered
  as unstyled body content instead of a designed element.
- **Rule:** never delete it. Style it so it cannot be mistaken for a defect, and
  make sure it cannot overlap content.

## 10. One defect hiding another

**The most important entry in this file.**

A top-layer failure masks everything beneath it. Measured: because the preview
canvas was a blank striped placeholder, the generated site's content was never
visible in any replay frame — so a stray attribution line, a broken heading and
a wrong CTA were all invisible to a full audit.

Consequences:

- **Fix the top layer, then re-audit.** Finding a blank canvas, a stuck splash or
  an overlay does not end the hunt. It invalidates every content-layer conclusion
  you drew while it was present.
- **Never report "no defects" for a layer you could not see.** If the content was
  never rendered in any frame you opened, the correct finding is
  *"content layer not observable — masked by <defect>"*, not *"content is fine"*.
- **Say which layer each finding belongs to:** chrome, content, or overlay. A
  clean HAR and a clean chrome tell you nothing about the content layer.

## The stripes false alarm

A diagonal-stripe region is the single most misreported thing in a replay.

LogRocket **does** redact — but redaction *blurs, masks or blocks out* content.
It does **not** render diagonal stripes. So:

- stripes next to a crisp, fully legible UI label → **your placeholder**, not
  redaction. Conclusive, no further checking needed.
- a blurred or solid block over text → probably genuine redaction.

The `watch` prose will call your broken placeholder "styled as part of the
theme" or "zebra-striped redaction of sensitive text". Both were observed in a
measured audit, in 6 of 6 sessions that had a blank canvas. Never accept that
attribution without opening the frame.

## Triage heuristics

- **A frame showing one bug usually hides two.** Check the whole frame before
  moving on; the z-index collision and the contradictory copy shipped together.
- **Blank ≠ slow.** If a region is blank at the end of a long session, it is
  broken, not loading.
- **A control that renders unstyled next to styled siblings is always a bug**,
  never a design choice.
- **Cross-device comparison finds layout bugs fastest.** Same user, two
  viewports, two frames.
- **Prefer the frame over the summary, and the HAR over both** when they
  disagree. The frame proves what the user saw; the HAR explains why.
