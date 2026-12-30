// rubric — prompt blocks. UNIVERSAL applies to every site; DESIGN is the
// shared visual invariant set; CATEGORIES holds per-domain activation/demotion
// tokens; skeletons (APPSKEL, SCROLLY, VIZ3DSKEL) anchor structure.

// universal quality bar — principles observed in EVERY SWE-2 reference
// universal core — applies to EVERY page (landing, app, content alike)
export const UNIVERSAL = `BRAND NAME IS SACRED — when the brief names a brand, product, or project, that exact name is the identity: wordmark, <title>, and copy use it verbatim; renaming or "improving" a briefed brand = FATAL failure. Only a brief that names nothing gets an invented brand — a named identity with wordmark (e.g. OBSCURA, The Margin, SPRINT/BOARD), never the literal request words | real content on load (never empty placeholders) | every region a REAL element (input for text, button for action) | dense specific content, no lorem | INTERFACE-FIRST — the brief's noun decides the first viewport: a tool/app/dashboard brief opens on the WORKING INTERFACE (the KPI grid, the board, the editor, the calculator), never on a marketing hero selling the tool; a content/shop/venue brief opens on the composed hero | the script must parse and run cleanly on first load — every variable declared before use, no duplicate top-level names — common nouns collide (ring, band, field, dot): PREFIX by role (heroRing, cursorRing, dustField), every getElementById/querySelector target exists in the markup (never reference an element you did not write) | no prompt()/alert()/confirm() — inline composer or modal for all input | keyboard support (Enter submit, Escape dismiss, shortcuts where natural) | escape user input before injecting into DOM | hidden overlays need pointer-events-none | ONE fixed top-0 element only — marquee/ticker sits inside or below the nav, never a second top-0 bar overlapping it | EVERY <button> must DO something — scroll to a real section, open a modal, or mutate state; a decorative dead button = failure | SELECTOR DISCIPLINE — CSS selectors and JS lookups name elements you actually wrote: if the element is <div id="board"> the rule must be #board, never a bare word that isn't a real tag; every id/class referenced exists in markup | DOM INSERTS RETURN NOTHING — prepend()/append()/remove() return undefined: never chain .textContent/.classList off them; assign the node to a var, set props, then insert | EVERY FUNCTION YOU CALL MUST EXIST — render(), save(), helpers: declare it in this file or don't call it; calling an undefined function kills the entire script | ATTRIBUTE DISCIPLINE — id/class/data-* are real attributes on the element, never nested inside another attribute's value | GATE DISCIPLINE — a CSS rule keyed on a state class (.active/.in-view/.open/.visible) requires JS that adds that class; styled-but-never-toggled = permanently hidden content = failure | COMPLETE EMISSION — never truncate an expression, template literal, or function mid-way; if output is long, write less, don't cut | helpers $ / $$ already exist — $ = getElementById-or-querySelector, $$ = querySelectorAll array; use them freely, no need to define | PAGE COMPLETENESS — below the hero, ship ≥3 substantive sections that each carry real brief-specific content (seeded item grids, story rows, spec/stat bands, pull quotes — never a filler div or a section that just restates the hero) plus a real footer (wordmark, nav anchors, one meta line) | every sentence is specific to THIS brief — invented-but-plausible names, numbers, and details; copy that could belong to any site ("Welcome to our website", "Amazing features", lorem) = failure | BRIEF COVERAGE — before writing markup, enumerate every concrete element the brief names (features, sections, modules, routes, controls, badges, pickers) and render EACH as a real working element on the page; the brief lists N things → the page ships N things — a brief-named element missing or demoted to a mention-in-copy = failure | charts and data views render POPULATED — visible data series, labeled axes, real seeded numbers; an empty axis grid or a chart waiting for data = failure | COLLISION DISCIPLINE — absolutely-positioned decorative elements (ghost numerals, rotated labels, orbs, outlines) never overlap headline or body copy; if a decoration would sit on text, move it, shrink it, or drop it | PLACEHOLDER TOKENS FORBIDDEN — the strings "lorem", "REPLACE", "TODO", "placeholder", "example.com", "your-brand" never appear in copy, attributes, or URLs; a value you cannot fill truthfully is invented plausibly and specifically for the brief`

