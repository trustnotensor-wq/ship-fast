/**
 * Viral brief — distils HackUGC's public "intelligence" feed into a compact
 * brief the video flywheel uses to pick hooks and steer captions.
 *
 * HackUGC (`GET https://www.hackugc.com/api/intelligence`, public, no auth)
 * returns classified TikTok videos: `{ views, engRate, format, hook, insight,
 * caption, ... }`. Its `hook` field is a classifier *description* of the hook
 * ("Pose a question about whether this app's feature is torture or genius"),
 * not on-screen text, so this module maps each relevant video onto a fixed set
 * of hook archetypes and ranks the archetypes by engagement. Each archetype
 * carries short on-screen hook templates written for Ship Fast reels.
 *
 * Pure functions + one fetch wrapper. No Convex, no env — safe to import from
 * Convex actions, the render worker and bun scripts.
 */

export const HACKUGC_INTELLIGENCE_URL =
  'https://www.hackugc.com/api/intelligence'

/** Source data older than this is flagged `stale` (still used, as a hint). */
export const VIRAL_BRIEF_STALE_AFTER_DAYS = 30

/**
 * Pseudo-count for shrinking small groups toward the global mean. One
 * ~1M-view video weighs ~6, so a single sample cannot dominate the ranking.
 */
const PRIOR_WEIGHT = 6

const DAY_MS = 24 * 60 * 60 * 1000

/** Formats need this many relevant samples before they can be ranked. */
const MIN_FORMAT_SAMPLES = 3

export type HackUgcVideo = {
  views: number
  engRate: number
  format: string
  industry: string
  hook: string
  insight: string
  caption: string
  handle: string
}

export type HackUgcIntelligence = {
  lastUpdated: string
  totalClassified: number
  videos: HackUgcVideo[]
  learnings: string[]
}

export type ViralHookPattern = {
  id: string
  label: string
  /** View-weighted, prior-shrunk engagement rate (%). */
  score: number
  sampleSize: number
  captionAngle: string
  templates: string[]
  /** Up to two real captions that matched, trimmed — evidence for prompts. */
  examples: string[]
}

export type ViralFormat = {
  format: string
  score: number
  sampleSize: number
}

/** A hashtag seen on in-niche HackUGC videos, ranked by engagement. */
export type ViralHashtag = {
  /** Lowercase, without '#'. */
  tag: string
  /** Sum of engRate × log10(views+10) over videos using it. */
  score: number
  count: number
}

export type ViralBrief = {
  source: 'hackugc'
  fetchedAt: number
  sourceUpdatedAt: number
  ageDays: number
  stale: boolean
  relevantCount: number
  totalCount: number
  hooks: ViralHookPattern[]
  formats: ViralFormat[]
  learnings: string[]
  /**
   * Niche hashtags from in-niche captions, best first. Optional: snapshots
   * stored before this field existed lack it.
   */
  hashtags?: ViralHashtag[]
}

export type HookArchetype = {
  id: string
  label: string
  match: RegExp
  captionAngle: string
  templates: string[]
}

/**
 * Niches Ship Fast's audience lives in: AI tools, vibe coding / no-code,
 * website + app builders, side hustles, and app-discovery / "tools you didn't
 * know" lists (#viralapps, #topapps, top-N roundups).
 * Matched against caption + hook + insight. Bare "code" is excluded on
 * purpose — the feed is full of "search for code 10821" wallpaper spam.
 */
const RELEVANCE_PATTERN =
  /(\bai\b|\bai tools?\b|vibe ?cod\w*|\bno-?code\b|without (writing )?(a single line of )?code|\bwebsites?\b|landing ?page|app builder|app-building|\bapp development\b|\b(i|we) (built|created|made)\b|\bbuilt a\b|created our own|side ?hustle\w*|internet ?money|\bstartup\w*|\blovable\b|\bclaude\b|\bcodex\b|chatgpt|\bcoding\w*|developer|\btop \d+ (free )?(daily )?(used )?apps\b|apps you didn.?t know|best (ai )?(tools|apps|websites)|install these \d+ apps|viral ?apps|top ?apps|cool ?apps|must ?have ?apps?|app ?recommendation)/i

