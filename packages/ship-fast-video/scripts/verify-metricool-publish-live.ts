/**
 * Live end-to-end proof of the flywheel publish path WITHOUT publishing.
 *
 * Captures + renders <sessionId> with the same functions render-for-session
 * uses, then runs the Metricool publish module in `verify` mode: every post
 * the flywheel would schedule is created as a Metricool DRAFT
 * (`draft: true`, `autoPublish: false`, YouTube `private`, Instagram
 * `autoPublish: false`) dated VERIFY_DRAFT_OFFSET_DAYS (30) days out, and the
 * same createScheduledPost ack, getScheduledPosts read-back and hosted-media
 * HEAD checks run, plus a check that the read-back reports each post as a
 * draft. Nothing is ever published; there is no publish fallback.
 *
 * The hosted Metricool MCP has no delete tool, so the drafts STAY in the
 * planner. Delete them by hand from the planner URLs printed at the end.
 *
 * Usage (inside the app container — /api/video/file there serves
 * packages/ship-fast-video/out/, which is where the render lands):
 *
 *   cd /app && bun packages/ship-fast-video/scripts/verify-metricool-publish-live.ts <sessionId> \
 *     [--input-props <flywheel-inputProps.json>] [--app-origin <https://app-origin>]
 *
 *   --input-props  A videoJobs.inputPropsJson payload (e.g. copied from a past
 *                  flywheel job) to exercise per-platform metadata and reel
 *                  templates. Default: props built from the session the way
 *                  the per-deploy job does (shared fallback caption post).
 *   --app-origin   Origin the capture browser loads preview-raw from (the
 *                  job's `appBaseUrl`). Default: the job/session value, then
 *                  the container's APP_BASE_URL, as in production.
 *
 * Needs CONVEX_URL (or VITE_CONVEX_URL) and SHARE_BONUS_MUTATION_SECRET, plus
 * whatever Metricool auth the worker uses. Reads Convex only (session, CTA
 * flag); it never writes a video job and never posts to Slack.
 *
 * Exit code: 0 only when every post was acknowledged, read back, confirmed as
 * a draft and its hosted media verified. "draft not returned by
 * getScheduledPosts" means Metricool accepted the draft but its scheduled-post
 * read-back does not list drafts — reported distinctly from other failures.
 */
import { ConvexHttpClient } from 'convex/browser'
import { makeFunctionReference } from 'convex/server'
import * as fs from 'node:fs/promises'

import { assertMetricoolReady } from '../src/metricool-client.ts'
import {
  postFlywheelWinnerToMetricool,
  VERIFY_DRAFT_OFFSET_DAYS,
  type MetricoolPostCheck,
} from '../src/metricool-publish.ts'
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

const USAGE =
  'Usage: verify-metricool-publish-live.ts <sessionId> [--input-props <file.json>] [--app-origin <url>]'

type CliArgs = {
  sessionId: string
  inputPropsPath?: string
  appOrigin?: string
}

const parseCliArgs = (argv: string[]): CliArgs => {
  const [sessionId, ...rest] = argv
  if (!sessionId || sessionId.startsWith('--')) throw new Error(USAGE)
  const args: CliArgs = { sessionId }
  for (let i = 0; i < rest.length; i += 2) {
    const value = rest[i + 1]
    if (!value) throw new Error(USAGE)
    if (rest[i] === '--input-props') args.inputPropsPath = value
    else if (rest[i] === '--app-origin') args.appOrigin = value
    else throw new Error(USAGE)
  }
  return args
}

/** The session fields the per-deploy job reads (convex/telemetry.ts createVideoJobForDeployedSession). */
type SessionForProps = {
  prompt?: string
  deploymentUrl?: string
  deploymentSlug?: string
  selectedBrandLogo?: { name?: string }
  generationDurationMs?: number
  preferredLanguage?: string
  isPrivate?: boolean
  showcaseExcluded?: boolean
}

const propsFromSession = (
  session: SessionForProps,
): Record<string, unknown> => {
  if (session.isPrivate)
    throw new Error('Session is private — private sessions are never captured')
  if (!session.prompt) throw new Error('Session has no prompt')
  return {
    promptText: session.prompt,
    siteUrl:
      session.deploymentUrl ||
      (session.deploymentSlug
        ? `${session.deploymentSlug}.ship-fast.ai`
        : 'ship-fast.ai'),
    appBaseUrl: '',
    brandName: session.selectedBrandLogo?.name ?? 'Ship Fast',
    logo: 'assets/logo.png',
    generationSeconds: session.generationDurationMs
      ? Math.round((session.generationDurationMs / 1000) * 10) / 10
      : 6.8,
    reactionLanguage: session.preferredLanguage ?? 'en',
    format: 'vertical',
  }
}

const yesNo = (value: boolean | null): string =>
  value === null ? 'n/a' : value ? 'yes' : 'NO'

