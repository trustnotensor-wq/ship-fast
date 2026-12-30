/**
 * Pure pieces of the reel candidate screen (src/routes/api/flywheel/screen.ts):
 * the vision rubric, its response parser and the in-page keyframe settle.
 *
 * Why the rubric judges the website and not "the video": the screen only sees
 * raw site screenshots. The reel adds hook text, motion, a phone frame and
 * branding around them. The previous rubric asked whether these still frames
 * would "STOP A THUMB as a vertical short", so the judge marked every site
 * down for being a static screen recording ("lacks motion", "not content",
 * "desktop screenshot" — even for responsive mobile pages): on 14 staging
 * candidates it scored 2–4, so nothing ever cleared the bar of 7. The rubric
 * below scores what the screen can actually see — the site's craft on a
 * phone — with explicit anchors, so the bar means "art-directed site".
 *
 * No I/O, no env — unit-tested in Node.
 */

/** capture-agent-video.ts records the site at exactly this viewport. */
export const REEL_VIEWPORT = { width: 390, height: 844 } as const

/** Scroll positions, as a fraction of scrollable distance, that get judged. */
export const REEL_KEYFRAMES = [0, 0.35, 0.7] as const

/**
 * Minimum vision score to be published: rubric anchor 7 = "strong — clearly
 * art-directed, a site you would happily show as an example". Unchanged from
 * the previous bar; what changed is that the rubric now measures the site.
 */
export const REEL_MIN_SCORE = 7

/** Briefs are user text: collapse whitespace and cap what the judge sees. */
const briefForJudge = (prompt: string | undefined) =>
  (prompt ?? '').replace(/\s+/g, ' ').trim().slice(0, 200)

export const buildReelScreenPrompt = (prompt: string | undefined): string =>
  `You are screening AI-generated websites for a short-form video series. ` +
  `Each video shows one site scrolling inside a phone frame; the video adds its own ` +
  `hook text, motion and branding around it. Judge ONLY the website. Do not penalise ` +
  `the frames for being still screenshots, for having no hook or caption, or for ` +
  `lacking motion -- the video supplies all of that.\n\n` +
  `The frames are the top, ~35% and ~70% scroll positions of the site rendered on a ` +
  `390x844 phone. It was generated from this brief: "${briefForJudge(prompt)}".\n\n` +
  `Score 0-10: how good does this site look on a phone -- would a viewer think "I want a site like that"?\n` +
  `- 0-2 broken: blank or mostly empty frames, overlapping or clipped text, broken images, unreadable layout.\n` +
  `- 3-4 weak: generic template look, cramped or very sparse, low contrast, or does not match the brief.\n` +
  `- 5-6 decent: clean, coherent and readable on a phone, but nothing memorable.\n` +
  `- 7-8 strong: clearly art-directed -- confident typography, imagery that fits the brief, good spacing and colour; a site you would happily show as an example.\n` +
  `- 9-10 exceptional: striking and distinctive.\n` +
  `Respond with ONLY a JSON object {"score": <integer 0-10>, "note": "<max 12 words>"}.`

/**
 * Parses the judge's reply. Only a `"score": N` field counts — a bare number
 * anywhere in prose (e.g. "390x844") must never become a score.
 */
export const parseVisionScore = (
  text: string,
): { score: number | null; note: string } => {
  const scoreMatch = text.match(/"score"\s*:\s*(-?[\d.]+)/)
  const note = text.match(/"note"\s*:\s*"([^"]*)"/)?.[1]?.slice(0, 60) ?? ''
  if (!scoreMatch) return { score: null, note: note || 'unparsed' }
  const score = Number(scoreMatch[1])
  return {
    score: Number.isFinite(score) ? Math.max(0, Math.min(10, score)) : null,
    note,
  }
}

/**
 * In-page script: bring scroll position `y` into a settled state before the
 * keyframe screenshot.
 *
 * The old screen jumped straight to y and shot 250ms later. Generated sites
 * reveal sections on scroll (IntersectionObserver + CSS transitions of
 * 0.6–1s) and lazy-load images, so the 35% / 70% frames were captured
 * mid-fade or with empty image boxes ("Kenya AA" alt text, half-dark menu
 * cards) — frames the reel never shows, because the reel capture scrolls
 * continuously and gives each section seconds to settle. This walks to `y`
 * in half-viewport steps (observers fire on the way, like a user scroll),
 * waits up to 2.5s for in-viewport images, then completes finite CSS/WAAPI
 * animations so reveals are judged in their end state.
 * Resolves to the number of in-viewport images still loading.
 */
export const settleAtScrollScript = (y: number): string => `(async () => {
  const y = ${Math.max(0, Math.round(y))};
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const step = Math.max(200, Math.round(innerHeight / 2));
  let cur = scrollY;
  while (Math.abs(y - cur) > step) {
    cur += Math.sign(y - cur) * step;
    window.scrollTo({ top: cur, behavior: 'instant' });
    await sleep(60);
  }
  window.scrollTo({ top: y, behavior: 'instant' });
  const pending = () => [...document.images].filter((i) => {
    const r = i.getBoundingClientRect();
    return r.bottom > 0 && r.top < innerHeight && r.width > 0 && !i.complete;
  }).length;
  await sleep(150);
  const deadline = Date.now() + 2500;
  while (pending() > 0 && Date.now() < deadline) await sleep(100);
  for (const a of document.getAnimations()) {
    try {
      if (a.effect && a.effect.getComputedTiming().iterations !== Infinity) a.finish();
    } catch {}
  }
  await sleep(150);
  return pending();
})()`
