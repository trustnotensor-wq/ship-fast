# Anonymous First-Generation Share Flow

Status: Implemented locally; live auto-deployment evidence pending  
Date: 2026-08-31

## Product outcome

Turn an anonymous user's first generated website into a natural sharing moment without blocking their ability to continue creating.

## Required flow

1. A completed public generation is automatically deployed.
2. The completion UI waits until the deployment exposes a ready public URL.
3. Anonymous users see the existing social-share controls for WhatsApp, Facebook, X, Telegram, LinkedIn, and native sharing.
4. The shared payload uses the generated website URL and the message: “I just launched my new website with Ship Fast — take a look.”
5. Sharing is optional. After a first generation, Share or Skip closes the share prompt. The go-again prompt appears only after the user has refined or edited that site. (Owner decision 2026-11-06; live behaviour **Not proven**.)
6. The deployed website's existing “Built with Ship Fast” badge remains unchanged.
7. Signed-in users do not enter this anonymous first-generation step.

## Acceptance criteria

- The share step never appears before `deploymentStatus.status === "ready"`.
- The preferred URL is the Ship Fast subdomain URL, with the ready published URL as fallback.
- No social action shares the Ship Fast homepage in this flow.
- Skipping does not consume quota or block another generation.
- After a first generation, Share or Skip closes the share prompt. The go-again prompt appears only after the user has refined or edited that site.
- Existing homepage referral/reward sharing behavior is preserved.

## Evidence

- Source observed: generation completion queues public auto-deployment with `autoDeployPublic: true` for eligible public Lakebed exports.
- Type evidence observed: `bun run typecheck` completed with exit code 0.
- Browser evidence observed: a headed Comet anonymous-origin render displayed all six share actions after a ready deployment.
- Interaction evidence observed (2026-08-31, superseded by step 5 as changed 2026-11-06): “Skip for now” displayed the Generate another form.
- Interaction evidence observed: an intercepted X action encoded the custom message and the generated deployment URL, then displayed the Generate another form (superseded 2026-11-06, as above).
- Visual evidence: `screenshot-1788135990789.png (local agent-browser capture)`.
- Not proven: a new generation reaching a newly created public deployment end to end. The live anonymous homepage path was temporarily blocked by concurrent quota-status work and a not-yet-synced Convex function.

## Addendum 2026-11-06 — non-blocking, dismissable surfaces

New behaviour layered on the required flow (contract rows in `specs/PRODUCT-SPEC.md` → "Post-Generation Overlays (Dashboard)"):

- The share step additionally waits at least 6 s after the preview reveal, so the visitor sees the new site first.
- The share step closes with Share, “Skip for now”, a visible X, a tap on the dimmed backdrop or Escape; nothing else then appears over the site.
- The Generate another ("Think that was luck? Go again.") form appears only after the user has refined or edited the site — the session's server preview version moves past the first generation's — once per page. It closes with X, backdrop or Escape into a compact "Go again" pill that reopens it; the pill has its own X.
- Nothing renders while the Edit-with-AI composer, paywall, newsletter or site-growth dialog is open; the step resumes afterwards.
- All surfaces sit above the dashboard's bottom toolbar and phone rail bar instead of covering them.
- Evidence: source only. Live phone/desktop interaction **Not proven**.
