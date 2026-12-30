import { internalAction } from './_generated/server'
import { api, internal } from './_generated/api'
import type { Id } from './_generated/dataModel'
import { v } from 'convex/values'
import { siteCtaLines } from '../packages/ship-fast-video/src/cta'

/**
 * Auto-promote flywheel orchestrator.
 *
 * Runs as a Convex action (can do async work + call external services):
 * 1. Find the best validated-but-unposted session
 * 2. Fetch its data (prompt, sections, brand, URL)
 * 3. Create a video job (queued)
 * 4. Render the video via Remotion (runs on VPS, not in Convex)
 * 5. Post to LinkedIn (or dry-run: just render + log)
 * 6. Update the video job status
 *
 * Called by the daily cron in crons.ts.
 *
 * NOTE: Remotion rendering and LinkedIn posting happen in a separate VPS
 * worker process, not inside Convex (which can't run headless Chrome or
 * handle long-running video renders). The Convex action orchestrates:
 * it picks the candidate, creates the job, and signals the VPS worker.
 * The VPS worker polls for queued jobs, renders, and posts.
 */

const DRY_RUN_DEFAULT = true // Start in dry-run mode — flip to false once trusted

export const runAutoPromote = internalAction({
  args: {
    dryRun: v.optional(v.boolean()),
  },
  handler: async (
    ctx,
    args,
  ): Promise<
    | { skipped: true; reason: string }
    | {
        sessionId: string
        jobId: Id<'videoJobs'>
        dryRun: boolean
        caption: string
      }
  > => {
    const dryRun = args.dryRun ?? DRY_RUN_DEFAULT

    // `videoFlywheel.enabled` masters every automatic video path — the daily
    // auto-promote render is one of them, not an exception.
    const config = await ctx.runQuery(internal.telemetry.getFlywheelConfig, {})
    if (!config.enabled) {
      console.log('Auto-promote skipped: videoFlywheel.enabled is off.')
      return { skipped: true, reason: 'flywheel_disabled' }
    }

    // Step 1: Find the best validated, unposted session
    const candidate = await ctx.runQuery(
      internal.telemetry.getBestUnpostedSession,
      {},
    )
    if (!candidate) {
      console.log('No validated sessions ready for auto-promote.')
      return { skipped: true, reason: 'no_candidates' }
    }

    console.log(`🎯 Selected session: ${candidate.sessionId}`)
    console.log(`   Prompt: "${candidate.prompt.slice(0, 80)}..."`)
    console.log(
      `   Median dwell: ${(candidate.medianDwellMs / 1000).toFixed(0)}s (${candidate.sampleCount} samples)`,
    )
    console.log(
      `   Median active engagement: ${(candidate.medianActiveEngagementRatio * 100).toFixed(0)}% of dwell`,
    )

    // Step 2: Build the video input props from the session data
    // Screenshots are captured by the render worker before rendering —
    // the orchestrator passes the session metadata, and the worker
    // captures real screenshots via Playwright and passes them to Remotion.
    const siteUrl =
      candidate.deploymentUrl ||
      (candidate.deploymentSlug
        ? `${candidate.deploymentSlug}.ship-fast.ai`
        : 'ship-fast.ai')
    const inputProps = {
      promptText: candidate.prompt,
      siteUrl,
      brandName: candidate.brandName || 'Ship Fast',
      logo: 'assets/logo.png',
      generationSeconds: candidate.generationDurationMs
        ? Math.round((candidate.generationDurationMs / 1000) * 10) / 10
        : 6.8,
      reactionLanguage: candidate.preferredLanguage ?? 'en',
      format: 'vertical' as const,
    }

    // Step 3: Create a video job — the VPS worker will pick this up
    const caption = generateCaption(
      candidate.prompt,
      siteUrl,
      candidate.brandName,
      candidate.preferredLanguage ?? 'en',
    )
    const jobId = await ctx.runMutation(api.telemetry.createVideoJob, {
      sessionId: candidate.sessionId,
      inputPropsJson: JSON.stringify(inputProps),
      caption,
      dryRun,
      format: 'vertical',
    })

    console.log(`📋 Video job created: ${jobId} (dryRun: ${dryRun})`)
    console.log(`   The VPS render worker will pick this up and process it.`)

    return {
      sessionId: candidate.sessionId,
      jobId,
      dryRun,
      caption,
    }
  },
})

// ─── Helpers ──────────────────────────────────────────────

function generateCaption(
  prompt: string,
  _siteUrl: string,
  brandName?: string,
  language?: string,
): string {
  const lines = [
    'New site generated with Ship Fast!',
    '',
    brandName
      ? `"${brandName}" — built from a single prompt:`
      : 'Built from a single prompt:',
    `"${truncate(prompt, 120)}"`,
    '',
    ...siteCtaLines(language),
    '',
    '#ShipFast #NoCode #WebsiteBuilder #AIGeneration',
  ]
  return lines.join('\n')
}

function truncate(s: string, max: number): string {
  if (s.length <= max) return s
  return s.slice(0, max - 1) + '…'
}
