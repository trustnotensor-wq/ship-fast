/**
 * One-off: fetch HackUGC intelligence and print the viral brief + the hook the
 * flywheel would pick next. Read-only — writes nothing to Convex.
 *
 * Usage: bun packages/ship-fast-video/scripts/fetch-viral-brief.ts
 */
import { pickHookText } from '../src/hook-rotation.ts'
import {
  buildViralCaptionGuidance,
  fetchViralBrief,
} from '../src/viral-brief.ts'

const result = await fetchViralBrief()
if (!result.ok) {
  console.error(`❌ Viral brief fetch failed: ${result.reason}`)
  process.exit(1)
}

const { brief } = result
const hookText = pickHookText(brief.hooks, [])
console.log(JSON.stringify(brief, null, 2))
console.log(`\n🪝 Next hook: ${hookText ?? '(none)'}`)
console.log(
  `\n📝 Caption guidance:\n${buildViralCaptionGuidance(brief, hookText)}`,
)
