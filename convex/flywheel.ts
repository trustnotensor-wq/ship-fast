/**
 * Video flywheel cron action.
 *
 * Runs every hour via Convex cron. Checks feature flags to decide:
 * 1. Is the flywheel enabled?
 * 2. Has enough time passed since the last post (windowHours)?
 * 3. Are there enough candidates (minCandidates)?
 *
 * If yes to all:
 * 1. Fetch unrated candidates (excluding already-posted winners)
 * 2. Pre-filter deterministically (free, scales to any volume)
 * 3. Rank the top 50 via GLM Flash (OpenRouter, ~$0.0002/req)
 * 4. Generate a social media caption for the winner
 * 5. Create a video job for the winner (the VPS worker renders + posts)
 * 6. Mark the winner in flywheelWinners
 *
 * The actual video rendering + Slack posting happens in the VPS worker
 * (render-for-session.ts), not inside Convex — Convex can't run headless
 * Chrome or Remotion.
 */
import { internalAction } from './_generated/server'
import { internal } from './_generated/api'
import { SERVER_MUTATION_SECRET_ENV } from './lib/server_secret'
import {
  alertKindForHealth,
  type MetricoolHealth,
} from './lib/metricool_auth_helpers'
import {
  postMetricoolAlert,
  readMetricoolHealth,
  readMetricoolUpstream,
  runEnsureFresh,
} from './metricoolAuth'
import {
  pickFlywheelWinnerSessionId,
  rankFlywheelSessionIdsByKimi,
  reelTemplateForWindow,
} from './lib/flywheel_helpers'
import { VIRAL_BRIEF_ENABLED, loadViralBriefForWindow } from './viralBrief'
import type {
  PlatformMetadata,
  ViralWindowSpec,
} from '../packages/ship-fast-video/src/platform-metadata'