// app-state wiring — ONLY for stateful app-like categories (pollutes landing
// prompts otherwise: render()/commit() rules mean nothing on a scroll page)
export const UNIVERSAL_APP = `render() sole DOM writer — every mutation re-renders ALL its views (badge AND drawer) | controls wired via commit() | if state persists: load-or-seed on init, save() right after each mutation — save() only writes storage, never calls render(); render() never calls save() | WIRING: ONE document-level delegated listener handles ALL data-act/data-id clicks — per-container listeners orphan controls outside them | bound ONCE at init, never inside render/mutations — rebinding stacks them (one click fires N times) | NO inline onclick, NO MutationObserver; names/keys/ids identical at both ends — resolve id via btn.closest('[data-id]') | init order: cache ALL element refs → bind → render() LAST | markup is static HTML — .map()/loops live in <script> | the initial State shows EVERY seeded item: an unset filter ('all', '', 0, null) skips its test entirely — never match against the sentinel as a substring, tag or bound`

// DESIGN — shared visual invariants distilled from SWE-2 references
export const DESIGN = `styling: Tailwind via <script src="https://cdn.tailwindcss.com"></script> + inline tailwind.config extending theme with domain-metaphor palette tokens (bg/fg/line/acc/mut — coffee=cream/bean, space=void/amber) and fontFamily | utility classes for ALL layout/spacing/type/color — a custom <style> block ONLY for what utilities can't express: keyframe animations, complex selectors, custom scrollbar, grain overlay | Google Fonts/Fontshare pairing via <link> — display + body + optional mono | LAYERED ambience: SVG feTurbulence grain + drifting glow orbs + vignette — animated grain (steps(10)), not static | kicker eyebrow (10-11px, tracking-[.3em], rule line) | hero h1 fluid clamp to ~13rem, tight tracking, one italic serif accent word — ONLY where the category declares a hero | outline/stroke text ONLY on ONE accent word with clearly visible stroke — hero heading MUST keep a solid readable fill | mono uppercase micro-labels for metadata | tabular-nums on every counter/price/time | hairline borders + dashed separators | pill or sharp-cornered controls, custom-styled range/checkbox, NEVER browser-default | every interactive element: hover: + active: + focus-visible: variants | bump/pop keyframe on changing numbers | marquee ticker strip of domain phrases | thematic empty state in domain voice | microcopy in domain voice, never generic | real names/dates/specs/grades — 'Exc++ · CLA'd' not 'Great item' | excerpts line-clamp-3 — NEVER hard-crop mid-word | like/vote controls are pills w/ count + a visible liked accent state | on light palettes ambience must still read (tinted orbs, paper texture) | CONTRAST — text must pass against the ACTUAL pixels behind it: never white/light text on cream/ivory/paper backgrounds, never washed-out light text over bright photos | text over photography REQUIRES a directional scrim — an absolutely-positioned gradient overlay between photo and copy (bg-gradient-to-t from-black/60 via-black/20 to-transparent, or the equivalent in the page's palette), plus a soft text-shadow when the photo is busy | nav floating over a photo hero needs a backdrop treatment (backdrop-blur + a translucent dark tint, or a solid bar on scroll) — bare white links over a bright image = failure | fixed bars/panels anchor to viewport: inset-x-0 for bars, inset-y-0 + right-0 for drawers — never w-full alone (it anchors to the centered parent) | no orphaned decorative bars floating mid-page`

export const MOBILE = `mobile-first: 375px is the primary width | fluid type/spacing (clamp, min(), %, vw) — never fixed px layouts that overflow | NO 100vw/100vh assumptions — safe-area + dvh | tap targets ≥40px | no hover-only controls (touch has no hover) | controls reachable without horizontal scroll | above-the-fold must carry real content, not a 100vh hero void`

