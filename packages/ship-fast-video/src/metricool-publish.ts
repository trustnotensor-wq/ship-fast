/**
 * Flywheel winner → Metricool. One code path, two explicit modes:
 *
 * - `publish` (render-for-session): schedules the real public posts after the
 *   environment's review delay, reads each one back and HEADs its hosted
 *   media. Any failure throws (partial progress is named in the error).
 * - `verify` (verify-metricool-publish-live harness): creates the SAME posts
 *   as Metricool drafts (`draft: true`, `autoPublish: false`, YouTube
 *   `private`, Instagram `autoPublish: false`, TikTok `SELF_ONLY`) dated
 *   VERIFY_DRAFT_OFFSET_DAYS out, runs the identical ack + read-back + hosted
 *   media checks, additionally requires the read-back to report the post as a
 *   draft, and returns a per-post report. Drafts are left for a human to
 *   delete — the hosted Metricool MCP has no delete tool. Verify mode never
 *   falls back to publishing.
 *
 * Mode is a function argument; there is no environment switch.
 */
import * as crypto from 'node:crypto'
import * as path from 'node:path'

import {
  confirmMetricoolDraft,
  confirmMetricoolHostedMedia,
  createScheduledPost,
  getBrands,
  getScheduledPosts,
  matchScheduledPosts,
  metricoolReviewDateFromConfig,
  verifyMetricoolHostedMedia,
  type MetricoolBrand,
  type MetricoolScheduleAck,
  type MetricoolScheduledPost,
  type SchedulePostArgs,
} from './metricool-client'
import { buildMetricoolPosts, type MetricoolPostPlan } from './metricool-posts'
import {
  applySiteLinkCtaToCaption,
  resolveGeneratedSiteUrl,
  type PlatformMetadata,
  type ViralWindowSpec,
} from './platform-metadata'
import type { MetricoolScheduleNotice } from './slack-video-sender'

export type MetricoolPublishMode = 'publish' | 'verify'

/** Verify-mode drafts are dated this far out so a missed delete is visible long before the date. */
export const VERIFY_DRAFT_OFFSET_DAYS = 30

const MINUTE_MS = 60 * 1000
/** Metricool keeps publication times to the minute; never send seconds. */
export const floorToMinute = (date: Date): Date =>
  new Date(Math.floor(date.getTime() / MINUTE_MS) * MINUTE_MS)

const DAY_MS = 24 * 60 * 60 * 1000
const READ_BACK_WINDOW_MS = 5 * 60 * 1000
const VIDEO_TOKEN_TTL_MS = DAY_MS

/** The Metricool calls this module makes (real client by default; injectable for tests). */
export type MetricoolPublishClient = {
  getBrands: () => Promise<MetricoolBrand[]>
  createScheduledPost: (args: SchedulePostArgs) => Promise<MetricoolScheduleAck>
  getScheduledPosts: (args: {
    brandId: string
    fromDate: string
    toDate: string
    timezone: string
    extendedRange: false
  }) => Promise<MetricoolScheduledPost[]>
  verifyHostedMedia: (mediaUrl: string) => Promise<void>
}

export const defaultMetricoolPublishClient: MetricoolPublishClient = {
  getBrands,
  createScheduledPost,
  getScheduledPosts,
  verifyHostedMedia: (mediaUrl) => verifyMetricoolHostedMedia(mediaUrl),
}

type CommonArgs = {
  videoPath: string
  inputProps: Record<string, unknown>
  shortenedPrompt: string
  siteLinkCtaEnabled: boolean
  /** Origin serving /api/video/file (the signed media URL Metricool fetches). */
  appBaseUrl: string
  /** HMAC secret for the signed /api/video/file token. */
  videoTokenSecret: string
  client?: MetricoolPublishClient
  generateCaption?: typeof generateSocialCaption
  now?: () => number
}

export type PostFlywheelWinnerArgs =
  | (CommonArgs & {
      mode: 'publish'
      /** Current per-environment publication delay (hours). */
      readDelayHours: () => Promise<number>
    })
  | (CommonArgs & { mode: 'verify' })

