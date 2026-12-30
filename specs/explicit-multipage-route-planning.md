# Explicit multipage route planning

## Scope

An affirmative `pages:` or `routes:` declaration containing local paths takes precedence over keyword-based page inference. For example, `Create four distinct pages: Home (/), Projects (/projects), Studio (/studio), and Contact (/contact).` supplies the initial homepage route contract directly.

## Requirements

- Preserve declared route order, remove duplicates, and use the existing local-route grammar and five-subpage bound. Home `/` is recognized but is not a secondary page.
- An explicit Home-only declaration yields no subpages. An unrecognized declaration preserves existing inference.
- Ignore external URLs, asset paths, fragments, query strings, fenced code, and declarations prefixed as negated, optional, or examples. Explicit same-page navigation retains precedence.
- Use the same declared list for synchronous planning and asynchronous plan refinement. Do not spend an additional model call re-planning an already recognized explicit list.
- Supply these routes to homepage generation and story-shell assembly so a portfolio keyword cannot replace `/projects` with an inferred `/work` route.

## Evidence and limits

The retained live architecture probe generated a homepage linking only Contact and Work while Projects and Studio existed as secondary pages. Its final five-file set took 19.013 seconds to reach local persistence callbacks. This probe used live models and retrieval, with file callbacks in place of Convex; it was not a click-to-preview measurement.

Isolated execution covered ten explicit declarations and thirteen unchanged inference examples. Production planner execution on the same architecture input returned `/projects`, `/studio`, `/contact`. A controlled engine probe verified zero planner model calls for explicit lists, Home-only, and same-page navigation; ordinary/example inputs retained their prior model calls.

This recognizes explicit path declarations, not arbitrary natural-language lists or every multiline format. Existing final navigation-route union remains unchanged and can still add routes emitted by generated HTML. Complete-page navigation, visual consistency, mobile behavior, and the 10–12-second whole-site target require separate end-to-end evidence.