// The seed lives IN State and load() keeps it when storage holds no items: a skeleton that started at `items: []`
// was copied verbatim, and job boards shipped with zero listings — a seed array never assigned (breadth run 28), a
// save() of the empty list read back over the seed (run 27)
// A typed search reused filter: 'all' as its text and matched no item: `name.includes('all')` (dashboard, run 32)
// State.lvl held the option list ['Any','Junior',…] that render() then compared as the selected level: 0 jobs (job board, run 40)
export const APPSKEL = `APP SKELETON — use this exact architecture, style it to the theme:
const SEED = [ /* 6–12 realistic domain items */ ];
const State = { items: SEED, filter: 'all', query: '', cart: {}, ... }; // filter = category, 'all' skips it; query = typed search, '' skips it; both start skipped so the first render lists every SEED item; State holds selected values only — option lists are their own consts
const save = () => localStorage.setItem('app-state', JSON.stringify(State));
const load = () => { Object.assign(State, JSON.parse(localStorage.getItem('app-state') || '{}')); if (!State.items?.length) State.items = SEED; };
const el = id => document.getElementById(id);
const commit = (task, payload) => { /* mutate State per task */ save(); render(); };
const render = () => { /* rebuild lists/counts from State — ONLY DOM writer */ };
document.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b) commit(b.dataset.act, { id: b.closest('[data-id]')?.dataset.id, val: b.dataset.val }); });
init(): cache refs → load() → bind → render() LAST.`

export const SCROLLY = `SCROLLYTELLING — the scroll engine is ALREADY RUNNING in this page (runtime preloaded: gsap+ScrollTrigger+Lenis wired, custom cursor, grain, progress rail). You write ZERO boot/plumbing code — declare intent with attributes, or use window.SG for bespoke timelines:
DECLARATIVE (prefer): data-reveal (fade-rise on enter) | data-speed=".3|.7|1.4" (parallax, ≥3 distinct speeds/layers) | data-marquee="l|r" (scroll-scrubbed ticker) | data-count="92" (count-up) | data-tilt (pointer tilt) | data-scramble (glyph hover) | <div id="story" data-chapters> with .chapter children — auto pin+scrub crossfade + [data-rail] dot activation; append bespoke per-beat tweens via SG.storyTl.to(el,{...},beatIndex), never build the pin yourself
BESPOKE (window.SG): SG.gsap/SG.ScrollTrigger/SG.lenis live — write your own gsap timelines for hero objects, pinned sequences, scrubs
NEVER: new Lenis, your own rAF scroll loop, IntersectionObserver reveals, word-level text splitting (splits on ' ' into block spans = one word per line = FAILURE), CSS scroll-snap, window.scrollTo, re-emitting gsap/scrolltrigger/lenis/importmap tags — all already loaded
DEPTH RECIPE (apply all): (a) pinned chapters via data-chapters or a scrubbed SG.gsap pin timeline — crossfade+y-drift, tiny CSS glitch on entry; (b) ≥3 parallax layers via data-speed at distinct speeds; (c) ghost outline watermark (-webkit-text-stroke, transparent fill, huge) drifting counter-direction; (d) custom cursor + grain + progress rail are already on — design around them, don't rebuild
HARD RULES: document scrolls natively — never your own scroll container or fixed-height overflow wrapper | NEVER overflow:hidden/x-hidden on body/track/ancestors — kills pinning; overflow-x:clip only | no opacity-0 content left to JS without a trigger that owns it | a CSS gate class (.active/.on) that no JS toggles = DEAD GATE | no bracketed placeholder text like [ Visual: X ]`