export type MetricoolPostFailureStage =
  | 'create'
  | 'draft-not-returned'
  | 'read-back'
  | 'draft'
  | 'media'

export type MetricoolPostCheck = {
  networks: string[]
  acknowledged: boolean
  readBackMatched: boolean
  /** Verify mode only; null in publish mode (posts are not drafts there). */
  draftConfirmed: boolean | null
  mediaHosted: boolean
  plannerUrl?: string
  failure?: { stage: MetricoolPostFailureStage; message: string }
}

export type MetricoolPublishResult = {
  mode: MetricoolPublishMode
  /** Null when no Metricool network is connected (nothing was created). */
  scheduledAt: string | null
  timezone: string | null
  posts: MetricoolPostCheck[]
  skipped: string[]
  /** Publish mode: the Slack schedule notice (null when nothing scheduled). Verify mode: always null. */
  notice: MetricoolScheduleNotice | null
  /** Every post passed every check (and at least one post was created). */
  ok: boolean
}

export class MetricoolDraftNotReturnedError extends Error {
  constructor(windowPostCount: number) {
    super(
      `draft not returned by getScheduledPosts (read-back window held ${windowPostCount} post(s), none matching)`,
    )
    this.name = 'MetricoolDraftNotReturnedError'
  }
}

export function generateVideoToken(
  filename: string,
  secret: string,
  ttlMs = VIDEO_TOKEN_TTL_MS,
  now = Date.now(),
): string {
  if (!secret) throw new Error('SHARE_BONUS_MUTATION_SECRET not configured')
  const expiry = now + ttlMs
  const payload = `${path.basename(filename)}:${expiry}`
  const hmac = crypto
    .createHmac('sha256', secret)
    .update(payload)
    .digest('base64url')
  return `${Buffer.from(String(expiry)).toString('base64url')}.${hmac}`
}

/**
 * Generate an engaging social media caption from the generation prompt
 * using z.ai. The site's subdomain is deliberately not given to the model —
 * it would echo it into the caption; the link CTA is applied afterwards
 * (applySiteLinkCtaToCaption, brand link only). Falls back to a simple
 * template if the API call fails or no API key is available.
 */
export async function generateSocialCaption(
  promptText: string,
  viral: { hookText?: string; guidance?: string } = {},
): Promise<string> {
  const cleanPrompt = promptText.replace(/\s+/g, ' ').trim()
  const apiKey = process.env.ZAI_API_KEY
  // Fallback leads with the viral hook when the flywheel picked one, so even
  // without z.ai the caption opens on a winning pattern, not a feature claim.
  const fallbackCaption = `${viral.hookText ?? 'Built in seconds with Ship Fast AI'}\n\n${cleanPrompt.slice(0, 150)}\n\n#shipfast #ai #nocode #buildinpublic`

  if (!apiKey || !cleanPrompt) {
    return fallbackCaption
  }

  try {
    const res = await fetch('https://api.z.ai/api/paas/v4/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: 'glm-4.5-air',
        messages: [
          {
            role: 'system',
            content:
              'You write viral TikTok/Reels/Shorts captions for AI website generation showcases. The caption should be punchy, engaging, and make people want to try the tool. Include 3-5 relevant hashtags. No emojis in the first line. Keep it under 200 chars total (must fit X/Twitter 280 char limit). No quotes, no prefixes, no explanation — just the caption.' +
              (viral.guidance ? `\n\n${viral.guidance}` : ''),
          },
          {
            role: 'user',
            content: `Prompt used: "${cleanPrompt}"\nWrite a social media caption for a video showing this AI-generated website.`,
          },
        ],
        temperature: 0.8,
        max_tokens: 200,
        thinking: { type: 'disabled' },
      }),
    })
    const data = await res.json()
    const caption = (data.choices?.[0]?.message?.content ?? '').trim()
    if (caption && caption.length <= 280) return caption
    // If AI returned something too long, truncate to 280
    if (caption.length > 280) return `${caption.slice(0, 277)}...`
    return fallbackCaption
  } catch (err) {
    console.warn(
      '⚠️  z.ai caption generation failed, using fallback:',
      err instanceof Error ? err.message : err,
    )
    return fallbackCaption
  }
}

