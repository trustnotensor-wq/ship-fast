/**
 * Hook rotation for flywheel reels — picks the on-screen opening hook so
 * consecutive posts never repeat and alternate between hook archetypes.
 */
import type { ViralHookPattern } from './viral-brief'

/**
 * Interleaves templates across ranked archetypes: best archetype's first
 * template, second archetype's first template, ... then each archetype's
 * second template. Consecutive picks therefore change archetype, not just
 * wording, while the best-scoring patterns still come first.
 */
export const interleaveHookTemplates = (
  hooks: Pick<ViralHookPattern, 'templates'>[],
): string[] => {
  const depth = Math.max(0, ...hooks.map((h) => h.templates.length))
  const ordered: string[] = []
  for (let i = 0; i < depth; i++) {
    for (const hook of hooks) {
      const template = hook.templates[i]?.trim()
      if (template && !ordered.includes(template)) ordered.push(template)
    }
  }
  return ordered
}

/** How many top-ranked unused templates a seeded pick chooses between. */
export const SEEDED_HOOK_POOL = 3

/**
 * Picks the next hook text.
 *
 * `recentHookTexts` is newest-first (e.g. the last few flywheel winners).
 * Without `rand`: the highest-ranked template not used recently. With a
 * seeded `rand` (0..1): one of the top SEEDED_HOOK_POOL unused templates, so
 * windows vary while still favouring the best archetypes — same seed, same
 * pick. When every template was used, returns the one used longest ago.
 * Returns undefined when there is nothing to choose from — callers keep the
 * composition's default opening.
 */
export const pickHookText = (
  hooks: Pick<ViralHookPattern, 'templates'>[],
  recentHookTexts: readonly string[],
  rand?: () => number,
): string | undefined => {
  const candidates = interleaveHookTemplates(hooks)
  if (candidates.length === 0) return undefined
  const unused = candidates.filter((c) => !recentHookTexts.includes(c))
  if (unused.length > 0) {
    if (!rand) return unused[0]
    const pool = unused.slice(0, SEEDED_HOOK_POOL)
    return pool[Math.floor(rand() * pool.length) % pool.length]
  }
  // All used: the one whose most recent use is furthest back.
  return [...candidates].sort(
    (a, b) => recentHookTexts.indexOf(b) - recentHookTexts.indexOf(a),
  )[0]
}
