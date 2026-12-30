/**
 * Per-window viral spec + per-platform post metadata for flywheel reels.
 *
 * Each flywheel window (default 3h) picks, deterministically from
 * seed = `${windowStartIso}|${sessionId}` (the render id): the on-screen hook
 * (claim-safe archetype templates, no repeat of recent winners), the hashtag
 * mix and the YouTube title A/B arm (title-arms.ts). `buildPlatformMetadata` then renders Instagram /
 * YouTube Shorts / TikTok text from that spec — a pure function, so the same
 * spec always yields the same posts.
 *
 * Platform rules (brag-output/research/hashtags-reactions.md):
 * - Instagram: keyword in caption line 1, open-ended question CTA (never
 *   "comment WORD" — Instagram demotes engagement bait), exactly 5 hashtags.
 * - YouTube Shorts: arm A (control) title `<hook> — <keyword> #shorts`
 *   ≤ 100 chars (keyword not repeated when the hook already has it); arm B a
 *   subject-specific title ≤ 70 chars. 3 hashtags in the description
 *   (YouTube shows those above the title).
 * - TikTok: keyword-first ~80 chars, 3–5 hashtags, never the branded-content
 *   flag and never auto-added music (the branded flag likely muted a launch
 *   video).
 *
 * No Convex, no env, no I/O — safe for Convex actions, the render worker and
 * bun scripts.
 */
import { SITE_LINK, siteCtaLines } from './cta'
import { seededRandom } from './hash'
import { pickHookText } from './hook-rotation'
import { chooseTitle, type TitleArm, type TitleFrame } from './title-arms'
import type { ViralBrief } from './viral-brief'

/** Search keyword every platform's first line carries. */
export const METADATA_KEYWORD = 'AI website builder'

export const BRAND_HASHTAG = 'shipfast'
/** Broad keyword tag, always present on Instagram / YouTube / TikTok. */
export const KEYWORD_HASHTAG = 'aiwebsitebuilder'

/**
 * Curated niche tags, merged after the HackUGC-derived ones so the pool is
 * never empty and always on-topic.
 */
export const BASE_HASHTAGS = [
  'nocode',
  'websitebuilder',
  'buildinpublic',
  'vibecoding',
  'ai',
  'sidehustle',
  'startup',
  'webdesign',
]

/** Regional tag by session language (Instagram). */
export const regionalHashtag = (language: string): string =>
  language === 'hi'
    ? 'वेबसाइट'
    : language === 'ne'
      ? 'nepalstartup'
      : 'startupindia'

/** Open-ended engagement questions (the site CTA is added separately). */
export const CTA_QUESTIONS = [
  'What would you build with this?',
  'What would you change on this site?',
  'What site should we build next?',
  'What is the first thing you would add?',
  'Who do you know that needs a site like this?',
]

/** How many top pool tags a seeded hashtag pick chooses between. */
const HASHTAG_POOL_SIZE = 6

export const YOUTUBE_TITLE_MAX = 100

export type ViralWindowSpec = {
  /** `${windowStartIso}|${sessionId}` — every choice below derives from it. */
  seed: string
  windowStartIso: string
  sessionId: string
  hookArchetypeId: string
  hookArchetypeLabel: string
  hookText: string
  /**
   * Highest-ranked HackUGC format for this window (e.g. "Slideshow"), kept
   * for analysis only. The render has a single layout, so this is never
   * presented as a property of the video (Slack / logs omit it).
   */
  formatLabel: string
  /** YouTube title A/B arm: hash(seed) % 2. Absent on pre-A/B specs (= A). */
  titleArm?: TitleArm
  /** Arm B frame, or 'control' / 'control-fallback' (no readable subject). */
  titleFrame?: TitleFrame
  /** What was built, read from the prompt (arm B). */
  titleSubject?: string
  /** Arm B YouTube title (≤ 70 chars, `{subject} website` in first 40). */
  subjectTitle?: string
  /** Ranked niche tags (no '#'): HackUGC-derived first, then BASE_HASHTAGS. */
  hashtagPool: string[]
  language: string
  siteUrl: string
  sourceUpdatedAt: number
  sourceStale: boolean
}