/**
 * Verify-mode guards layered on a post plan's network fields: nothing in the
 * payload may make the post public even if Metricool ignored `draft`.
 */
export const toVerifyDraftFields = (
  fields: MetricoolPostPlan['fields'],
): MetricoolPostPlan['fields'] => {
  const guarded: MetricoolPostPlan['fields'] = { ...fields }
  const withOverride = (key: string, override: Record<string, unknown>) => {
    const current = guarded[key]
    if (typeof current === 'object' && current !== null) {
      guarded[key] = { ...current, ...override }
    }
  }
  withOverride('youtubeData', { privacy: 'private' })
  withOverride('instagramData', { autoPublish: false })
  withOverride('tiktokData', { privacyOption: 'SELF_ONLY' })
  return guarded
}

export async function postFlywheelWinnerToMetricool(
  args: PostFlywheelWinnerArgs,
): Promise<MetricoolPublishResult> {
  const {
    mode,
    videoPath,
    inputProps,
    shortenedPrompt,
    siteLinkCtaEnabled,
    appBaseUrl,
    videoTokenSecret,
  } = args
  const client = args.client ?? defaultMetricoolPublishClient
  const generateCaption = args.generateCaption ?? generateSocialCaption
  const now = args.now ?? Date.now
  const verify = mode === 'verify'

  console.log(
    verify
      ? '🧪 VERIFY: creating Metricool DRAFTS for the flywheel winner (all connected networks, never published)...'
      : '📤 Posting flywheel winner to Metricool (all connected networks)...',
  )

  // Get the brand
  const brands = await client.getBrands()
  const brand = brands[0]
  if (!brand) {
    throw new Error('No Metricool brand found')
  }
  const blogId = String(brand.id)
  console.log(`📋 Metricool brand: ${brand.label} (${blogId})`)

  // Generate a public URL for the video with a 24h token
  const filename = videoPath.split('/').pop() ?? videoPath
  const token = generateVideoToken(
    filename,
    videoTokenSecret,
    VIDEO_TOKEN_TTL_MS,
    now(),
  )
  const publicVideoUrl = `${appBaseUrl}/api/video/file?name=${encodeURIComponent(filename)}&token=${encodeURIComponent(token)}`

  // The shortened prompt IS the title — it's already a punchy one-liner
  // from z.ai, perfect for video titles across all platforms.
  const videoTitle =
    shortenedPrompt || ((inputProps.promptText as string) ?? 'Ship Fast AI')
  console.log(`📝 Title: "${videoTitle}"`)

  // Per-platform metadata picked by the flywheel's viral window spec
  // (deterministic). Without it, fall back to the z.ai social caption.
  const metadata = inputProps.platformMetadata as PlatformMetadata | undefined
  const viralSpec = inputProps.viralSpec as ViralWindowSpec | undefined
  const promptText = (inputProps.promptText as string) ?? ''
  const siteUrl = resolveGeneratedSiteUrl(
    typeof inputProps.siteUrl === 'string' ? inputProps.siteUrl : undefined,
  )
  const fallbackCaption = metadata
    ? metadata.instagram.caption
    : applySiteLinkCtaToCaption(
        await generateCaption(promptText, {
          hookText: (inputProps.hookText as string | undefined) || undefined,
          guidance:
            (inputProps.viralCaptionGuidance as string | undefined) ||
            undefined,
        }),
        viralSpec?.language,
        siteUrl,
        siteLinkCtaEnabled,
      )

  // Publish: the environment's current review delay for each newly scheduled
  // post. Verify: a fixed far-future date for the drafts.
  const timezone = brand.timezone ?? 'UTC'
  // Metricool stores publication times at minute precision (live read-back
  // 2026-11-06: sent 13:16:47, stored 13:16:00), so schedule on a whole
  // minute — the read-back then matches the exact time we sent.
  const publishDate = floorToMinute(
    args.mode === 'publish'
      ? await metricoolReviewDateFromConfig(args.readDelayHours, now())
      : new Date(now() + VERIFY_DRAFT_OFFSET_DAYS * DAY_MS),
  )
  const isoDate = formatIsoWithTimezone(publishDate, timezone)
  const dateTimeOnly = isoDate.replace(/[+-]\d{2}:\d{2}$/, '')

  // One Metricool post per platform-specific caption (Instagram / YouTube /
  // TikTok when metadata exists), one shared post for the other networks.
  // Per Metricool MCP schema: "Always you need to add the networkData
  // for the posts, as empty if you don't have more information."
  // Pinterest is skipped: it needs a boardId and an image, not a video.
  const { posts, skipped } = buildMetricoolPosts({
    connected: brand.networksData,
    fallbackCaption,
    fallbackTitle: videoTitle,
    metadata,
  })
  for (const s of skipped) console.log(`⚠️  Skipping ${s}`)

  if (posts.length === 0) {
    console.log('⚠️  No social networks connected in Metricool — skipping')
    return {
      mode,
      scheduledAt: null,
      timezone: null,
      posts: [],
      skipped,
      notice: null,
      ok: false,
    }
  }

  const checks: MetricoolPostCheck[] = []
  const acknowledged: { networks: string[]; plannerUrl: string }[] = []
  const confirmed: { networks: string[]; plannerUrl: string }[] = []
  for (const post of posts) {
    console.log(`📱 Networks: ${post.networks.join(', ')}`)
    const check: MetricoolPostCheck = {
      networks: post.networks,
      acknowledged: false,
      readBackMatched: false,
      draftConfirmed: verify ? false : null,
      mediaHosted: false,
    }
    checks.push(check)
    let stage: MetricoolPostFailureStage = 'create'
    let publishableDraftFound = false
    try {
      const result = await client.createScheduledPost({
        blogId,
        date: isoDate,
        info: {
          publicationDate: {
            dateTime: dateTimeOnly,
            timezone,
          },
          text: post.text,
          media: [publicVideoUrl],
          autoPublish: !verify,
          draft: verify,
          saveExternalMediaFiles: true,
          ...(verify ? toVerifyDraftFields(post.fields) : post.fields),
        },
      })
      check.acknowledged = true
      check.plannerUrl = result.plannerUrl
      acknowledged.push({
        networks: post.networks,
        plannerUrl: result.plannerUrl,
      })
      stage = 'read-back'
      const scheduledPosts = await client.getScheduledPosts({
        brandId: blogId,
        fromDate: formatIsoWithTimezone(
          new Date(publishDate.getTime() - READ_BACK_WINDOW_MS),
          timezone,
        ),
        toDate: formatIsoWithTimezone(
          new Date(publishDate.getTime() + READ_BACK_WINDOW_MS),
          timezone,
        ),
        timezone,
        extendedRange: false,
      })
      const expectation = {
        dateTime: dateTimeOnly,
        timezone,
        text: post.text,
        networks: post.networks,
        sourceMediaUrl: publicVideoUrl,
      }
      if (
        verify &&
        matchScheduledPosts(scheduledPosts, expectation).length === 0
      ) {
        stage = 'draft-not-returned'
        throw new MetricoolDraftNotReturnedError(scheduledPosts.length)
      }
      const storedPost = confirmMetricoolHostedMedia(
        scheduledPosts,
        expectation,
      )
      check.readBackMatched = true
      if (verify) {
        stage = 'draft'
        publishableDraftFound = storedPost.draft === false
        confirmMetricoolDraft(storedPost)
        check.draftConfirmed = true
      }
      stage = 'media'
      for (const mediaUrl of storedPost.media) {
        await client.verifyHostedMedia(mediaUrl)
      }
      check.mediaHosted = true
      confirmed.push({
        networks: post.networks,
        plannerUrl: result.plannerUrl,
      })
      console.log(
        verify
          ? `✅ Draft verified on Metricool (${post.networks.join(', ')})`
          : `✅ Scheduled on Metricool (${post.networks.join(', ')})`,
      )
    } catch (scheduleError) {
      const rawReason =
        scheduleError instanceof Error
          ? scheduleError.message
          : String(scheduleError)
      const reason = rawReason.replaceAll(
        publicVideoUrl,
        '[signed media URL redacted]',
      )
      if (verify) {
        check.failure = { stage, message: reason }
        console.log(
          `❌ Verify ${stage} failed (${post.networks.join(', ')}): ${reason}`,
        )
        // Metricool stored a post that will publish: create no more.
        if (publishableDraftFound) break
        continue
      }
      if (acknowledged.length > 0) {
        const acceptedNetworks = [
          ...new Set(acknowledged.flatMap((item) => item.networks)),
        ]
        const hostedMediaNetworks = [
          ...new Set(confirmed.flatMap((item) => item.networks)),
        ]
        const reviewLinks = [
          ...new Set(acknowledged.map((item) => item.plannerUrl)),
        ]
        throw new Error(
          `Metricool scheduling did not fully complete. Accepted networks: ${acceptedNetworks.join(', ')}. Hosted media confirmed for: ${hostedMediaNetworks.join(', ') || 'none'}. Review: ${reviewLinks.join(', ')}. Remaining schedule or media confirmation failed: ${reason}`,
        )
      }
      throw new Error(reason)
    }
  }

  const ok =
    checks.length === posts.length &&
    checks.every(
      (c) =>
        c.acknowledged &&
        c.readBackMatched &&
        c.mediaHosted &&
        c.draftConfirmed !== false &&
        !c.failure,
    )

  return {
    mode,
    scheduledAt: isoDate,
    timezone,
    posts: checks,
    skipped,
    notice: verify
      ? null
      : {
          scheduledAt: isoDate,
          timezone,
          networks: [...new Set(confirmed.flatMap((item) => item.networks))],
          plannerUrls: [...new Set(confirmed.map((item) => item.plannerUrl))],
        },
    ok,
  }
}

