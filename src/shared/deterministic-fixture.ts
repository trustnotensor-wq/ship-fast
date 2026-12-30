/**
 * Deterministic generation fixture — the token-free, database-free path
 * driven by the `generation.deterministic` feature flag.
 *
 * When the flag resolves on, `POST /api/sessions/create` returns a synthetic
 * `det-` session id WITHOUT creating a session row: no Convex writes, no
 * moderation/language model calls, no engine dispatch. The client navigates
 * to `/generate/<det-id>` exactly like a real launch — the launch handoff,
 * brand-logo choreography, intro loader, and chip flyouts all run
 * identically — but the route renders `DeterministicSessionPage`, which
 * mounts the fixed document below directly into `GeneratedModulePreview`.
 * Nothing is persisted; refreshing the URL replays the same byte-identical
 * page because it is rebuilt from this module, not fetched.
 *
 * The fixture's hero IS a photo waterfall (masonry columns). Every tile
 * reuses the same small set of stable image URLs that are also fed to the
 * intro loader, so the floating media chips always find their committed
 * <img> inside the generated site by URL pathname and fly to the same
 * target rects on every run. That is the whole point: the
 * generation→reveal photo transition becomes a repeatable visual test with
 * a fixed answer, instead of depending on what the model emitted.
 */

/**
 * Stable photo links — the same URLs every run, shared between the loader
 * chips and the waterfall tiles. Pinned `images.pexels.com` asset URLs (all
 * verified 200); never searched or model-picked, so the chip→image matching
 * is identical run after run.
 */
export const DETERMINISTIC_IMAGE_URLS = [
  'https://images.pexels.com/photos/1307698/pexels-photo-1307698.jpeg?auto=compress&cs=tinysrgb&w=940',
  'https://images.pexels.com/photos/1267320/pexels-photo-1267320.jpeg?auto=compress&cs=tinysrgb&w=940',
  'https://images.pexels.com/photos/3769021/pexels-photo-3769021.jpeg?auto=compress&cs=tinysrgb&w=940',
  'https://images.pexels.com/photos/3183197/pexels-photo-3183197.jpeg?auto=compress&cs=tinysrgb&w=940',
  'https://images.pexels.com/photos/4050315/pexels-photo-4050315.jpeg?auto=compress&cs=tinysrgb&w=940',
  'https://images.pexels.com/photos/2467506/pexels-photo-2467506.jpeg?auto=compress&cs=tinysrgb&w=940',
  'https://images.pexels.com/photos/1103970/pexels-photo-1103970.jpeg?auto=compress&cs=tinysrgb&w=940',
  'https://images.pexels.com/photos/414612/pexels-photo-414612.jpeg?auto=compress&cs=tinysrgb&w=940',
] as const

const TILE_CAPTIONS = [
  'Field notes',
  'The long table',
  'Studio morning',
  'City grid',
  'Second pass',
  'Off-season',
  'Northbound',
  'Still water',
] as const

// Waterfall rhythm — varied tile heights inside CSS columns so the masonry
// packs differently per column while staying pixel-identical every run.
// Ratios stay short so every flyout target lands inside the first viewport.
const TILE_RATIOS = [
  '1/1',
  '4/5',
  '3/4',
  '1/1',
  '4/5',
  '3/4',
  '1/1',
  '4/5',
] as const

const buildWaterfallTiles = (pending: boolean) =>
  DETERMINISTIC_IMAGE_URLS.map(
    (
      src,
      index,
    ) => `      <figure class="tile"${pending ? ' data-pending' : ''} style="--r:${TILE_RATIOS[index]}">
        <img src="${src}" alt="${TILE_CAPTIONS[index]}" loading="eager">
        <figcaption>${TILE_CAPTIONS[index]}</figcaption>
      </figure>`,
  ).join('\n')

/**
 * `pending` renders every waterfall tile uncommitted (display:none) so the
 * deterministic page can commit them one by one, simulating a streaming
 * generation; the intro chips fly to each tile as it appears.
 */
