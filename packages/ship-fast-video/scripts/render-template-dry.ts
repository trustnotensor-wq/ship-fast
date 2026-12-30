/**
 * Dry run of one reel template — the worker's real capture + render path
 * (render-template-job.ts) with NO Slack, Metricool or Convex writes. Prints
 * the rendered mp4 path and the post metadata the worker would use.
 *
 * Usage (in the app container, with the app's env):
 *   tsx packages/ship-fast-video/scripts/render-template-dry.ts \
 *     <realtime-build|site-tapthrough|meme-label> <sessionId> "<hook>" [appOrigin]
 *
 * realtime-build performs a REAL generation on the service account (quota
 * applies); sessionId only seeds the prompt pick there.
 */
import { renderTemplateForJob } from './render-template-job.ts'
import { HOOK_ARCHETYPES } from '../src/viral-brief.ts'
import {
  buildPlatformMetadata,
  selectViralWindowSpec,
} from '../src/platform-metadata.ts'

const [template, sessionId, hook, originArg] = process.argv.slice(2)
if (!template || !sessionId) {
  console.error(
    'Usage: render-template-dry.ts <template> <sessionId> "<hook>" [appOrigin]',
  )
  process.exit(1)
}
const appOrigin =
  originArg || process.env.APP_BASE_URL || 'https://staging.ship-fast.ai'

// A real window spec built from the live archetype table, hook forced to
// the one given (or the archetype's first template).
const brief = {
  source: 'hackugc' as const,
  fetchedAt: Date.now(),
  sourceUpdatedAt: Date.now(),
  ageDays: 0,
  stale: false,
  relevantCount: 1,
  totalCount: 1,
  hooks: HOOK_ARCHETYPES.map((a) => ({
    id: a.id,
    label: a.label,
    score: 1,
    sampleSize: 1,
    captionAngle: a.captionAngle,
    templates: hook && a.templates.includes(hook) ? [hook] : a.templates,
    examples: [],
  })),
  formats: [],
  learnings: [],
}
const spec = selectViralWindowSpec({
  brief: {
    ...brief,
    hooks: hook
      ? brief.hooks.filter((h) => h.templates.includes(hook))
      : brief.hooks,
  },
  windowStart: Date.now(),
  sessionId,
  recentHookTexts: [],
  language: 'en',
  siteUrl: 'ship-fast.ai',
})
const inputProps: Record<string, unknown> = {
  reelTemplate: template,
  hookText: spec?.hookText ?? hook,
  viralSpec: spec,
  platformMetadata: spec ? buildPlatformMetadata(spec) : undefined,
  siteUrl: 'ship-fast.ai',
  promptText: '',
}

const out = await renderTemplateForJob({ inputProps, sessionId, appOrigin })
if (!out) {
  console.log('RESULT: fell back to showcase (see warning above)')
  process.exit(2)
}
console.log(
  `RESULT: ${JSON.stringify({ template: out.template, output: out.result.outputPath, loudness: out.result.loudness.after, metTarget: out.result.loudness.metTarget, slack: out.slackLine })}`,
)
console.log(
  `METADATA: ${JSON.stringify({ hook: inputProps.hookText, prompt: inputProps.promptText, secs: inputProps.generationSeconds, yt: (inputProps.platformMetadata as { youtube?: { title?: string } } | undefined)?.youtube?.title })}`,
)
const { cleanupTemplateFiles } = await import('./render-template-job.ts')
await cleanupTemplateFiles(out.cleanup)
process.exit(0)
