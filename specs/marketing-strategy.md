# Ship Fast Marketing Strategy — 80+ countries, $30M+ ARR

## 0. Frame: marketing as collective psychology
Three psychological engines do the work; every tactic below is an instance of one:
1. **Proof beats claims** — a real generated site is worth a thousand adjectives.
   Collective behavior follows visible evidence, not copy.
2. **Latent demand** — millions of people *have* a website need and *can't* code.
   They don't search "AI website builder"; they search "hotel website", "dog blog",
   "portfolio for photographer". Meet them there.
3. **Identity/status** — "I built this in 4 minutes" is a story people tell.
   The output must be worth telling.

Deterministic = each lever has a mechanism, an input metric, and a threshold.
No lever here depends on a single viral hit.

**Asset audit (codebase-verified, not the repo's scattered launch-plan docs,
which are treated as raw info per owner instruction):**
- Public gallery: `/gallery`, homepage gallery, `/my-sites`.
- Programmatic SEO base: `/template/:slug` for `saas, commerce, portfolio, blog,
  service, app` — each with title/description head, slogan, pre-filled generate
  prompt, live public-gallery grid (`src/routes/template.$slug.tsx`).
- Deployed sites are indexed: per-site `sitemap.xml`, `robots.txt`, `llms.txt`.
- Multilingual generation: non-Latin briefs work; site copy + `<html lang>` stay
  in the user's language.
- Referral: 50%-for-life discount, Stripe coupon + Razorpay offer paths exist.
- Payments: Razorpay (IN) + Stripe (international, `feat/stripe-international-checkout`).
- Free tier = two proofs (generation + one refinement) — the Aha happens before
  any account exists.
- **Missing: no "built with Ship Fast" badge on live deployed sites** (exports
  already carry the free-tier badge via `stable-html-export-builder.ts` when
  `includeBadge` is true — verified in PRODUCT-SPEC roadmap row 9; the live
  preview/deployment surface does not). This is the #1 gap.

## 1. The math to $30M
Assume blended paid ARPU ≈ $350/yr (Pro ~$240/yr + credit packs).
- $30M ≈ **~86K lifetime paying accounts**.
- 2–5% paid conversion of activated free users (category norm) →
  **1.7M–4.3M activated users** over product lifetime.
- Steady state ≈ **150–300K monthly activations** across channels below.
Every lever is ranked by expected contribution to those numbers per dollar.

## 2. The six deterministic levers (ranked)

### L1 — Built-with badge + one-click remake (the missing viral loop)
- Exports already badge free-tier sites (verified). Extend the same badge to
  the live deployed site: a discreet "Made with Ship Fast" footer badge on
  free-tier deployments → `ship-fast.ai/?remake=<siteId>` with the original
  brief pre-filled. Pro removes the badge (existing contract: paid = unbranded,
  free = badge mandatory).
- Mechanism: every indexed site becomes a backlink + a lead + a social-proof
  artifact. Impressions scale **linearly** with sites generated.
- KPIs: badge CTR (0.5–2% is the documented band for such badges), signups with
  `remake` referrer, D30 of referred users vs baseline.
- Cost: code only. This is the highest ROI item on the list.

### L2 — Vertical SEO long tail (extend what exists)
- `/template/:slug` already covers 6 categories. Extend programmatically to
  long-tail verticals: `/build/hotel-website`, `/build/dog-blog`,
  `/build/photographer-portfolio` … each page auto-publishes a **real**
  generated example (from the gallery), a live "generate this" CTA with the
  brief pre-filled, and `hreflang` siblings (es/pt/de/fr first).
- Mechanism: captures "I want a X website" intent where competitors are absent;
  the example on-page is the proof (engine 1).
- Guardrail (engine rule): pages are **data-driven from real generations**,
  never hardcoded per-vertical briefs. The engine stays general; marketing is
  a projection of it.
- KPIs: indexed page count, organic signups per page, D30 revenue per 1K visits.
- Risk: Google farm-pattern detection — each page must carry a unique real
  example + unique generated copy.

