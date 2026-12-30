// Cinematic writer for brand surfaces. The prompt is three layers:
//   global  — correctness rules every page keeps (scripts run, buttons work…)
//   craft   — the MengTo cinematic skills, verbatim (cinematic-craft.ts)
//   local   — what this domain must contain + Jev's capability answers
// The old DESIGN block (grain/orbs/ticker mandates) and the runtime-owned
// motion tokens (SCROLLY, MOTION_*, signature) are deliberately absent: the
// skills write their own GSAP, and the runtime runs in "skill" mode (libraries
// only) so nothing animates twice. App surfaces keep the existing rubric.
import { CINEMATIC_CRAFT } from './cinematic-craft.ts'
import * as C from './contracts.ts'
import type { Decision } from './decide.ts'

/** Jev categories whose page is a story to scroll, not a tool to operate. */
export const CINEMATIC_SURFACES: ReadonlySet<string> = new Set([
  'landing',
  'content',
  'commerce',
  'other',
])

export const CINEMATIC_MODEL = 'deepseek/deepseek-v4.1-flash-1017-fast'

const GLOBAL = `## Ship Fast rules
- Brief names a brand → that exact name is wordmark, <title>, copy. Names nothing → invent one.
- Real, brief-specific content. Never lorem/placeholder/TODO/example.com/empty sections; can't fill a value truthfully → invent it plausibly or drop it.
- Photos: exact supplied URLs in plain <img> with descriptive alt. Never invent or build image URLs; no fitting photo → CSS/SVG visual.
- Every link/button works: section links target ids on THIS page (#menu, #visit); contact = real tel:/mailto:/https://wa.me/ links. Never href="#", never invented routes (/work, /about).
- Script must run: every called function exists, every selector targets markup you wrote, no duplicate top-level names, no alert()/prompt()/confirm().`

const CONTRACT = `## Runtime contract
- gsap, ScrollTrigger and smooth scroll are already loaded and running. Never add their <script src>/imports; never touch Lenis.
- Write NO motion JavaScript — the runtime animates the markers. A <script> only for domain behaviour (cart, tabs, filters, forms), at the end of <body>.
- Preloader → right after it: <script>setTimeout(function(){var p=document.querySelector('[data-preloader]');if(p)p.remove();},2500)</script>
- Container class owns width/max-width/margin/padding alone: never combine it with another class setting those (no class="container hero"); nest instead. Sections set only padding-block.
- Commit to the brief (never ask). Output ONE complete single-file HTML page, HTML only.`

// Founder review 2026-10-20: cinematic pages are right, but their cards and
// small UI read generic. A component-level touch from the doodle skill
// (bergside/awesome-design-skills, typeui.sh: imperfect lines, hand font)
// fixes that without touching layout, hero or motion. Plain Delius, not the
// skill's Delius Swash Caps: its capital I read as J ("Jn the roastery").
// A brief's own look outranks it: "Dark brutalist … no rounded corners" came back light beige with wobbly radii in
// 5 of 6 samples (breadth runs 40–42)
// Founder review 2026-11-09: forced on every page, that touch was the one look every site shared (the same radius
// verbatim across bakery, hotel, SaaS and portfolio), so it is now one language of several, picked per generation.
const SURFACE_LANGUAGES = [
  `Hand-made: 2px ink border, irregular radius (border-radius:255px 15px 225px 15px/15px 225px 15px 255px), hard offset shadow (4px 4px 0 ink), alternate rotate(-1deg)/rotate(1deg). Sketch accents as inline SVG (round caps, uneven paths): squiggle underline on key words, circled prices, small arrows. 'Delius' (Google Fonts) only for card labels, prices, tags, annotations. Hover: wobble ±1.5deg + shadow shift 2px.`,
  `Ruled: no card boxes. Items sit directly on the page, divided by 1px hairline rules; radius 0, no shadows. Buttons are one solid square block or underlined text with an arrow. Labels, tags and prices in small tracked uppercase. Hover: the rule thickens or the row shifts 6px.`,
  `Soft: generous radius (20–32px), no borders, one low diffuse shadow (0 12px 32px at 8–12% ink), surfaces a step lighter or darker than the page. Pill buttons, chips and form fields. Hover: lift 2–4px, shadow deepens.`,
  `Tonal: flat panels of solid palette colours, adjacent cards in different tints, radius 0–6px, no borders, no shadows. Oversized numerals or labels inside the panels. Hover: the panel takes the next tint.`,
  `Technical: 1px border at 20–30% ink, radius 2–4px, no shadows. Labels, tags, prices and captions in a monospace Google font, with index numbers (01, 02) or small corner ticks. Hover: the border turns accent.`,
  `Picture-led: each card is its image or CSS/SVG art edge to edge, with its text over a scrim or hanging below with no box; one radius throughout (0 or 12px), no borders, no shadows. Buttons solid and flat. Hover: image zoom only.`,
]

// shortcut: uniform random can repeat a language between two generations (1 in 6), track recent picks if that bothers anyone
const surfaceTouch = () => `## Component language
Cards, buttons, badges, chips, prices, form fields all follow the one language below. Layout, hero, headlines, palette, motion stay as above.
- The brief outranks this language: a brief naming its own look (dark, brutalist, minimal, no rounded corners…) keeps that look and that palette — a dark brief is a dark page.
- ${SURFACE_LANGUAGES[Math.floor(Math.random() * SURFACE_LANGUAGES.length)]}
- Type: <link> two Google Fonts chosen for this brief in <head>, a characterful display face and a readable text face; headlines never in Inter, Roboto or a system stack.
- No gradient or glass cards, no emoji icons (SVG instead).`

/** What each domain must contain — function, not aesthetics (the skills own those). */
const DOMAIN: Record<string, string> = {
  commerce:
    'STORE: exactly 6 products, each with a supplied photo, name and price in the brief currency (tabular-nums). A WORKING cart: "add to cart" updates a visible cart count and a cart drawer listing items, quantities and a subtotal, with remove and quantity controls; checkout opens an order summary.',
  // "or the product photo" put a stock desk photo in a lamp's "3D viewer" (breadth runs 99–102); stock is mood only
  // (user decision 2026-11-01)
  landing:
    'LANDING: show what the product actually does (a real UI mock built in HTML/CSS; a physical product drawn in CSS/SVG — supplied photos are mood, never the product), how it works, pricing or one clear primary CTA, and a closing CTA section. A viewer or configurator the brief names is that drawn product the visitor drags to turn and recolors, never a photo.',
  content:
    'CONTENT: real entries with titles, dates and excerpts; long-form text at a readable measure (60–75ch).',
  other:
    'BUSINESS / PORTFOLIO: what is offered, with prices where they apply (menu, services, rates, work), where and when (address, hours) when it is a place, and how to act (book, call, WhatsApp, contact) with real tel:/mailto:/https://wa.me/ links.',
}

// capability contracts Jev may add that still apply under the skills
const CAPABILITIES = new Set([C.LOGO_CONTRACT, C.PERSIST, C.DENSITY, C.AUDIO])

export const cinematicSystemPrompt = (category: string, d: Decision): string =>
  [
    CINEMATIC_CRAFT,
    surfaceTouch(),
    GLOBAL,
    [
      '## This brief',
      DOMAIN[category] ?? DOMAIN.other,
      ...d.prompt.filter((block) => CAPABILITIES.has(block)),
    ].join('\n'),
    CONTRACT,
  ].join('\n\n---\n\n')