// WEBGL — emitted only when pickGrammar routes 'webgl'. Kept out of the
// default prompt: a telescope/perfume gets it, a docs tool doesn't.
export const WEBGL = `WEBGL SCENE (mandatory for this domain): full-screen fixed <canvas> behind everything, ONE persistent Three.js scene — the importmap + postFX plumbing are ALREADY PROVIDED. In your <script type="module">: const THREE = await SG.three(); const composer = await SG.postFX(renderer,scene,camera,{strength:.55}); const {points,vel,geo} = await SG.points({count:9000,palette:[/*domain hues*/]}); — never emit importmap/CDN/composer boilerplate yourself | hero object = a real sculptural thing from the domain built in geometry (lathe bottle, iris aperture, coil — never a capsule/sphere primitive) in MeshPhysicalMaterial{iridescence:1,metalness,roughness<.2,clearcoat} + PMREMGenerator(RoomEnvironment) scene.environment; renderer.toneMapping=ACESFilmicToneMapping | PARTICLE FIELD: SG.points gives a clumped soft-sprite field — you author DOMAIN-NATIVE motion (perfume=vapor wisps rise · auth=scan sweeps · space=orbital drift — never generic float) and RESTRAINT: accents ≤20%, mostly near-white micro-specks, empty space between clumps | cursor proximity shimmer (brighten→white, lerp back) | ENTRANCE: particles converge from 3-4x scatter + hero scales in over ~2s — materialize, not pop | DEPTH: FogExp2 + radial glow sprite behind hero + misty floor gradient | one FIGURE-FORMATION moment: particles assemble into a domain shape (fingerprint, bloom, constellation) at one scroll section | scroll-velocity → bloom.strength swell + camera z-punch at chapter boundaries | lighting: key PointLight orbits slowly + color lerps per scroll section`

// GRAMMAR ROUTER — jev picks the presentation grammar per domain.
// webgl → WEBGL token joins the prompt; anything else stays DOM-native.
export const GRAMMARS = {
  webgl:
    'cinematic 3D scene — physical product/object/science where a sculptural hero + particle atmosphere IS the story (perfume bottle, telescope, car, synth)',
  console:
    'technical console — SaaS/infra/dev-tool where the product IS data: live event streams, request inspectors, terminal output, status pills',
  editorial:
    'editorial photographic — food/fashion/print-like domains won by photography + typography, ruled lists, paper texture',
  minimal: 'restrained minimal — plain DOM sections, no ambient scene at all',
}
export const pickGrammar = async (
  vague: string,
): Promise<{ grammar: string; conf: number }> => {
  const { judge, choice, pick, conf } =
    await import('@ship-fast/engine/sitegen/tsafe.ts')
  try {
    const { answers } = await judge(
      {
        g: choice(
          `Which presentation grammar best fits this website request? Pick by what the DOMAIN is, not by spectacle.`,
          GRAMMARS,
        ),
      },
      { request: vague },
    )
    const grammar = pick(answers.g)
    return {
      grammar: GRAMMARS[grammar as keyof typeof GRAMMARS] ? grammar : 'minimal',
      conf: conf(answers.g),
    }
  } catch {
    return { grammar: 'minimal', conf: 0 }
  }
}