const printReport = (posts: MetricoolPostCheck[]): void => {
  const rows = [
    ['networks', 'ack', 'read-back', 'draft', 'media', 'planner URL'],
    ...posts.map((post) => [
      post.networks.join('+'),
      yesNo(post.acknowledged),
      yesNo(post.readBackMatched),
      yesNo(post.draftConfirmed),
      yesNo(post.mediaHosted),
      post.plannerUrl ?? '-',
    ]),
  ]
  const widths = rows[0].map((_, col) =>
    Math.max(...rows.map((row) => row[col].length)),
  )
  for (const row of rows)
    console.log(row.map((cell, col) => cell.padEnd(widths[col])).join('  '))
  for (const post of posts)
    if (post.failure)
      console.log(
        `  ✗ ${post.networks.join('+')} [${post.failure.stage}] ${post.failure.message}`,
      )
}

const main = async (): Promise<number> => {
  const cli = parseCliArgs(process.argv.slice(2))
  const convexUrl = process.env.CONVEX_URL ?? process.env.VITE_CONVEX_URL
  const secret = process.env.SHARE_BONUS_MUTATION_SECRET
  if (!convexUrl || !secret)
    throw new Error('Missing CONVEX_URL or SHARE_BONUS_MUTATION_SECRET')
  const { sessionId } = cli
  const convex = new ConvexHttpClient(convexUrl)

  console.log(`\n🧪 Metricool verify (drafts only) for session ${sessionId}`)

  // Same preflight as the production worker, before any capture/render.
  await assertMetricoolReady()

  const inputProps: Record<string, unknown> = cli.inputPropsPath
    ? JSON.parse(await fs.readFile(cli.inputPropsPath, 'utf-8'))
    : propsFromSession(
        await convex
          .query(
            makeFunctionReference<'query'>(
              'sessions:getGenerationSessionPublic',
            ),
            { sessionId, secret },
          )
          .then((session: SessionForProps | null) => {
            if (!session) throw new Error(`Session ${sessionId} not found`)
            return session
          }),
      )
  if (cli.appOrigin) inputProps.appBaseUrl = cli.appOrigin

  // ── Capture + render, as render-for-session does for a flywheel winner ──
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
      ? await convex
          .query(
            makeFunctionReference<'query'>(
              'featureFlags:isVideoSiteLinkCtaEnabled',
            ),
            { secret },
          )
          .catch((err) => {
            console.warn(
              '⚠️  CTA feature flag lookup failed; keeping comment CTA:',
              err instanceof Error ? err.message : err,
            )
            return false
          })
      : false

  const { renderTemplateForJob, cleanupTemplateFiles } =
    await import('./render-template-job.ts')
  const templateJob = await renderTemplateForJob({
    inputProps,
    sessionId,
    appOrigin,
    // Brand link only — the site's subdomain is unreadable on screen.
    siteLinkUrl: siteLinkCtaEnabled ? SITE_LINK : undefined,
  })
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

  const result: RenderResult = templateJob
    ? templateJob.result
    : await captureAndRenderShowcase({
        captureUrl,
        captureSuffix,
        inputProps,
        showSiteLinkCta,
      })
  console.log(`✅ Render complete: ${result.outputPath}`)

  // ── Metricool, verify mode: drafts only ──
  const report = await postFlywheelWinnerToMetricool({
    mode: 'verify',
    videoPath: result.outputPath,
    inputProps: { ...inputProps, platformMetadata },
    shortenedPrompt: result.shortenedPrompt,
    siteLinkCtaEnabled,
    appBaseUrl: process.env.APP_BASE_URL ?? 'https://staging.ship-fast.ai',
    videoTokenSecret: secret,
  })

  console.log(
    `\n📋 Drafts dated ${report.scheduledAt ?? '-'} (${report.timezone ?? '-'}), ${VERIFY_DRAFT_OFFSET_DAYS} days out`,
  )
  for (const skipped of report.skipped) console.log(`  skipped: ${skipped}`)
  if (report.posts.length === 0) {
    console.log('❌ No Metricool network connected — nothing was verified')
    return 1
  }
  printReport(report.posts)

  const plannerUrls = [
    ...new Set(report.posts.flatMap((post) => post.plannerUrl ?? [])),
  ]
  if (plannerUrls.length > 0) {
    console.log(
      '\n🗑️  Delete these drafts by hand in Metricool (the MCP has no delete tool):',
    )
    for (const url of plannerUrls) console.log(`  ${url}`)
  }

  if (!report.ok) {
    console.log(
      `\n❌ Verify FAILED — MP4 kept at ${result.outputPath} for inspection`,
    )
    return 1
  }
  await deleteRenderedVideo(result.outputPath)
  await cleanupCaptureFiles(captureSuffix)
  console.log(
    '\n✅ Verify passed: every post acknowledged, read back as a draft, media hosted',
  )
  return 0
}

main().then(
  (code) => process.exit(code),
  (err) => {
    console.error(`❌ ${err instanceof Error ? err.message : String(err)}`)
    process.exit(1)
  },
)
