# Ship Fast — Generation Engine Specification

> **Purpose of this document:** Describe what the generation engine is, what it does, and how it must behave — clearly enough that the system could be reimplemented from scratch in any technology stack without reading the existing codebase.

---

## What the product is

Ship Fast is a website generation engine. A user types a plain-language brief (e.g. "a boutique hotel in Norway" or "mere local gym ke liye ek modern website banao"), and the engine produces a complete, standalone, visually polished single-page website as raw HTML. The user can then preview it, translate it into their language, swap the logo, change the theme, edit content inline, generate matching subpages, and export the result.

The output is a single HTML file. No build step, no framework runtime, no dependencies beyond CDN-loaded Tailwind and Google Fonts. The file is self-contained and openable in any browser.

---

## Scrollytelling architecture override — 2026-09-24

For explicit scrollytelling briefs, the user authorized replacing the generic whole-page story path. The current experiment uses two isolated model contexts: a website-specific narrative director and an SVG scene artist. Asset lookup overlaps direction. Code assembles the selected editorial, technical, or immersive frame, landing shell, and reversible numeric animation runtime into one candidate before persistence. The artist supplies constrained SVG and animation tracks rather than page JavaScript. Narrative structure and chapter count are chosen for the brief; the historical 150-line and single-context constraints below do not govern this path.

The user's target is generation within 10–12 seconds without compromising quality. That target remains **not proven**: measured 4.344-second and 8.390-second end-to-end runs produced inadequate illustrations; a 16.521-second run failed both the latency and illustration-quality criteria. The 150-second story deadline and ordinary 90-second deadline are failure bounds, not performance acceptance criteria. Hallmark and Neuform inform structure-first composition, typography, and meaningful visual detail; speed alone cannot qualify an experiment for promotion.

The detailed requirements and current evidence boundary are in [Dedicated scrollytelling agent](dedicated-scrollytelling-agent.md). Earlier full-artifact stories were exercised in Comet for forward/reverse, mobile, reduced-motion, root-replacement and disclosure behavior. Those observations do not establish the current scene architecture's browser behavior or output quality. Current runtime fixtures and provider-backed generation results are recorded separately there. Other engine, preview, export, ownership, media, and language requirements remain applicable.

## Generation pipeline

### Input

A natural-language brief from the user. Examples:

- "A cinematic travel landing page for curated weekend escapes with reviews and fast booking."
- "Mere local gym ke liye ek powerful modern website banao with membership plans."
- "A trustworthy mixed Hindi-English landing page for a chartered accountant practice offering GST return filing."

### Processing

1. **Photo retrieval.** The engine extracts the subject noun from the brief (stripping phrases like "build me a website for a" and "website/site/app") and searches a stock photo API (Pexels) for 4 relevant images. The photo URLs and sanitized alt text are injected into the prompt sent to the model. Alt text is untrusted third-party data — it must be stripped of HTML and markdown, truncated to 60 characters, and never passed through unsanitized.

2. **Model call.** The engine sends the system prompt + brief + photo block to an LLM (currently Google Gemini Flash Lite via OpenRouter). The model returns a single complete HTML file. Two candidates are generated in parallel and scored against a craft-contract scorecard; the higher-scoring one wins, ties broken by length.

3. **Validation.** The output is structurally validated: must have a doctype, closing `</html>`, `<title>`, viewport meta tag, no lorem ipsum. Truncated output (token limit hit) is rejected. Malformed HTML is rejected. These are permanent failures — they are not retried.

4. **Retry policy.** Transient failures (HTTP 429, 5xx, network errors) are retried up to 2 times with exponential backoff (1s, then 3s). Validation failures, aborts, and truncation are not retried.

### Output

A single HTML file containing:

- Tailwind CSS via CDN
- Two Google Font families (one display, one body)
- Real photos from Pexels (for landing pages; apps/tools use UI elements instead)
- Dark mode preferred
- Under 150 lines, dense not verbose
- No template syntax, no framework runtime — plain HTML with inline `<script>` tags as needed