export const buildDeterministicSiteHtml = (pending = false) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Cascade — Photo Journal</title>
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html { scroll-behavior: smooth; }
  body {
    font-family: 'Avenir Next', 'Segoe UI', system-ui, -apple-system, sans-serif;
    background: #0c0e12;
    color: #ece7df;
    -webkit-font-smoothing: antialiased;
  }
  header {
    display: flex; align-items: center; justify-content: space-between;
    padding: 14px 5vw;
    border-bottom: 1px solid rgba(236,231,223,0.08);
  }
  .brand { font-size: 13px; letter-spacing: 0.42em; text-transform: uppercase; }
  nav { display: flex; gap: 24px; }
  nav a { color: rgba(236,231,223,0.55); text-decoration: none; font-size: 11px; letter-spacing: 0.14em; text-transform: uppercase; }
  nav a:hover { color: #ece7df; }
  .hero {
    display: flex; align-items: baseline; gap: 32px;
    padding: 22px 5vw 18px;
  }
  .hero .kicker { font-size: 11px; letter-spacing: 0.4em; text-transform: uppercase; color: #d8a24a; white-space: nowrap; }
  .hero h1 { font-size: clamp(22px, 2.6vw, 40px); line-height: 1.05; font-weight: 500; letter-spacing: -0.02em; max-width: 26ch; }
  .hero .lede { display: none; }
  .waterfall {
    padding: 0 5vw 8vh;
    columns: 4;
    column-gap: 14px;
  }
  @media (max-width: 960px) { .waterfall { columns: 3; } }
  @media (max-width: 560px) { .waterfall { columns: 2; } }
  .tile {
    position: relative;
    break-inside: avoid;
    margin-bottom: 14px;
    border-radius: 12px;
    overflow: hidden;
    background: #161a22;
  }
  .tile[data-pending] { display: none; }
  .tile img {
    display: block;
    width: 100%;
    aspect-ratio: var(--r);
    object-fit: cover;
  }
  .tile figcaption {
    position: absolute; left: 0; right: 0; bottom: 0;
    padding: 28px 12px 10px;
    font-size: 10px; letter-spacing: 0.2em; text-transform: uppercase;
    color: rgba(236,231,223,0.92);
    background: linear-gradient(180deg, transparent, rgba(6,8,11,0.78));
  }
  .notes { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; padding: 0 5vw 10vh; }
  @media (max-width: 960px) { .notes { grid-template-columns: 1fr; } }
  .note { border: 1px solid rgba(236,231,223,0.1); border-radius: 14px; padding: 20px 22px; background: rgba(236,231,223,0.025); }
  .note h2 { font-size: 13px; letter-spacing: 0.2em; text-transform: uppercase; color: #d8a24a; margin-bottom: 10px; }
  .note p { color: rgba(236,231,223,0.6); font-size: 13.5px; line-height: 1.6; }
  footer { padding: 28px 5vw 36px; border-top: 1px solid rgba(236,231,223,0.08); color: rgba(236,231,223,0.4); font-size: 12px; display: flex; justify-content: space-between; }
</style>
</head>
<body>
  <header>
    <div class="brand">Cascade</div>
    <nav><a href="#stories">Stories</a><a href="#archive">Archive</a><a href="#about">About</a></nav>
  </header>
  <section class="hero">
    <p class="kicker">Issue 04 — Terrains</p>
    <h1>A journal of places that keep their shape.</h1>
    <p class="lede">Photographs filed in the order the land presented them — a waterfall of frames, each holding the position it was given.</p>
  </section>
  <section class="waterfall" id="archive">
${buildWaterfallTiles(pending)}
  </section>
  <section class="notes" id="stories">
    <article class="note"><h2>Method</h2><p>Frames are committed in capture order. The grid never re-sorts; a photograph keeps the slot it earned.</p></article>
    <article class="note"><h2>Print</h2><p>Every tile carries a fixed link — the same plate is reprinted identically in each edition.</p></article>
    <article class="note"><h2>Route</h2><p>Issue 05 follows the river inland. Archive subscribers get the first proof sheet.</p></article>
  </section>
  <footer><span>Cascade Journal</span><span>Field issue — MMXXVI</span></footer>
</body>
</html>`

/**
 * Synthetic session id for deterministic runs. The `det-` prefix can never
 * collide with a Convex `Id<'sessions'>` (base32, no hyphens), so every
 * code path that receives a session id can detect the fixture cheaply and
 * skip Convex entirely.
 */
export const DETERMINISTIC_SESSION_ID_PREFIX = 'det-'

export const isDeterministicSessionId = (sessionId: string): boolean =>
  sessionId.startsWith(DETERMINISTIC_SESSION_ID_PREFIX)

/**
 * Harness argument: a `det-iframe-` id renders the same fixture through the
 * production sandboxed preview iframe (GeneratedModulePreview + its
 * postMessage flyout bridge) instead of inline, so the real-site reveal path
 * can be watched with a fixed answer. Open `/generate/det-iframe-<anything>`.
 */
export const DETERMINISTIC_IFRAME_SESSION_ID_PREFIX = 'det-iframe-'

export const isDeterministicIframeSessionId = (sessionId: string): boolean =>
  sessionId.startsWith(DETERMINISTIC_IFRAME_SESSION_ID_PREFIX)

export const createDeterministicSessionId = (): string =>
  `${DETERMINISTIC_SESSION_ID_PREFIX}${crypto.randomUUID()}`