/**
 * Format a Date as ISO 8601 with timezone offset.
 * e.g. 2026-09-10T15:00:00+05:45
 */
export function formatIsoWithTimezone(date: Date, timezone: string): string {
  // Use Intl to get the offset for the given timezone
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
  const parts = dtf.formatToParts(date)
  const get = (type: string) =>
    parts.find((p) => p.type === type)?.value ?? '00'
  const year = get('year')
  const month = get('month')
  const day = get('day')
  const hour = get('hour') === '24' ? '00' : get('hour')
  const minute = get('minute')
  const second = get('second')

  // Get the timezone offset
  const offsetMs = getTimezoneOffsetMs(timezone, date)
  const offsetHours = Math.floor(Math.abs(offsetMs) / 3600000)
  const offsetMins = Math.floor((Math.abs(offsetMs) % 3600000) / 60000)
  const sign = offsetMs >= 0 ? '+' : '-'
  const offset = `${sign}${String(offsetHours).padStart(2, '0')}:${String(offsetMins).padStart(2, '0')}`

  return `${year}-${month}-${day}T${hour}:${minute}:${second}${offset}`
}

export function getTimezoneOffsetMs(timezone: string, date: Date): number {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    timeZoneName: 'shortOffset',
  })
  const parts = dtf.formatToParts(date)
  const offsetPart = parts.find((p) => p.type === 'timeZoneName')?.value ?? ''
  // Parse GMT+5:45 or GMT-7
  const match = offsetPart.match(/GMT([+-])(\d{1,2}):?(\d{2})?/)
  if (!match) return 0
  const sign = match[1] === '+' ? 1 : -1
  const hours = parseInt(match[2], 10)
  const mins = match[3] ? parseInt(match[3], 10) : 0
  return sign * (hours * 3600000 + mins * 60000)
}
