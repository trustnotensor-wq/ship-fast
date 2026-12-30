/**
 * Standalone render script — spawned by /api/video/trigger as a child process.
 *
 * Runs in its own Node/Bun process with the full production node_modules
 * (including remotion, playwright, etc. from the runtime-deps phase).
 * This avoids Vite bundling issues — the API route never imports remotion.
 *
 * Usage: bun run packages/ship-fast-video/scripts/render-for-session.ts <sessionId> [slackTs]
 *
 * Two job types:
 * 1. Per-generation verification: posts video as a thread reply to the
 *    "Generation Completed" Slack notification (slackTs provided).
 * 2. Flywheel winner: posts as a top-level "best of window" Slack message
 *    with the social caption (isFlywheelWinner=true on the job).
 *
 * In both cases, the rendered MP4 is deleted after Slack upload — no
 * persistent video storage on disk.
 *
 * NOTE: This script runs in the Dokploy runtime image which does NOT include
 * the convex/ directory (only .output, node_modules, packages, pw-browsers).
 * So we use makeFunctionReference("module:function") from convex/server
 * instead of importing the generated api.js module, and hardcode the
 * secret env var name.
 */
import { ConvexHttpClient } from 'convex/browser'
import { makeFunctionReference } from 'convex/server'
import {
  applySiteLinkCtaToPlatformMetadata,
  resolveGeneratedSiteUrl,
  type PlatformMetadata,
  type ViralWindowSpec,
} from '../src/platform-metadata.ts'
import { SITE_LINK } from '../src/cta.ts'
import type { RenderResult } from '../src/render-pipeline.ts'
import {
  captureAndRenderShowcase,
  cleanupCaptureFiles,
  deleteRenderedVideo,
  resolveSessionCapture,
} from './session-render.ts'

// Hardcoded because convex/lib/server_secret.ts is not in the runtime image.
const SERVER_MUTATION_SECRET_ENV = 'SHARE_BONUS_MUTATION_SECRET'

const CONVEX_URL = process.env.CONVEX_URL ?? process.env.VITE_CONVEX_URL
const SERVER_SECRET = process.env[SERVER_MUTATION_SECRET_ENV]

if (!CONVEX_URL || !SERVER_SECRET) {
  console.error('Missing CONVEX_URL or SHARE_BONUS_MUTATION_SECRET')
  process.exit(1)
}

const sessionId = process.argv[2]
const slackTs = process.argv[3]

if (!sessionId) {
  console.error('Usage: render-for-session.ts <sessionId> [slackTs]')
  process.exit(1)
}

console.log(
  `\n📨 Render request for session: ${sessionId}${slackTs ? ` (slackTs: ${slackTs})` : ''}`,
)

const client = new ConvexHttpClient(CONVEX_URL)

// Function names for the Convex queries/mutations we need.
// Using string names because convex/_generated/api.js is not
// in the runtime image and makeFunctionReference doesn't resolve
// correctly in the container's ConvexHttpClient.
const getQueuedJobName = makeFunctionReference<'query'>(
  'telemetry:getQueuedVideoJobForSession',
)
const isVideoSiteLinkCtaEnabledName = makeFunctionReference<'query'>(
  'featureFlags:isVideoSiteLinkCtaEnabled',
)
const getVideoFlywheelPublicationDelayHoursName =
  makeFunctionReference<'query'>(
    'featureFlags:getVideoFlywheelPublicationDelayHours',
  )
const updateVideoJobName = makeFunctionReference<'mutation'>(
  'telemetry:updateVideoJob',
)