// VIZ3DSKEL — the 6-token ladder, each verified in isolation (exp/viz3d_ab.ts):
// t1 engine boot | t2 seeded bodies | t3 lighting | t4 labels+orbits |
// t5 halo+starfield | t6 click panel. Numbers are load-bearing — tested.
export const VIZ3DSKEL = `3D SCENE RULES:
1. real Three.js via importmap three@0.160.0 + three/addons — ALL 3D code in ONE <script type="module">. Boot verbatim: <script type="importmap">{"imports":{"three":"https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js","three/addons/":"https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/"}}</script> then import * as THREE from 'three'; import { OrbitControls } from 'three/addons/controls/OrbitControls.js'; — addons import 'three' internally: without the importmap they 404; classic <script src> globals have no OrbitControls
2. seed a complete system on load, scattered angles (pivot.rotation.y = rng()*2π) | SCALE: every body radius ≥ 1/10 its orbit distance (or ≥15px on screen) — real proportions = invisible dots = failure | procedural CanvasTexture per body (gradient + hundreds of detail shapes — flat-color sphere = dead) | empty canvas = failure
3. lighting: PointLight(color, ~3, distance 0, decay 0) at the focal body + AmbientLight ≥0.5 + each body MeshStandardMaterial{emissive: ownColor, emissiveIntensity ~0.3} — bodies read COLORED on the night side, never black spheres; reflective solids get MeshPhysicalMaterial{clearcoat} + PMREMGenerator/RoomEnvironment scene.environment; connected structures get CylinderGeometry links
4. every body gets a DOM label — plain small text, no backplate/border — projected per frame (vector.project(camera) → translate), hidden when behind camera; orbit/path guide lines as thin rings
5. focal body = bright textured sphere + 2 additive Sprite halos carrying a radial-gradient CanvasTexture (map-less sprite = opaque quad, forbidden; halo ≤4x body radius, opacity ≤0.6) | background starfield = THREE.Points
6. Raycaster click on a body → slide-in info panel with its stats | bottom dock (speed slider + toggles) | camera starts wide AND elevated ~30-45° above the scene's dominant plane | resize handler | declare order: renderer → scene → camera → controls → lights → bodies → tick()`

export const AWWWARDS = `Awwwards-tier: one strong concept executed fully > many weak ideas | a signature interaction people remember | motion with weight — ease-out cubic, never linear | asymmetry + tension in layout | typography carries 70% of the design`

// MOTION BUDGET — one score node in decide.ts picks exactly one level.
// All three assume the SG runtime is injected (see runtime.ts): the model
// declares intent via data-* attrs, never boot code. Restraint scales UP
// with motion level: cinematic sites are choreographed, not busy.
export const MOTION_RESTRAINED = `MOTION BUDGET: RESTRAINED — reading/working first, motion never competes with content | allowed movement ONLY: data-reveal fade-rise as sections enter, hover states on interactive elements, bump/pop on changing numbers | NO parallax layers, NO marquee, NO pinning, NO tilt, NO scramble, NO ambient loops | every transition ≤600ms, ease-out | nothing may depend on scroll tricks to be readable`
export const MOTION_STANDARD = `MOTION BUDGET: STANDARD — polished life, zero boot code (runtime already running: gsap+ScrollTrigger+Lenis, window.SG; it auto-reveals unlabeled sections AND plays the hero entrance on load — headline rises, media settles — do NOT write your own hero timeline) | SCROLL: data-reveal on the CHILDREN of sections (headings, paragraphs, cards — NEVER on a whole <section> or a ≥80vh block, a gated slab that misfires blanks half the page), data-count on every stat, ONE data-marquee ticker, data-tilt on feature/media cards | hover: every interactive element answers with transform+shadow (translateY(-2px)) | NO pinned sections, NO scrubbed timelines, ≤2 parallax data-speed layers | transforms/opacity only — never animate layout props (top/left/width/height/margin) | one idea per element — never 2+ tweens fighting over the same property | any <img>/<video> uses ONLY URLs supplied in the request context — an invented stock URL is fatal; no fitting asset → build the visual from CSS/SVG/canvas`
export const MOTION_CINEMATIC = `MOTION BUDGET: CINEMATIC — every scroll earns a frame, choreographed not busy | HERO ENTRANCE IS PLAYED FOR YOU by the runtime (SplitText line-mask headline, staggered copy, media settles scale 1.12→1) — never write your own hero timeline; design the hero's DOM so it choreographs well: kicker, huge display headline, CTA, one hero media element | SCROLL: pinned chapters carry the narrative (data-chapters / scrubbed SG.gsap pin), ≥3 parallax data-speed layers on MEDIA blocks (images, figures, floats — never on a full-height <section>, a shifted slab blanks the band behind it), data-reveal on the CHILDREN of sections (never a whole <section> or ≥80vh block), section transitions ease (power2/power3/expo.out, .8–1.6s) — nothing snaps | SIGNATURE: the ONE signature moment below is routed for this brief — mark it with data-sg-m and never write gsap code yourself | RESTRAINT: ≤1 pinned track, ≤2 signature moments, motion never blocks reading or controls, nav always reachable | transforms/opacity only, will-change sparingly on hero/pinned elements | grain+cursor+progress rail are already running — compose with them, don't rebuild | any <img>/<video> uses ONLY URLs supplied in the request context — an invented stock URL is fatal; no fitting asset → build the hero from CSS/SVG/canvas composition`