/**
 * Hook templates are auto-posted publicly, so they must be claim-safe:
 * questions, "rate this", curiosity — never invented numbers, prices, user
 * counts or time claims (beyond the product's own "in seconds"). Enforced by
 * a unit test (no digits, no currency symbols). Never "one sentence": a
 * prompt can be several sentences (the random-prompt generator asks for 1–2),
 * so the only always-true unit is "one prompt".
 *
 * No secret / hidden / "you might have missed" archetype: in the HackUGC rows
 * read by hand (brag-output/research/titles.md P7, hackugc-deep-read.md §5)
 * that framing sits at ~2% engagement, consistently the lowest pattern.
 */
export const HOOK_ARCHETYPES: HookArchetype[] = [
  {
    id: 'question-debate',
    label: 'Provocative question / debate',
    match:
      /\?\?|\bor (really )?smart\b|on purpose|beef with|hot ?take|debate|provocative question|challenges? (user )?assumptions|torture or/i,
    captionAngle:
      'Open with a provocative yes/no question that invites debate in the comments.',
    templates: [
      'Is this cheating? 🤔',
      'Would you still pay a web designer?',
      'Designer or AI? Be honest.',
    ],
  },
  {
    id: 'rate-this',
    label: 'Rate this / audience ask',
    match:
      /\btop \d+ nyo|\brate (this|it|my)\b|\blmk if\b|comment (your|“|")|ask audience|audience engagement question|invites audience participation|send it to someone/i,
    captionAngle:
      'Ask viewers to rate or judge the result so replies land in the comments.',
    templates: [
      'Rate this site 👇',
      'Be honest — would you click this?',
      'Drop your score in the comments',
    ],
  },
  {
    id: 'side-hustle',
    label: 'Side hustle / money framing',
    match:
      /side ?hustle|internet ?money|\bprinting\b|gatekeep|startup ?tok|make money|democratiz/i,
    captionAngle:
      'Frame building sites as an accessible side hustle anyone can start — not a feature list.',
    templates: [
      'Not gatekeeping this side hustle',
      'Could this be your side hustle?',
      'Would you use this for a side hustle?',
    ],
  },
  {
    id: 'builder-story',
    label: 'First-person builder story',
    match:
      /\b(i|we) (built|created|made)\b|\bbuilt a\b|created our own|making a .{0,40}app|side quest|founder|creator ownership|developer testing/i,
    captionAngle:
      'First-person "I built this" story: show the outcome before naming the tool.',
    templates: [
      'Built from one prompt',
      'No dev team. No code. Just this.',
      'POV: you described a site and got this',
    ],
  },
  {
    id: 'curated-list',
    label: 'Tools-you-didn’t-know list',
    match:
      /\btop \d+\b|best (ai )?(tools|apps|websites)|apps you didn.?t know|daily used apps?|install these|must ?have ?apps?|roundup|curat/i,
    captionAngle:
      'List/curation framing: Ship Fast as one pick in a "tools you didn\'t know existed" series.',
    templates: [
      "AI tools you didn't know existed",
      'Would you use this?',
      'Save this for your next website',
    ],
  },
  {
    id: 'instant-result',
    label: 'Instant result / speed demo',
    match:
      /\bin \d+ seconds\b|\bin seconds\b|\binstantly\b|\bin under \d+|without writing a single line/i,
    captionAngle:
      'Speed demo. Pure feature-first demos underperform in the data — pair speed with a stronger hook.',
    templates: ['One prompt → full website 🤯', 'Full website in seconds'],
  },
]

/** Learnings worth carrying into the brief (others are off-niche). */
const LEARNING_PATTERN =
  /b2b|no-code|side hustle|democratiz|tutorial|slideshow|curation|never lead with features|question|debate|skepticism/i

/** Learnings about our exact niche — ranked ahead of adjacent ones. */
const CORE_LEARNING_PATTERN = /b2b|no-code|side hustle|democratiz/i

const toNumber = (value: unknown): number => {
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(n) ? n : NaN
}

const toText = (value: unknown): string =>
  typeof value === 'string' ? value : ''

const parseVideo = (raw: unknown): HackUgcVideo | null => {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const views = toNumber(r.views)
  const engRate = toNumber(r.engRate)
  if (!(views >= 0) || !(engRate >= 0)) return null
  return {
    views,
    engRate,
    format: toText(r.format) || 'Other',
    industry: toText(r.industry) || 'Unknown',
    hook: toText(r.hook),
    insight: toText(r.insight),
    caption: toText(r.caption),
    handle: toText(r.handle),
  }
}

/** Validates the HackUGC payload; returns null when unusable. */
export const parseIntelligence = (raw: unknown): HackUgcIntelligence | null => {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (!Array.isArray(r.videos)) return null
  const lastUpdated = toText(r.lastUpdated)
  if (!lastUpdated || Number.isNaN(Date.parse(lastUpdated))) return null
  const videos = r.videos
    .map(parseVideo)
    .filter((v): v is HackUgcVideo => v !== null)
  return {
    lastUpdated,
    totalClassified: toNumber(r.totalClassified) || videos.length,
    videos,
    learnings: Array.isArray(r.learnings)
      ? r.learnings.filter((l): l is string => typeof l === 'string')
      : [],
  }
}

const searchText = (video: HackUgcVideo) =>
  `${video.caption} ${video.hook} ${video.insight}`

export const isRelevantVideo = (video: HackUgcVideo): boolean =>
  RELEVANCE_PATTERN.test(searchText(video))

export const matchHookArchetypes = (video: HackUgcVideo): string[] =>
  HOOK_ARCHETYPES.filter((a) => a.match.test(searchText(video))).map(
    (a) => a.id,
  )

/** log10 view weight: reach matters, but a 49M-view outlier can't drown the rest. */
const viewWeight = (views: number) => Math.log10(views + 10)

const weightedMean = (videos: HackUgcVideo[]) => {
  const totalWeight = videos.reduce((s, v) => s + viewWeight(v.views), 0)
  if (totalWeight === 0) return 0
  return (
    videos.reduce((s, v) => s + viewWeight(v.views) * v.engRate, 0) /
    totalWeight
  )
}

/** View-weighted engagement, shrunk toward `prior` by PRIOR_WEIGHT. */
export const scoreGroup = (videos: HackUgcVideo[], prior: number): number => {
  const totalWeight = videos.reduce((s, v) => s + viewWeight(v.views), 0)
  const weighted = videos.reduce(
    (s, v) => s + viewWeight(v.views) * v.engRate,
    0,
  )
  return round2(
    (weighted + PRIOR_WEIGHT * prior) / (totalWeight + PRIOR_WEIGHT),
  )
}

const round2 = (n: number) => Math.round(n * 100) / 100

const trimCaption = (caption: string) => {
  const clean = caption.replace(/\s+/g, ' ').trim()
  return clean.length > 90 ? `${clean.slice(0, 87)}...` : clean
}

const stripMarkdown = (s: string) => s.replace(/\*\*/g, '').trim()

/**
 * A caption hashtag is kept only when it is about our niche (AI tools, no-code
 * / vibe coding, websites, side hustle, startups, app discovery). HackUGC
 * captions carry plenty of off-niche tags (#goldcoast, #booktok, #mlbb).
 */
const NICHE_HASHTAG_PATTERN =
  /^(ai|ai[a-z]+|[a-z]*tools?|vibecod[a-z]*|nocode[a-z]*|[a-z]*sidehustle[a-z]*|internetmoney|startup[a-z]*|[a-z]*website[a-z]*|landingpage[a-z]*|webdesign[a-z]*|appdev[a-z]*|appdeveloper|coding[a-z]*|techtips|buildinpublic|saas|founder[a-z]*|entrepreneur[a-z]*|coolapps|topapps|viralapps|musthaveapps?|apprecommendation)$/

/**
 * Never posted even when niche-matching: reach-bait (#fyp, #viral), other
 * products' brand / partner tags, and platform names.
 */
const BANNED_HASHTAGS = new Set([
  'fyp',
  'foryou',
  'foryoupage',
  'fy',
  'viral',
  'trending',
  'tiktok',
  'reels',
  'shorts',
  'lovable',
  'lovablepartner',
  'chatgpt',
  'claude',
  'codex',
  'gemini',
  'emergent',
  'zorqai',
  'macaron',
  'ecogpt',
  'swerveai',
])

/** Lowercase ASCII hashtags in a caption, without '#'. Digits drop the tag. */
export const extractHashtags = (caption: string): string[] => {
  const tags = new Set<string>()
  for (const m of caption.matchAll(/#([\p{L}\p{N}_]+)/gu)) {
    const tag = m[1]!.toLowerCase()
    if (/^[a-z]+$/.test(tag)) tags.add(tag)
  }
  return [...tags]
}

export const isNicheHashtag = (tag: string): boolean =>
  !BANNED_HASHTAGS.has(tag) && NICHE_HASHTAG_PATTERN.test(tag)

/**
 * Ranks niche hashtags across in-niche videos: each use adds the video's
 * engRate × log10(views+10). Ties break alphabetically so output is stable.
 */
export const rankViralHashtags = (
  videos: HackUgcVideo[],
  top = 12,
): ViralHashtag[] => {
  const byTag = new Map<string, ViralHashtag>()
  for (const v of videos) {
    for (const tag of extractHashtags(v.caption)) {
      if (!isNicheHashtag(tag)) continue
      const cur = byTag.get(tag) ?? { tag, score: 0, count: 0 }
      cur.score += v.engRate * viewWeight(v.views)
      cur.count += 1
      byTag.set(tag, cur)
    }
  }
  return [...byTag.values()]
    .map((h) => ({ ...h, score: round2(h.score) }))
    .sort((a, b) => b.score - a.score || a.tag.localeCompare(b.tag))
    .slice(0, top)
}

export type BuildViralBriefOptions = {
  now: number
  topHooks?: number
  topFormats?: number
  topLearnings?: number
}

/** Returns null when the payload has no niche-relevant videos. */
export const buildViralBrief = (
  intel: HackUgcIntelligence,
  {
    now,
    topHooks = 5,
    topFormats = 3,
    topLearnings = 4,
  }: BuildViralBriefOptions,
): ViralBrief | null => {
  const relevant = intel.videos.filter(isRelevantVideo)
  if (relevant.length === 0) return null

  const prior = weightedMean(relevant)

  const hooks = HOOK_ARCHETYPES.map((archetype): ViralHookPattern => {
    const matched = relevant.filter((v) => archetype.match.test(searchText(v)))
    const examples = [...matched]
      .sort((a, b) => b.engRate - a.engRate)
      .map((v) => trimCaption(v.caption))
      .filter(Boolean)
      .slice(0, 2)
    return {
      id: archetype.id,
      label: archetype.label,
      score: scoreGroup(matched, prior),
      sampleSize: matched.length,
      captionAngle: archetype.captionAngle,
      templates: archetype.templates,
      examples,
    }
  })
    .filter((h) => h.sampleSize > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, topHooks)

  const byFormat = new Map<string, HackUgcVideo[]>()
  for (const v of relevant) {
    byFormat.set(v.format, [...(byFormat.get(v.format) ?? []), v])
  }
  const formats = [...byFormat.entries()]
    .map(([format, videos]) => ({
      format,
      score: scoreGroup(videos, prior),
      sampleSize: videos.length,
    }))
    .filter((f) => f.sampleSize >= MIN_FORMAT_SAMPLES)
    .sort((a, b) => b.score - a.score)
    .slice(0, topFormats)

  const sourceUpdatedAt = Date.parse(intel.lastUpdated)
  const ageDays = Math.max(0, Math.floor((now - sourceUpdatedAt) / DAY_MS))

  return {
    source: 'hackugc',
    fetchedAt: now,
    sourceUpdatedAt,
    ageDays,
    stale: ageDays > VIRAL_BRIEF_STALE_AFTER_DAYS,
    relevantCount: relevant.length,
    totalCount: intel.videos.length,
    hooks,
    formats,
    learnings: intel.learnings
      .filter((l) => LEARNING_PATTERN.test(l))
      // Stable sort: builder-niche learnings (B2B / no-code / side hustle)
      // first, so prompt consumers that take the top few get those.
      .sort(
        (a, b) =>
          Number(CORE_LEARNING_PATTERN.test(b)) -
          Number(CORE_LEARNING_PATTERN.test(a)),
      )
      .map(stripMarkdown)
      .slice(0, topLearnings),
    hashtags: rankViralHashtags(relevant),
  }
}

export type FetchViralBriefResult =
  | { ok: true; brief: ViralBrief }
  | { ok: false; reason: string }

export type FetchViralBriefOptions = {
  fetchImpl?: (url: string, init?: RequestInit) => Promise<Response>
  now?: number
  url?: string
  timeoutMs?: number
}

/** Fetches + builds the brief. Never throws — callers keep the last good snapshot on `ok: false`. */
export const fetchViralBrief = async ({
  fetchImpl = fetch,
  now = Date.now(),
  url = HACKUGC_INTELLIGENCE_URL,
  timeoutMs = 20_000,
}: FetchViralBriefOptions = {}): Promise<FetchViralBriefResult> => {
  // AbortController + setTimeout rather than AbortSignal.timeout — the
  // Convex default runtime does not guarantee the latter.
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetchImpl(url, {
      headers: { accept: 'application/json' },
      signal: controller.signal,
    })
    if (!res.ok) return { ok: false, reason: `http_${res.status}` }
    const intel = parseIntelligence(await res.json())
    if (!intel) return { ok: false, reason: 'invalid_payload' }
    if (intel.videos.length === 0) return { ok: false, reason: 'empty_videos' }
    const brief = buildViralBrief(intel, { now })
    if (!brief) return { ok: false, reason: 'no_relevant_videos' }
    return { ok: true, brief }
  } catch (err) {
    return {
      ok: false,
      reason: `fetch_failed: ${err instanceof Error ? err.message : String(err)}`,
    }
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Compact guidance block for the caption LLM. Tells it which hook pattern
 * the on-screen hook uses and what is winning, so captions lead with a
 * question / debate / side-hustle angle instead of a feature list.
 */
export const buildViralCaptionGuidance = (
  brief: ViralBrief,
  hookText?: string,
): string => {
  const lines = [
    `What is currently working for AI-tool / no-code / side-hustle videos (HackUGC, ${brief.relevantCount} relevant videos${brief.stale ? `, data ${brief.ageDays} days old — treat as directional` : ''}):`,
    ...brief.hooks
      .slice(0, 3)
      .map(
        (h, i) =>
          `${i + 1}. ${h.label} (${h.score}% eng): ${h.captionAngle}${h.examples[0] ? ` e.g. "${h.examples[0]}"` : ''}`,
      ),
    ...brief.learnings.slice(0, 2).map((l) => `- ${l}`),
  ]
  if (hookText) {
    lines.push(
      `The video opens with the on-screen hook "${hookText}". Make the caption's first line continue that hook (same angle, different words).`,
    )
  }
  lines.push(
    'Never lead with a feature list or "Built in X seconds". Lead with the hook, then the payoff.',
  )
  return lines.join('\n')
}