export const runFlywheel = internalAction({
  args: {},
  handler: async (
    ctx,
  ): Promise<{
    skipped?: boolean
    reason?: string
    sessionId?: string
    caption?: string
  }> => {
    // 1. Check feature flags
    const config = await ctx.runQuery(internal.telemetry.getFlywheelConfig)
    if (!config.enabled) {
      return { skipped: true, reason: 'flywheel_disabled' }
    }

    // 1b. Metricool preflight. A winner is marked (and never re-picked) once
    //     queued, so a post that cannot authenticate burns the site. Refuse to
    //     pick one until this deployment's token chain is healthy.
    //     A borrowing deployment (dev) reads the upstream chain's health and
    //     leaves rotation and alerting to the upstream, which owns the chain.
    const borrowsMetricool = readMetricoolUpstream() !== null
    let metricoolHealth: MetricoolHealth = await readMetricoolHealth(ctx)
    if (borrowsMetricool && metricoolHealth.status !== 'ok') {
      console.warn(
        `Flywheel skipped: upstream Metricool auth is ${metricoolHealth.status}.`,
      )
      return { skipped: true, reason: 'metricool_not_ready' }
    }
    if (metricoolHealth.status === 'stale') {
      // Stale only means no rotation for a while (e.g. a missed keep-alive);
      // the chain may still be alive. One forced rotation decides it — it
      // alerts by itself if the chain turns out to be dead.
      try {
        await runEnsureFresh(ctx, { force: true })
      } catch {
        // Already alerted inside runEnsureFresh; fall through to re-read.
      }
      metricoolHealth = await readMetricoolHealth(ctx)
    }
    const metricoolAlertKind = alertKindForHealth(metricoolHealth.status)
    if (metricoolAlertKind) {
      await postMetricoolAlert(
        ctx,
        metricoolAlertKind,
        `Flywheel skipped: Metricool auth is ${metricoolHealth.status}${metricoolHealth.lastError ? ` (${metricoolHealth.lastError})` : ''}. No winner was picked.`,
      )
      return { skipped: true, reason: 'metricool_not_ready' }
    }

    // 2. Check if enough time has passed since last post
    const lastPostTime = await ctx.runQuery(
      internal.telemetry.getLastFlywheelPostTime,
    )
    const now = Date.now()
    const windowMs = config.windowHours * 60 * 60 * 1000
    const elapsed = now - lastPostTime

    if (elapsed < windowMs) {
      const remaining = Math.ceil((windowMs - elapsed) / (60 * 60 * 1000))
      return {
        skipped: true,
        reason: `window_not_elapsed (${remaining}h remaining)`,
      }
    }

    // 3. Fetch candidates (all unrated, not just from the window — if the
    //    window has fewer than minCandidates, we pull from older unrated)
    const windowStart = now - windowMs
    const candidates = await ctx.runQuery(
      internal.telemetry.getFlywheelCandidates,
      {
        windowStart,
        minCandidates: config.minCandidates,
      },
    )

    if (candidates.length < config.minCandidates) {
      return {
        skipped: true,
        reason: `not_enough_candidates (${candidates.length}/${config.minCandidates})`,
      }
    }

    // 4. Rank candidates: deterministic pre-filter → top 8 → vision-judged
    //    screen in the app process. The Jev noul ranking on HTML signals was
    //    removed — element counts correlate weakly with beauty; the screen
    //    route scores actual rendered screenshots instead.
    const { preFilterCandidates, generateSocialCaption } =
      await import('../packages/ship-fast-video/src/ranking')

    const shortlisted = preFilterCandidates(candidates, 8)
    console.log(
      `📊 Pre-filter: ${candidates.length} → ${shortlisted.length} for visual screen`,
    )

    if (shortlisted.length === 0) {
      return { skipped: true, reason: 'ranking_returned_empty' }
    }

    // Visual screen: the app's /api/flywheel/screen route renders each
    // shortlisted candidate on the browserless fleet (mobile → desktop
    // fallback for desktop-first pages), screenshots it, and a vision model
    // scores scroll-stopping quality. Convex actions can't open browser
    // sockets — this has to run in the app process.
    const baseUrl = process.env.APP_BASE_URL
    const serverSecret = process.env[SERVER_MUTATION_SECRET_ENV]
    let passIds: string[] = []
    let scores: Record<string, number> = {}
    let screenRan = false
    if (baseUrl && serverSecret) {
      try {
        const screenRes = await fetch(`${baseUrl}/api/flywheel/screen`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-server-mutation-secret': serverSecret,
          },
          body: JSON.stringify({
            candidates: shortlisted.map((c) => ({
              sessionId: c.sessionId,
              prompt: c.prompt,
            })),
          }),
        })
        if (screenRes.ok) {
          screenRan = true
          const data = (await screenRes.json()) as {
            pass?: string[]
            scores?: Record<string, number>
          }
          passIds = data.pass ?? []
          scores = data.scores ?? {}
          console.log(
            `📱 Visual screen: ${passIds.length}/${shortlisted.length} pass`,
          )
        } else {
          console.warn(
            `⚠️  Visual screen failed (${screenRes.status}) — falling back to pre-filter order`,
          )
        }
      } catch (screenErr) {
        console.warn(
          `⚠️  Visual screen error: ${screenErr} — falling back to pre-filter order`,
        )
      }
    }

    // Kimi findings and score choose among the ranker's shortlist (or visual
    // passes); ties retain the existing rank/screen order.
    const kimiRankedShortlist = rankFlywheelSessionIdsByKimi(
      shortlisted.map((c) => c.sessionId),
      candidates,
    )
    const winnerSessionId = pickFlywheelWinnerSessionId(
      rankFlywheelSessionIdsByKimi(passIds, candidates),
      screenRan,
      kimiRankedShortlist,
    )
    const winner = winnerSessionId
      ? {
          sessionId: winnerSessionId,
          reason: `vision score ${scores[winnerSessionId]?.toFixed(1) ?? 'n/a'}`,
          rank: 1,
        }
      : undefined
    if (!winner) {
      return { skipped: true, reason: 'no_visual_quality_candidate' }
    }
    const winnerCandidate = candidates.find(
      (candidate) => candidate.sessionId === winner.sessionId,
    )

    if (!winnerCandidate) {
      return { skipped: true, reason: 'winner_not_found_in_candidates' }
    }

    // 5. Viral window spec: fetch HackUGC live (last good snapshot on
    //    failure), then deterministically (seed = window start ISO + winner
    //    session id = the render id) pick the hook (never a recent winner's),
    //    hashtags and the YouTube title A/B arm (hash(seed) % 2), and render
    //    Instagram / YouTube / TikTok metadata. The
    //    render worker posts exactly this metadata. No brief → no hook, and
    //    the composition + caption keep their defaults.
    let hookText: string | undefined
    let viralCaptionGuidance: string | undefined
    let viralSpec: ViralWindowSpec | undefined
    let platformMetadata: PlatformMetadata | undefined
    if (VIRAL_BRIEF_ENABLED) {
      const { brief, source } = await loadViralBriefForWindow(ctx)
      if (brief) {
        const recentHookTexts = await ctx.runQuery(
          internal.viralBrief.getRecentFlywheelHookTexts,
        )
        const { buildPlatformMetadata, selectViralWindowSpec, windowStartFor } =
          await import('../packages/ship-fast-video/src/platform-metadata')
        const { buildViralCaptionGuidance } =
          await import('../packages/ship-fast-video/src/viral-brief')
        viralSpec = selectViralWindowSpec({
          brief,
          windowStart: windowStartFor(now, config.windowHours),
          sessionId: winner.sessionId,
          recentHookTexts,
          language: winnerCandidate.preferredLanguage ?? 'en',
          siteUrl:
            winnerCandidate.deploymentUrl ||
            (winnerCandidate.deploymentSlug
              ? `${winnerCandidate.deploymentSlug}.ship-fast.ai`
              : 'ship-fast.ai'),
          prompt: winnerCandidate.prompt,
          // Only a real measurement — never the 6.8s render default below.
          buildSeconds:
            winnerCandidate.generationMs > 0
              ? Math.round(winnerCandidate.generationMs / 100) / 10
              : undefined,
        })
        hookText = viralSpec?.hookText
        platformMetadata = viralSpec
          ? buildPlatformMetadata(viralSpec)
          : undefined
        viralCaptionGuidance = buildViralCaptionGuidance(brief, hookText)
        console.log(
          `🪝 Viral spec (${source}): "${hookText ?? 'none'}" · ${viralSpec?.hookArchetypeId ?? 'n/a'} · title arm ${viralSpec?.titleArm ?? 'n/a'} (${viralSpec?.titleFrame ?? 'n/a'}) · seed ${viralSpec?.seed ?? 'n/a'}`,
        )
      }
    }

    // 5b. Reel template for this window, deterministically from the spec's
    //     HackUGC hook archetype / format (packages/ship-fast-video/src/
    //     reel-templates.ts documents the mapping). This is the intent; the
    //     render worker falls back to the showcase when it can't produce it
    //     (realtime capture off or out of quota, empty meme manifest, …).
    const { reelTemplate, realtimePrompt } = reelTemplateForWindow(viralSpec)
    console.log(
      `🎞️  Reel template: ${reelTemplate}${realtimePrompt ? ` · prompt "${realtimePrompt}"` : ''}`,
    )

    // 6. Generate social caption
    const caption = generateSocialCaption(
      winnerCandidate,
      winner.reason,
      hookText,
      winnerCandidate.preferredLanguage ?? 'en',
    )

    console.log(`🏆 Winner: ${winner.sessionId}`)
    console.log(`   Prompt: ${winnerCandidate.prompt.slice(0, 80)}...`)
    console.log(`   Reason: ${winner.reason}`)
    console.log(`   Caption: ${caption.split('\n')[0]}`)

    // 7. Create a video job for the winner (the VPS worker picks this up)
    const siteUrl =
      winnerCandidate.deploymentUrl ||
      (winnerCandidate.deploymentSlug
        ? `${winnerCandidate.deploymentSlug}.ship-fast.ai`
        : 'ship-fast.ai')

    const inputProps = {
      promptText: winnerCandidate.prompt,
      siteUrl,
      // Recorded so the render worker captures through the public origin
      // rather than trusting its own deployment-wide APP_BASE_URL, which has
      // been observed as http://localhost:3000 and is unreachable from the
      // remote capture browser.
      appBaseUrl: process.env.APP_BASE_URL ?? '',
      brandName: winnerCandidate.brandName ?? 'Ship Fast',
      logo: 'assets/logo.png',
      generationSeconds: winnerCandidate.generationMs
        ? Math.round((winnerCandidate.generationMs / 1000) * 10) / 10
        : 6.8,
      reactionLanguage: winnerCandidate.preferredLanguage ?? 'en',
      format: 'vertical',
      hookText,
      viralCaptionGuidance,
      viralSpec,
      platformMetadata,
      reelTemplate,
      realtimePrompt,
      // Speed guard for realtime-build (flag videoFlywheel.realtimeMaxSeconds).
      ...(reelTemplate === 'realtime-build'
        ? { realtimeMaxSeconds: config.realtimeMaxSeconds }
        : {}),
    }

    await ctx.runMutation(internal.telemetry.createFlywheelVideoJob, {
      sessionId: winner.sessionId,
      inputPropsJson: JSON.stringify(inputProps),
      caption,
    })

    // 8. Mark the winner
    await ctx.runMutation(internal.telemetry.markFlywheelWinner, {
      sessionId: winner.sessionId,
      caption,
      windowStart,
      windowEnd: now,
      hookText,
    })

    // 9. Trigger the render worker via the API route.
    // The flywheel action runs in Convex and can't spawn processes — it
    // calls the app's /api/video/trigger route, which spawns the render
    // script. No slackTs — flywheel winners post as top-level messages.
    if (baseUrl && serverSecret) {
      try {
        await fetch(`${baseUrl}/api/video/trigger`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-server-mutation-secret': serverSecret,
          },
          body: JSON.stringify({ sessionId: winner.sessionId }),
        })
        console.log(`🎬 Render triggered for flywheel winner`)
      } catch (triggerErr) {
        const msg =
          triggerErr instanceof Error ? triggerErr.message : String(triggerErr)
        console.warn(
          `⚠️  Render trigger failed: ${msg} — job is queued, VPS worker will pick it up`,
        )
      }
    } else {
      console.log(
        `⚠️  APP_BASE_URL or server secret not set — job queued but render not triggered`,
      )
    }

    console.log(
      `✅ Flywheel complete — video job queued for ${winner.sessionId}`,
    )

    return {
      sessionId: winner.sessionId,
      caption,
      reason: winner.reason,
    }
  },
})
