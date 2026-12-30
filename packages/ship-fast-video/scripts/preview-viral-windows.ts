/**
 * Fetches HackUGC live and prints the per-window viral spec + Instagram /
 * YouTube / TikTok metadata for N consecutive flywheel windows of a sample
 * session, feeding each window's hook into the next window's "recent winners"
 * exactly like the flywheel does. Read-only — writes nothing to Convex.
 *
 * Usage: bun packages/ship-fast-video/scripts/preview-viral-windows.ts [sessionId] [language] [windows]
 */
import {
  buildPlatformMetadata,
  selectViralWindowSpec,
  windowStartFor,
} from '../src/platform-metadata.ts'
import { fetchViralBrief } from '../src/viral-brief.ts'

const sessionId = process.argv[2] ?? 'sample-session'
const language = process.argv[3] ?? 'en'
const windows = Number(process.argv[4] ?? 3)
const WINDOW_HOURS = 3

const result = await fetchViralBrief()
if (!result.ok) {
  console.error(`❌ HackUGC fetch failed: ${result.reason}`)
  process.exit(1)
}
const { brief } = result
console.log(
  `HackUGC: ${brief.relevantCount}/${brief.totalCount} in-niche · source ${new Date(brief.sourceUpdatedAt).toISOString()} (${brief.ageDays}d${brief.stale ? ', stale' : ''})`,
)
console.log(
  `Top hashtags: ${(brief.hashtags ?? []).map((h) => `#${h.tag}`).join(' ')}\n`,
)

const recent: string[] = []
const first = windowStartFor(Date.now(), WINDOW_HOURS)
for (let w = 0; w < windows; w++) {
  const spec = selectViralWindowSpec({
    brief,
    windowStart: first + w * WINDOW_HOURS * 60 * 60 * 1000,
    sessionId,
    recentHookTexts: recent.slice(0, 5),
    language,
    siteUrl: `${sessionId}.ship-fast.ai`,
  })
  if (!spec) {
    console.log('No spec (brief has no hooks)')
    break
  }
  recent.unshift(spec.hookText)
  const meta = buildPlatformMetadata(spec)
  console.log(`════ Window ${w + 1}: ${spec.windowStartIso}`)
  console.log(
    JSON.stringify(
      {
        seed: spec.seed,
        hook: spec.hookText,
        archetype: spec.hookArchetypeId,
        titleArm: spec.titleArm,
        titleFrame: spec.titleFrame,
        // Reference only — the render has one layout.
        hackugcTopFormat: spec.formatLabel,
      },
      null,
      2,
    ),
  )
  console.log(JSON.stringify(meta, null, 2))
}