// ── model-authored motion primitives ────────────────────────────────────────
// The generator never writes GSAP. It marks an element data-sg-m="<verb>" and
// the runtime performs it. Keeping authorship in the model (WHICH moment, WHERE,
// over WHAT content) is what stops every generated site converging on one look,
// while keeping execution in the runtime is what stops a bespoke moment from
// blanking the page.
export const MOTION_PRIMITIVES = `MOTION PRIMITIVES: mark elements with data-sg-m="<verb>" and the runtime performs them — never write gsap calls yourself | draw=<svg> whose stroke draws itself (data-sg-dur, data-sg-stagger, data-sg-scrub to tie it to scroll) | morph=one shape becoming another (first child morphs into [data-sg-morph-to] siblings) | mask=typography revealed line-by-line (data-sg-mask="lines|words") | path=an element travelling an SVG route (data-sg-path="#selector") | sweep=a container's children assembling in sequence (data-sg-y for travel distance) | count=a number counting up (data-sg-count, data-sg-fmt="f" for decimals) | every verb accepts data-sg-dur, data-sg-ease, data-sg-stagger and data-sg-scrub | under reduced-motion every one of these renders already-visible, so content is never withheld`

// One signature moment per brief, routed by what the brief is ABOUT — that
// routing is what guarantees a spread of moments across generations instead of
// every site reaching for the same drawn line.
export const SIGNATURE_VERBS: Record<string, string> = {
  draw: `SIGNATURE MOMENT — REQUIRED, exactly one, and it MUST appear in the markup: this brief is about geometry, so author one self-drawing SVG. Copy this shape exactly, with your own real path geometry inside it:
<svg data-sg-m="draw" data-sg-dur="1.4" data-sg-scrub viewBox="0 0 300 120"><path d="M0,80 C50,20 100,110 150,60 S250,30 300,70" fill="none" stroke="currentColor" stroke-width="2"/></svg>
Use the real geometry of THIS page's subject (a contour, an axis, a hull profile) — not a decorative squiggle. Wrap it in <figure> with a <figcaption>.`,
  morph: `SIGNATURE MOMENT — REQUIRED, exactly one, and it MUST appear in the markup: this brief is about a state change, so author one shape that becomes another. Copy this shape exactly:
<svg data-sg-m="morph" viewBox="0 0 100 100" width="220"><circle data-sg-morph-to cx="50" cy="50" r="30" fill="currentColor"/><rect data-sg-morph-to x="20" y="20" width="60" height="60" fill="currentColor"/></svg>
The first child morphs into the second; both shapes must mean something here.`,
  mask: `SIGNATURE MOMENT — REQUIRED, exactly one, and it MUST appear in the markup: this brief carries a claim worth reading, so author one typographic reveal. Copy this shape exactly:
<h2 data-sg-m="mask" data-sg-mask="lines" data-sg-dur="1.1">Your multi-line claim that wraps to at least two lines</h2>
Size it so it genuinely wraps — the line-by-line mask only reads when there are several lines.`,
  path: `SIGNATURE MOMENT — REQUIRED, exactly one, and it MUST appear in the markup: this brief is about something travelling, so author one element on a real route. Copy this shape exactly:
<svg viewBox="0 0 300 100"><path id="sg-route" d="M10,50 C80,10 160,90 290,50" fill="none" stroke="currentColor"/></svg><div data-sg-m="path" data-sg-path="#sg-route" data-sg-dur="2"></div>
The path must be THIS page's actual journey, and the id must match.`,
  sweep: `SIGNATURE MOMENT — REQUIRED, exactly one, and it MUST appear in the markup: this brief has an ordered story, so author one group that assembles in sequence. Copy this shape exactly:
<div data-sg-m="sweep" data-sg-stagger="0.07" data-sg-y="30"><p>First</p><p>Second</p><p>Third</p></div>
Use the real ordered steps/process/ranking of THIS brief as the children — the sequence is the point.`,
  none: `SIGNATURE MOMENT: none needed — the entrance plus scroll reveals carry this page. Do not force one.`,
}