### Timing

Generation duration, model name, candidate count, and selected craft score are persisted with the session for later latency and cost analysis.

---

## Prompt system

### Active prompt: "Simple Prompt"

The production prompt routes each brief to the closest real page grammar. Apps, tools, platforms, dashboards, calculators, and editors produce working interfaces with real interactivity and no marketing copy. Publications produce an editorial front page with stories, bylines, dates, categories, and archives. Commerce produces a product catalog with prices and shopping controls. Hospitality produces booking-, menu-, room-, or reservation-oriented experiences. Portfolios lead with named work and case-study entry points. Agencies and other services may use a marketing structure, but must derive its proof, work, services, and conversion action from the subject instead of repeating a fixed hero/features/stats template.

Generated Tailwind utilities must be written directly on elements. `@apply` and `@tailwind` are forbidden because raw generated HTML has no Tailwind build step.

This prompt was chosen after the alternative ("Art Director Prompt") regressed. The regression was caused by a phantom art-direction seed (the prompt referenced a seed that was never generated) and removed density language. The simple prompt is the validated baseline — any change to it must be compared against this baseline with evidence.

Evidence boundary (2026-08-28): the production smoke path generated and rendered a functional calculator (`12 × 7 = 84`), a structurally distinct dog-behavior publication with three visible stories and four archive links, a portfolio with four named projects plus case-study routes, and a commerce catalog with four priced products, search, category filters, a cart affordance, and a working product-click interaction. Commerce used one candidate to stay within the five-second command limit; the production default was restored to two candidates immediately afterward.

### Retained prompt: "Art Director Prompt"

An experimental prompt with craft contracts: exactly 2 contrasting Google Font families, a `:root` custom-property palette in 60-30-10 ratio, IntersectionObserver scroll motion with prefers-reduced-motion guard, a grain/texture overlay layer, custom SVG iconography, and a single composition archetype. It is retained for future A/B testing but is not active.

**Before re-enabling:** the art-direction seed generator must be implemented, or the seed and richness clauses must be removed and the density language restored. Do not re-enable blind.

### Prompt selection mechanism

A boolean constant in source code. Not an environment variable. This is a project-wide rule: configuration booleans, model selection, and prompt selection are source constants. Environment variables are reserved for secrets and infrastructure.

### Subpage generation

A separate prompt generates a single subpage that matches an existing homepage's visual identity — same fonts, colors, spacing, navigation, footer, and component styles. It takes the homepage HTML as reference. It is rate-limited (12 requests per 10 minutes per IP), spend-capped, and has a 90-second timeout.

---

## Language system

### Scope

The engine supports website generation in English, followed by post-generation translation into:

- **22 Indian languages** (Hindi, Tamil, Telugu, Kannada, Malayalam, Bengali, Marathi, Gujarati, Punjabi, Odia, Assamese, Urdu, Maithili, Konkani, Manipuri, Santali, Kashmiri, Dogri, Bodo, Sindhi, Sanskrit, Nepali) — each in three variants: pure native script, romanized (Latin script), and code-mixed (English blend)
- **13 European/CJK/Arabic languages** (French, Spanish, German, Italian, Portuguese, Dutch, Russian, Polish, Turkish, Chinese, Japanese, Korean, Arabic)
- **Hinglish** (Hindi-English code-mixed, treated as a first-class locale)

Total: 70+ locale codes.

### How translation works

1. The user types a brief. The language classifier detects the target language from the brief text — a specialized Indian-language detector runs first, with an LLM fallback for ambiguous cases.
2. The detected language is stored with the session.
3. The model generates the website in English.
4. After generation, the translation API sends the visible text to Sarvam (api.sarvam.ai/translate), which returns translations in the target language. The HTML structure, CSS, and JavaScript are never touched — only visible text nodes are replaced.