// Process the queued job for this session.
// Retry for up to 30s to handle race conditions where the job was just
// created (e.g. by the flywheel cron) but hasn't propagated to the index yet.
const RETRY_DELAY_MS = 3000
const RETRY_MAX_MS = 30000
let processed = 0
while (true) {
  let job: any
  const queryStart = Date.now()
  while (true) {
    try {
      job = await client.query(getQueuedJobName, {
        sessionId,
        secret: SERVER_SECRET,
      })
    } catch (queryErr) {
      const msg =
        queryErr instanceof Error ? queryErr.message : String(queryErr)
      console.error(`❌ Failed to query queued job: ${msg}`)
      break
    }
    if (job || Date.now() - queryStart > RETRY_MAX_MS) break
    console.log(`⏳ Waiting for queued job (session ${sessionId})...`)
    await new Promise((r) => setTimeout(r, RETRY_DELAY_MS))
  }

  if (!job) {
    if (processed === 0) {
      console.log(
        `No queued video job found for session ${sessionId} after ${RETRY_MAX_MS / 1000}s`,
      )
    }
    break
  }

  console.log(
    `📋 Processing job: ${job._id}${job.isFlywheelWinner ? ' (flywheel winner)' : ''}`,
  )
  try {
    await client.mutation(updateVideoJobName, {
      jobId: job._id,
      status: 'rendering',
      secret: SERVER_SECRET,
    })

    // Preflight: a flywheel winner must be publishable before we spend a
    // capture + render on it. A dead Metricool login fails the job here
    // (Slack error + status failed via the catch below) instead of after.
    if (job.isFlywheelWinner) {
      const { assertMetricoolReady } =
        await import('../src/metricool-client.ts')
      await assertMetricoolReady()
    }

    const inputProps = JSON.parse(job.inputPropsJson ?? '{}')

    const { appOrigin, captureUrl, captureSuffix } = resolveSessionCapture(
      sessionId,
      inputProps,
    )

    const siteUrl =
      typeof inputProps.siteUrl === 'string'
        ? resolveGeneratedSiteUrl(inputProps.siteUrl)
        : undefined
    const siteLinkCtaEnabled =
      siteUrl !== undefined
        ? await client
            .query(isVideoSiteLinkCtaEnabledName, { secret: SERVER_SECRET })
            .catch((err) => {
              console.warn(
                '⚠️  CTA feature flag lookup failed; keeping comment CTA:',
                err instanceof Error ? err.message : err,
              )
              return false
            })
        : false

    // Corpus template for this window (reel-templates.ts), when the flywheel
    // picked one and the worker can produce it; otherwise the showcase.
    const { renderTemplateForJob, cleanupTemplateFiles } =
      await import('./render-template-job.ts')
    const templateJob = job.isFlywheelWinner
      ? await renderTemplateForJob({
          inputProps,
          sessionId,
          appOrigin,
          // Brand link only — the site's subdomain is unreadable on screen.
          siteLinkUrl: siteLinkCtaEnabled ? SITE_LINK : undefined,
        })
      : null
    if (templateJob) {
      console.log(`✅ Template reel: ${templateJob.template}`)
      await cleanupTemplateFiles(templateJob.cleanup)
    }

    const showSiteLinkCta = !templateJob && siteLinkCtaEnabled

    const viralSpec = inputProps.viralSpec as ViralWindowSpec | undefined
    const originalPlatformMetadata = inputProps.platformMetadata as
      | PlatformMetadata
      | undefined
    const platformMetadata =
      viralSpec && originalPlatformMetadata
        ? applySiteLinkCtaToPlatformMetadata(
            originalPlatformMetadata,
            viralSpec.language,
            siteUrl,
            siteLinkCtaEnabled,
          )
        : originalPlatformMetadata

    let result: RenderResult
    if (templateJob) result = templateJob.result
    else
      result = await captureAndRenderShowcase({
        captureUrl,
        captureSuffix,
        inputProps,
        showSiteLinkCta,
      })
    console.log(`✅ Render complete: ${result.outputPath}`)

    await client.mutation(updateVideoJobName, {
      jobId: job._id,
      status: 'rendered',
      videoUrl: result.outputPath,
      secret: SERVER_SECRET,
    })

    // Post to Slack
    const slackToken = process.env.SLACK_BOT_TOKEN
    const slackChannel = process.env.SLACK_CHANNEL?.trim() || 'C0B8F69RQCB'
    if (!slackToken) {
      console.log(
        '⚠️  SLACK_BOT_TOKEN not configured — video rendered but not posted',
      )
    } else {
      const { postVideoToSlack } = await import('../src/slack-video-sender.ts')
      const slackConfig = { botToken: slackToken, channel: slackChannel }

      let threadTs: string | undefined
      let caption: string
      let videoTitle: string

      if (job.isFlywheelWinner) {
        // Flywheel winner: top-level post with AI-generated social caption
        console.log(`🏆 Posting as flywheel winner (best of window)...`)
        threadTs = undefined
        caption =
          templateJob?.template === 'realtime-build'
            ? `⏱️ Real-time build — a fresh generation recorded live this window`
            : `🏆 Top Pick — the best AI-built site this round`
        if (templateJob) caption += `\n${templateJob.slackLine}`
        // Selected site: its public URL (when resolvable) and session ID.
        if (siteUrl) caption += `\n🔗 ${siteUrl}`
        caption += `\n🆔 Session ID: \`${sessionId}\``
        // Same final video + the exact hook / captions / hashtags the
        // flywheel picked for this window, so Slack mirrors the public posts.
        if (viralSpec && platformMetadata) {
          const { formatMetadataForSlack } =
            await import('../src/platform-metadata.ts')
          caption += `\n\n${formatMetadataForSlack(
            viralSpec,
            platformMetadata,
          )}`
        }
        videoTitle = `🏆 Ship Fast Top Pick — ${inputProps.brandName ?? 'Ship Fast'}`
      } else {
        // Per-generation verification: thread reply to the notification
        threadTs = slackTs
        if (threadTs) {
          console.log(`🧵 Replying to notification thread: ${threadTs}`)
        } else {
          console.log(`⚠️  No slackTs provided — posting as top-level message`)
        }
        caption = `🎬 Showcase video`
        videoTitle = `Ship Fast — ${inputProps.brandName}`
      }

      const slackResult = await postVideoToSlack(
        slackConfig,
        result.outputPath,
        caption,
        videoTitle,
        threadTs,
      )
      console.log(`✅ Posted to Slack: ${slackResult.permalink}`)

      // ─── Metricool social posting (flywheel winners only) ───
      // After posting to Slack, also schedule the video to TikTok, YouTube
      // Shorts, and Instagram Reels via the Metricool MCP server. This is the
      // "post everywhere" channel — Slack is for internal verification,
      // Metricool is for public social media.
      // No fallback: if Metricool fails, the error propagates and gets
      // reported to Slack. We never silently continue or use a stale video.
      if (job.isFlywheelWinner) {
        const { postFlywheelWinnerToMetricool } =
          await import('../src/metricool-publish.ts')
        const { notice: scheduleNotice } = await postFlywheelWinnerToMetricool({
          mode: 'publish',
          videoPath: result.outputPath,
          inputProps: { ...inputProps, platformMetadata },
          shortenedPrompt: result.shortenedPrompt,
          siteLinkCtaEnabled,
          appBaseUrl:
            process.env.APP_BASE_URL ?? 'https://staging.ship-fast.ai',
          videoTokenSecret: SERVER_SECRET,
          readDelayHours: () =>
            client.query(getVideoFlywheelPublicationDelayHoursName, {
              secret: SERVER_SECRET,
            }),
        })
        if (scheduleNotice) {
          const { postMetricoolScheduleNotice } =
            await import('../src/slack-video-sender.ts')
          try {
            await postMetricoolScheduleNotice(
              slackConfig,
              scheduleNotice,
              threadTs,
            )
          } catch (noticeError) {
            const reason =
              noticeError instanceof Error
                ? noticeError.message
                : String(noticeError)
            throw new Error(
              `Metricool posts were scheduled, but the Slack confirmation failed: ${reason}. Review: ${scheduleNotice.plannerUrls.join(', ')}`,
            )
          }
        }
      }

      await client.mutation(updateVideoJobName, {
        jobId: job._id,
        status: 'posted',
        videoUrl: result.outputPath,
        linkedinPostUrn: slackResult.permalink,
        secret: SERVER_SECRET,
      })
    }

    // Delete the rendered MP4 after Slack upload — no persistent disk storage.
    // The Slack copy is the retained/retrievable copy.
    await deleteRenderedVideo(result.outputPath)

    await cleanupCaptureFiles(captureSuffix)

    processed++
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    console.error(`❌ Job failed: ${msg}`)

    // Post the error to Slack so the team knows what went wrong.
    // No fallback video — just the error message. postRenderErrorToSlack
    // threads repeated failures under a single top-level error message so
    // a failure burst pings the channel once, not once per job.
    try {
      const slackToken = process.env.SLACK_BOT_TOKEN
      const slackChannel = process.env.SLACK_CHANNEL?.trim() || 'C0B8F69RQCB'
      if (slackToken) {
        const { postRenderErrorToSlack } =
          await import('../src/slack-video-sender.ts')
        await postRenderErrorToSlack(
          { botToken: slackToken, channel: slackChannel },
          sessionId,
          msg,
          slackTs || undefined,
        )
        console.log(
          `✅ Posted error to Slack${slackTs ? ` (thread: ${slackTs})` : ''}`,
        )
      }
    } catch (slackErr) {
      console.error(
        `❌ Failed to post error to Slack: ${slackErr instanceof Error ? slackErr.message : String(slackErr)}`,
      )
    }

    await client.mutation(updateVideoJobName, {
      jobId: job._id,
      status: 'failed',
      errorMessage: msg,
      secret: SERVER_SECRET,
    })
  }
}

console.log(
  `\n✅ Done — processed ${processed} job(s) for session ${sessionId}`,
)

process.exit(0)