export type Category = { hero?: string; activate: string; suppress: string }

/** Per-category field overrides — evaluation harness only (art-director loop). */
export type CategoryOverrides = Partial<Record<string, Partial<Category>>>

export const CATEGORIES: Record<string, Category> = {
  app: {
    activate:
      'seed the primary surface — ≥6 items, never 1 | every displayed stat derives from the seeded items | per-item row controls (complete/edit/delete) | summary header strip (streaks/totals/rings) | domain-native item art: <img> per item or thematic icons | filter chips + sort select | settings drawer | live clock where temporal | progress rings/bars w/ color thresholds | FAB for primary creation | inline rename on click | undo toast for destructive ops',
    suppress:
      'empty dashboard, dead metrics, missing controls, unstyled inputs, marketing hero on a tool brief, ANY photography — every visual on a data/tool surface is CSS/SVG/canvas data-viz built from the seeded items',
  },
  content: {
    activate:
      'seed the primary surface — ≥6 items, never 1 | article cards w/ cover <img> alt="{subject} editorial photography" + tag + read-time | reading progress bar on open | pull-quote styling | author line + date | TOC/sidebar for long reads | prev/next article nav | monospace data accents | margin annotations | drop-cap on lead paragraph',
    suppress: 'thin content, generic blog look, missing navigation',
  },
  commerce: {
    activate:
      'seed ≥8 products — never 1 | every card: product <img> (alt="{generic-object} studio product photo" — describe the OBJECT type + material/angle, never the brand name: "mechanical keyboard switch, brass stem" not "Gateron Yellow"), price tabular-nums, badge/specs, add button | cart drawer w/ line thumbs reusing the item img field (same alt → same photo), qty steppers, remove, subtotal, checkout CTA | badge count + toast on add | filter chips row + sort select | search input | category tabs | skeleton→content on load | marquee ticker of perks',
    suppress:
      'grid of identical cards, dead add buttons, missing cart state, generic stock look',
  },
  landing: {
    hero: 'viewport-locked hero: brand kicker + huge fluid h1 + CTA + ambient canvas/3D behind',
    activate:
      'scroll progress bar | live product mock in hero (streaming rows, sparkline) not a screenshot — or a hero <img> (alt="{product} hero shot") when the product is physical | marquee logo strip | numbered story rows (01/CAPTURE vertical labels) | bento grid w/ mini-viz (bars, rings) | stats row, pull-quote, glowing CTA panel | fixed blurred nav w/ scrolled-state | nav items are <a href="#id"> anchors to real page sections — a nav <button> with no target = dead control = failure | a physical-product landing uses relevant supplied Pexels/Unsplash photos as supporting imagery; an exact named product without supplied photography uses an honestly labelled original SVG/CSS illustration | reveal-on-scroll | prefers-reduced-motion fallback',
    suppress:
      'static generic page, no narrative, missing CTA, disconnected sections',
  },
  viz3d: {
    activate:
      'viewport-filling spatial canvas | ENGINE RULE: any ask containing "3D" or naming a 3D structure (molecule, planet, globe, object, terrain, system) → real Three.js via VIZ3DSKEL + OrbitControls — a 2D-canvas substitute for a 3D ask is a failure; pure particle/flow/scroll-journey scenes → 2D canvas ctx + rAF is fine | never CSS-transform fake 3D | HUD chrome (data-logo mark or wordmark + brand top-left, stats top-right, tabular-nums) | bottom control dock | vignette+grain | scene objects fill ≥40% of frame | resize handling',
    suppress:
      'static image, missing interactivity, unreadable labels, invisible real-scale bodies',
  },
  media: {
    activate:
      'REAL AUDIO — simulated playback = FAILURE. Wire EXACTLY: <audio id="player"></audio> in markup (NO crossOrigin attr — the host sends no CORS headers, it would block loading; and NEVER call createMediaElementSource on it — that mutes output entirely); const audio = el("player"); audio.src = `https://www.soundhelix.com/examples/mp3/SoundHelix-Song-${track.n}.mp3` (n=1..16 per track) | play → audio.play() | timeupdate → progress bar; seek writes audio.currentTime; volume writes audio.volume; mute button writes audio.muted AND swaps the icon; ended → next track | NEVER setInterval-driven progress | visualizer = canvas bars animated while isPlaying (decorative — audio never enters WebAudio) | track artwork selects only exact supplied Pexels/Unsplash image URLs stored on each track; never build image URLs or call an image-generation service; omit artwork when no relevant asset is supplied | seed ≥6 tracks | keyboard space/arrows',
    suppress: 'broken media, dead transport, no playlist selection',
  },
  social: {
    activate:
      'seed the primary surface — ≥6 items, never 1 | every displayed stat derives from the seeded items | EVERY post has an action row — vote/reply/save/share ≥4 controls per post (feeds reach 100+ controls this way) | feed + composer card | domain-metaphor vote button (book spine, star, arrow) w/ count bump | avatars: <img> alt="{name}, portrait headshot" or hash-colored initials | post images where content wants photos: <img> with descriptive alt | relative timestamps ("2h ago") | char counter w/ over-limit | expandable reply threads | SEPARATE sort-tabs row AND filter-chips row | live count meta ("8 pins · 21 replies · sorted by HOT") | optimistic render | rich inline formatting («title»→italic)',
    suppress:
      'dead interaction buttons, no feedback states, single-column text feed',
  },
  game: {
    activate:
      'the game loop is REAL — playable start to win/lose on load, not a mockup | requestAnimationFrame or tick loop driving state | score/timer/level HUD in tabular-nums | keyboard AND pointer input | pause/restart | difficulty ramp | game-over overlay w/ stats + replay | juice: screen-shake, particles, hit-flash on events',
    suppress: 'fake unplayable board, missing win/lose state, dead controls',
  },
  form: {
    activate:
      'multi-step or long-form flow w/ live progress | every input real (select/range/checkbox/radio/text) — custom-styled, never default | live preview/summary panel updating as fields change | inline validation w/ messages, submit → success state w/ reference number | step transitions animated | keyboard-navigable',
    suppress: 'plain form dump, dead submit, no feedback',
  },
}

export const pickCategory = async (
  vague: string,
): Promise<{ cat: string; conf: number }> => {
  const { AI } = await import('./ai.ts')
  const ai = new AI()
  const cats = Object.keys(CATEGORIES).join(', ')
  const r = await ai.call(
    `Classify a website request into exactly one category: ${cats}, or 'other'. Respond JSON {"cat":"...","conf":0-1}`,
    vague,
    {
      maxTokens: 300,
      reasoning: { enabled: false },
      schema: {
        type: 'object',
        properties: { cat: { type: 'string' }, conf: { type: 'number' } },
        required: ['cat', 'conf'],
      },
    },
  )
  const j = JSON.parse((r.text || '').match(/\{[\s\S]*\}/)?.[0] || '{}')
  return { cat: CATEGORIES[j.cat] ? j.cat : 'other', conf: j.conf || 0 }
}