### L3 — Demo content machine (social)
- One repeatable format: **brief → live site in under 4 minutes**, screen-capture,
  30–60s, subtitled in 5 languages. Volume: 1–2/day across TikTok/Shorts/Reels/X.
- Mechanism: the product demo *is* the content; marginal creative cost ≈ one
  cheap-model generation. Identity engine (3): viewers see themselves in the demo.
- KPIs: views → landing CTR by UTM, signups by source, cost per signup vs paid.

### L4 — Localization wedge (the 80-countries path)
- Non-English markets are where Lovable/Bolt are weakest. Attack order by
  (internet population × payment reach × English weakness):
  **Brazil → India → Indonesia → Mexico → Germany → France → Japan →
  Philippines → Vietnam → Egypt → Nigeria**.
- Per-country pack: UI strings in-language, 3 local-language gallery exemplars,
  local payment (Stripe covers most; Razorpay for India), one local-language
  case study.
- Mechanism: "the only AI builder that speaks my language" — a defensible share
  of voice per market, compounding with L2 hreflang pages.
- KPIs: signups by country, share of briefs in local language, activation rate
  by locale (must not decay vs en).

### L5 — Referral wiring + agency/team tier (revenue depth)
- Wire the existing 50%-for-life referral into the two highest-intent moments:
  the badge remake flow (L1) and the post-Proof-2 signup.
- **Team/agency plan** (positioning stays Lovable/Bolt, but serve the
  freelancer/agency buyer): white-label export, client handoff link, 3–10 seats,
  ~5× individual price. Freelancers are global, high-ARPU, and build for many
  clients → each paying seat is N websites.
- KPIs: referral share of paid signups, team-plan ARPU, seats per account.

### L6 — Proof at the moment of doubt (on-site conversion)
- Live counter (sites generated in the last 24h + country count), homepage
  gallery as wall-of-proof, "brief → live in 4 min" stat, brief-vs-site
  before/after on the pricing page.
- Mechanism: social proof at exactly the decision instant (engine 1).
- KPIs: visitor → Proof-1-start rate; Proof-2 completion rate (separate
  workstream — the refinement entry point is being built).

## 3. Funnel with deterministic gates
```
visitor → Proof 1 (generation) → Proof 2 (refinement) → signup → Pro/credits
    ↑__________ L6 _____________↑      ↑ L2/L3/L6 ↑        ↑ L5 ↑
    ↑________________________________ deployed badge loop (L1) __________________↑
```
Each gate has one owner metric. A gate that misses threshold for 2 weeks gets
an experiment, not a new channel.

## 4. 90-day sequence
| Weeks | Ship | Lever |
|---|---|---|
| 1–2 | Built-with badge + `/?remake` flow | L1 |
| 2–4 | Programmatic `/build/:vertical` generator (auto-publish real examples, hreflang es/pt/de/fr) | L2 |
| 3–6 | Daily demo-clip pipeline (scripted generation → 30s clip) | L3 |
| 4–8 | Country pack 1: pt-BR + hi-IN (UI strings + exemplars) | L4 |
| 6–12 | Team/agency plan + referral wiring into badge & signup | L5 |
| parallel | On-site proof elements with any surface change | L6 |

## 5. Negative space (do NOT)
- No paid acquisition until organic LTV:CAC ≥ 3 (month 4+).
- No per-vertical hardcoded briefs in the engine (general-mechanism rule).
- No gallery re-platform — extend `/template` + add `/build`.
- No pre-launch hype cycle; the loop (L1+L2) is the campaign.

## 6. Evidence status
- Asset audit: source-verified in this session.
- Badge CTR band, paid-conversion norms: category benchmarks (Lovable/Bolt/Carrd
  public data) — **not proven** on Ship Fast; validate with L1 launch metrics.
- All KPI thresholds are hypotheses to confirm in weeks 2–6, not facts.