export type PlatformMetadata = {
  instagram: { caption: string; hashtags: string[] }
  youtube: {
    title: string
    description: string
    hashtags: string[]
    /** YouTube video tags (not hashtags). */
    tags: string[]
  }
  tiktok: {
    title: string
    caption: string
    hashtags: string[]
    commercialContentOwnBrand: false
    commercialContentThirdParty: false
    autoAddMusic: false
  }
}

export { seededRandom }

const appRootHosts = new Set([
  'ship-fast.ai',
  'www.ship-fast.ai',
  'staging.ship-fast.ai',
  'dev.ship-fast.ai',
])

/** Return a usable generated site URL, excluding app-homepage placeholders. */
export const resolveGeneratedSiteUrl = (
  siteUrl: string | null | undefined,
): string | undefined => {
  const displayUrl = siteUrl?.trim()
  if (!displayUrl) return undefined

  try {
    const hasHttpUrlScheme = /^https?:\/\//iu.test(displayUrl)
    if (!hasHttpUrlScheme && /^[a-z][a-z\d+.-]*:\/\//iu.test(displayUrl)) {
      return undefined
    }

    const authority = displayUrl.split(/[/?#]/u, 1)[0]
    if (
      !hasHttpUrlScheme &&
      (displayUrl.startsWith('/') || !authority?.includes('.'))
    ) {
      return undefined
    }

    const parsed = new URL(
      hasHttpUrlScheme ? displayUrl : `https://${displayUrl}`,
    )
    if (
      (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
      parsed.username ||
      parsed.password
    ) {
      return undefined
    }

    if (parsed.pathname === '/' && appRootHosts.has(parsed.hostname)) {
      return undefined
    }

    return hasHttpUrlScheme ? displayUrl : parsed.href
  } catch {
    return undefined
  }
}

/** Start of the fixed UTC window containing `now`. */
export const windowStartFor = (now: number, windowHours: number): number => {
  const ms = Math.max(1, windowHours) * 60 * 60 * 1000
  return Math.floor(now / ms) * ms
}

const dedupe = (tags: string[]) => [...new Set(tags)]

/** Picks `n` distinct tags from the first HASHTAG_POOL_SIZE of `pool`. */
const pickTags = (
  pool: string[],
  exclude: string[],
  n: number,
  rand: () => number,
): string[] => {
  const candidates = pool
    .filter((t) => !exclude.includes(t))
    .slice(0, HASHTAG_POOL_SIZE)
  const picked: string[] = []
  while (picked.length < n && candidates.length > 0) {
    const i = Math.floor(rand() * candidates.length) % candidates.length
    picked.push(candidates.splice(i, 1)[0]!)
  }
  return picked
}

/** View-weighted pick of a format label; same rand → same label. */
const pickFormat = (
  formats: ViralBrief['formats'],
  rand: () => number,
): string => {
  const total = formats.reduce((s, f) => s + Math.max(0, f.score), 0)
  if (formats.length === 0 || total <= 0)
    return formats[0]?.format ?? 'Hook+Demo'
  let r = rand() * total
  for (const f of formats) {
    r -= Math.max(0, f.score)
    if (r < 0) return f.format
  }
  return formats[formats.length - 1]!.format
}

export type SelectViralWindowSpecInput = {
  brief: ViralBrief
  windowStart: number
  sessionId: string
  /** Newest-first hooks of recent winners — never repeated. */
  recentHookTexts: readonly string[]
  language: string
  siteUrl: string
  /** The generation prompt — arm B names its subject. */
  prompt?: string
  /** Measured build time; omit when not measured (never a default). */
  buildSeconds?: number
}

/**
 * Deterministic per-window selection. Returns undefined when the brief has
 * no hook templates (callers keep the default opening + caption).
 */
export const selectViralWindowSpec = ({
  brief,
  windowStart,
  sessionId,
  recentHookTexts,
  language,
  siteUrl,
  prompt = '',
  buildSeconds,
}: SelectViralWindowSpecInput): ViralWindowSpec | undefined => {
  const windowStartIso = new Date(windowStart).toISOString()
  const seed = `${windowStartIso}|${sessionId}`
  const rand = seededRandom(seed)
  const hookText = pickHookText(brief.hooks, recentHookTexts, rand)
  if (!hookText) return undefined
  const archetype = brief.hooks.find((h) => h.templates.includes(hookText))
  const formatLabel = pickFormat(brief.formats, rand)
  const hashtagPool = dedupe([
    ...(brief.hashtags ?? []).map((h) => h.tag),
    ...BASE_HASHTAGS,
  ]).filter((t) => t !== BRAND_HASHTAG && t !== KEYWORD_HASHTAG)
  const title = chooseTitle(seed, prompt, buildSeconds)
  return {
    seed,
    windowStartIso,
    sessionId,
    hookArchetypeId: archetype?.id ?? 'unknown',
    hookArchetypeLabel: archetype?.label ?? 'unknown',
    hookText,
    formatLabel,
    hashtagPool,
    language,
    siteUrl,
    sourceUpdatedAt: brief.sourceUpdatedAt,
    sourceStale: brief.stale,
    titleArm: title.arm,
    titleFrame: title.frame,
    ...(title.subject ? { titleSubject: title.subject } : {}),
    ...(title.title ? { subjectTitle: title.title } : {}),
  }
}

const asHashtags = (tags: string[]) => tags.map((t) => `#${t}`).join(' ')

/** Trims `head` so `${head}${tail}` fits in `max` chars. */
const fitTitle = (head: string, tail: string, max: number) => {
  const room = max - tail.length
  if (head.length <= room) return `${head}${tail}`
  return `${head.slice(0, Math.max(0, room - 1)).trimEnd()}…${tail}`
}

/** Pure: same spec → same metadata. */
export const buildPlatformMetadata = (
  spec: ViralWindowSpec,
): PlatformMetadata => {
  // Separate stream from selection so tag picks don't shift the hook.
  const rand = seededRandom(`${spec.seed}|metadata`)
  const cta = CTA_QUESTIONS[Math.floor(rand() * CTA_QUESTIONS.length)]!
  const pool = spec.hashtagPool
  const regional = regionalHashtag(spec.language)
  const fixed = [BRAND_HASHTAG, KEYWORD_HASHTAG, regional]

  // Instagram: exactly 5 = keyword + 2 niche + regional + brand.
  const igTags = [
    KEYWORD_HASHTAG,
    ...pickTags(pool, fixed, 2, rand),
    regional,
    BRAND_HASHTAG,
  ]
  // YouTube: 3 in the description = keyword + 1 niche + brand.
  const ytTags = [
    KEYWORD_HASHTAG,
    ...pickTags(pool, fixed, 1, rand),
    BRAND_HASHTAG,
  ]
  // TikTok: 4 = keyword + 2 niche + brand (no regional — not served in India).
  const ttTags = [
    KEYWORD_HASHTAG,
    ...pickTags(pool, fixed, 2, rand),
    BRAND_HASHTAG,
  ]

  const hook = spec.hookText.trim()
  // Never say the keyword twice ("An AI website builder … — AI website
  // builder #shorts"): when the hook already carries it, drop the suffix.
  const hookHasKeyword = hook
    .toLowerCase()
    .includes(METADATA_KEYWORD.toLowerCase())

  const instagramCaption = [
    hookHasKeyword ? hook : `${hook} — made with an ${METADATA_KEYWORD}`,
    cta,
    ...siteCtaLines(spec.language),
    '',
    asHashtags(igTags),
  ].join('\n')

  const armB = spec.titleArm === 'B' && spec.subjectTitle
  const youtubeTitle = armB
    ? spec.subjectTitle!
    : fitTitle(
        hook,
        hookHasKeyword ? ' #shorts' : ` — ${METADATA_KEYWORD} #shorts`,
        YOUTUBE_TITLE_MAX,
      )
  const youtubeDescription = [
    armB && spec.titleSubject
      ? `${spec.titleSubject.charAt(0).toUpperCase()}${spec.titleSubject.slice(1)} website, made from one prompt with an ${METADATA_KEYWORD}. ${cta}`
      : `${METADATA_KEYWORD}: one prompt, a full website. ${cta}`,
    ...siteCtaLines(spec.language),
    '',
    asHashtags(ytTags),
  ].join('\n')

  const tiktokTitle = hookHasKeyword ? hook : `${METADATA_KEYWORD} — ${hook}`
  const tiktokCaption = [
    tiktokTitle,
    cta,
    ...siteCtaLines(spec.language),
    asHashtags(ttTags),
  ].join('\n')

  return {
    instagram: { caption: instagramCaption, hashtags: igTags },
    youtube: {
      title: youtubeTitle,
      description: youtubeDescription,
      hashtags: ytTags,
      tags: dedupe([
        'ai website builder',
        'no code',
        'ship fast',
        ...ytTags.filter((t) => /^[a-z]+$/.test(t)),
      ]),
    },
    tiktok: {
      title: tiktokTitle.slice(0, 100),
      caption: tiktokCaption,
      hashtags: ttTags,
      commercialContentOwnBrand: false,
      commercialContentThirdParty: false,
      autoAddMusic: false,
    },
  }
}

/**
 * Pure: when the site-link flag is on (and the job has a generated site),
 * replace only the generated comment CTA with the brand link. The site's own
 * subdomain is never put in a caption — it is unreadable and nobody types it.
 */
export const applySiteLinkCtaToCaption = (
  caption: string,
  language: string | undefined,
  siteUrl: string | undefined,
  enabled: boolean,
): string => {
  const url = resolveGeneratedSiteUrl(siteUrl)
  if (!enabled || !url) return caption

  const commentCta = siteCtaLines(language).join('\n')
  return caption.includes(commentCta)
    ? caption.replace(commentCta, SITE_LINK)
    : `${caption.trimEnd()}\n\n${SITE_LINK}`
}

/** Pure: when the site-link flag is on, replace the generated metadata CTA. */
export const applySiteLinkCtaToPlatformMetadata = (
  meta: PlatformMetadata,
  language: string | undefined,
  siteUrl: string | undefined,
  enabled: boolean,
): PlatformMetadata => {
  const url = resolveGeneratedSiteUrl(siteUrl)
  if (!enabled || !url) return meta

  const commentCta = siteCtaLines(language).join('\n')
  const replaceCta = (text: string) => text.replace(commentCta, SITE_LINK)

  return {
    ...meta,
    instagram: {
      ...meta.instagram,
      caption: replaceCta(meta.instagram.caption),
    },
    youtube: {
      ...meta.youtube,
      description: replaceCta(meta.youtube.description),
    },
    tiktok: { ...meta.tiktok, caption: replaceCta(meta.tiktok.caption) },
  }
}

/** Slack summary lines for the chosen spec + metadata. */
export const formatMetadataForSlack = (
  spec: ViralWindowSpec,
  meta: PlatformMetadata,
): string =>
  [
    `🪝 Hook: "${spec.hookText}" (${spec.hookArchetypeLabel}) · title arm ${spec.titleArm ?? 'A'} (${spec.titleFrame ?? 'control'}) · window ${spec.windowStartIso}${spec.sourceStale ? ' · HackUGC data stale' : ''}`,
    `📸 Instagram:\n${meta.instagram.caption}`,
    `▶️ YouTube title: ${meta.youtube.title}\n${meta.youtube.description}`,
    `🎵 TikTok:\n${meta.tiktok.caption}`,
  ].join('\n\n')