**Why post-generation, not pre-generation:** the model produces lower quality output in non-English. Generating in English and translating after is faster, more reliable, and cheaper than a failed direct generation. Do not attempt to generate directly in the target language.

### Sarvam model selection

Sarvam has two models:

- **mayura:v1** — supports 11 major Indian languages, plus romanized and code-mixed output modes. This is the preferred model.
- **sarvam-translate:v1** — supports all 22 Indian languages including Nepali, but cannot produce romanized or code-mixed output.

The engine auto-selects per locale: major languages use mayura, the rest use sarvam-translate. If Sarvam doesn't support the locale at all (e.g. European languages), the engine falls back to LLM translation.

**Nepali specifically:** mayura does not support Nepali. Nepali auto-routes to sarvam-translate, which handles pure script but not romanized or code-mixed. So `ne-latn` (romanized Nepali) and `ne-en` (Nepali-English mix) fall back to LLM translation. This is a Sarvam API limitation.

### Indian design tokens

When an Indian language is detected, cultural design cues are made available: saffron (#FF9933), gold (#FFD700), peacock blue (#00356B), and green (#138808) colors; mandala borders, paisley dividers, lotus elements, and rangoli section breaks as decorative patterns. These are cues, not hard constraints — the model may use them or not.

### Sample prompts

The homepage shows rotating sample prompts in a typewriter animation. These are translated into 13 languages (English source, French manual, 11 Indian languages via Sarvam, Nepali via sarvam-translate). The Indian category catalog is a focused set of ~20 prompts written in their native scripts (Hindi, Tamil, Telugu, Malayalam, Punjabi, Gujarati, Marathi, Bengali, Odia, Assamese, Kannada) plus 8 Nepali prompts. Prompts are written in the target language — not English — so the language detector routes correctly and the user sees prompts they would actually type. Categories cover dance academies, music schools, professional services, agriculture, education, tourism, food, finance, and temples.

---

## Preview features

The generated HTML is displayed in a sandboxed iframe. The engine injects runtime scripts into the iframe that listen for postMessage events from the parent dashboard. This is how the user interacts with the preview.

### Feature contracts

| Feature                 | How it works                                                                                                                                                                                                                                                                               | What must be true                                                                                               |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| **Theme customization** | Parent sends `ship-fast-theme-update` with CSS variables. The injected listener applies them to the iframe's `:root`.                                                                                                                                                                      | Theme changes must visually update the iframe without reloading. Dark/light mode and color scheme are included. |
| **Logo replacement**    | Parent sends `ship-fast-logo-update` with a new image URL. The listener finds all `img[data-slot="logo-image"]` elements, stores their original `src` in a `data-brand-logo-original-src` attribute, and swaps to the new URL. A MutationObserver catches dynamically added logo elements. | Logo swap must work even if the page adds logos after load. Reverting to the original must be possible.         |
| **Translation**         | Parent sends `ship-fast-language-update` with a target locale. The translation runtime discovers visible text nodes, sends them to the translation API, and replaces them with translations. Text direction (LTR/RTL) is updated based on locale.                                          | Translation must not break HTML structure, CSS, or JavaScript. Only visible text is translated.                 |
| **Inline editing**      | The injected runtime enables text selection and editing inside the iframe. The user can click text, edit it, preview image swaps, and commit or cancel changes.                                                                                                                            | Edits must persist in the session. The parent must be able to read back the modified HTML.                      |
| **Navigation guard**    | The injected runtime intercepts link clicks inside the iframe. Internal hash links are allowed. External navigation is blocked (the iframe is sandboxed). The parent is notified of navigation intent.                                                                                     | The iframe must never break out of the sandbox. Hash navigation must work.                                      |

### Critical constraint

All features must work regardless of output format. The engine currently outputs raw HTML, but it previously used a component-based format. If the output format ever changes again, the features must still work. Never gate a feature on the output format.

---

## Output format decision

### Raw HTML output

This was decided after prototyping both approaches with 6 cross-domain briefs (bakery, hotel, fleet dashboard, photographer portfolio, fitness platform, coffee roastery). Each brief was generated twice — once as components, once as raw HTML. Results:

- Craft scores were identical (7-8/10 for both)
- HTML output was consistently denser (5-6k chars vs 3-5k for components)
- Components required importmap fixes and style extraction complexity
- User visually preferred HTML across all 6 briefs

The decision is final. All preview features are implemented as runtime script injection into the HTML iframe, not as compiled shell features.

---

## Pexels image integration

### Approach: pre-fetch, not model-emitted slots

The engine pre-fetches 4 photos from Pexels based on the brief's subject noun and injects the URLs into the prompt. The model receives real photo URLs and is instructed to use them.

An alternative approach — letting the model emit `{{PEXELS:query}}` placeholders that are resolved post-generation — was prototyped and rejected. It produced CSS collisions (a background URL on `<body>` reset the background-color, causing white-on-white text), low slot density (only 2-4 of 6 requested slots were actually emitted), and external URL leaks (grain texture pointed at an external vercel.app URL instead of an inline data URI).

**Do not retry the slot approach** without a mechanism that enforces slot density and clause compliance. The pre-fetch approach is simpler, more reliable, and produces better output.

### Query extraction

The engine strips common prefixes ("build me a website for a", "create a", "design a", "I want a") and suffixes ("website", "site", "landing page", "app") to extract the subject noun. Examples:

- "Build me a website for a bakery" → "bakery"
- "Design a landing page for a hotel in Norway" → "hotel in Norway"
- "I want a fashion brand site" → "fashion brand"

### Alt text is untrusted

Pexels alt text is third-party data. It is sanitized (HTML tags stripped, markdown removed, truncated to 60 characters) before entering the prompt. This prevents prompt injection from the photo API. Never pass third-party text into a model prompt unsanitized.

---

## Generation configuration

| Setting          | Value                                     | Rationale                                                                                                            |
| ---------------- | ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Model            | Google Gemini Flash Lite (via OpenRouter) | Fast (3-5s), cheap (~$0.003/site), sufficient quality                                                                |
| Temperature      | 0.95                                      | Generation is creative work; low temperature produces generic output                                                 |
| Max tokens       | 12,288                                    | Sufficient for a 150-line HTML file                                                                                  |
| Provider routing | `sort: throughput`                        | Picks the fastest healthy provider                                                                                   |
| Reasoning effort | None                                      | Art direction doesn't need chain-of-thought; wastes tokens and latency                                               |
| Candidates       | 2, generated in parallel                  | Scored by craft-contract scorecard; higher score wins, ties broken by length                                         |
| Retry            | Max 2, backoff 1s then 3s                 | Only for transient failures (429/5xx/network). Validation failures, aborts, and truncation are permanent — no retry. |

---

## Validation checklist

Before promoting any change to the prompt, model, pipeline, or features, verify:

- [ ] **Density** — every section has real content, no large blank areas
- [ ] **Speed** — under 10s per generation
- [ ] **Reliability** — 5/5 samples generate successfully
- [ ] **Categories** — test at least: hotel, restaurant, fitness, portfolio, SaaS dashboard
- [ ] **Languages** — test at least: English, Hindi, Malayalam, French
- [ ] **Photos** — Pexels images appear in landing pages, not in apps/tools
- [ ] **Multi-page** — subpage generation matches homepage visual identity
- [ ] **Translation** — Sarvam translates Indian-language sites post-generation
- [ ] **Theme** — postMessage theme update visually applies to the iframe
- [ ] **Logo** — postMessage logo swap replaces logo images, including dynamically added ones
- [ ] **Inline edit** — text and image editing works inside the iframe
- [ ] **No regression** — compare against the validated baseline
