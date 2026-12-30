/**
 * Metricool MCP client — calls the Metricool MCP server (https://ai.metricool.com/mcp)
 * via JSON-RPC 2.0 over HTTP.
 *
 * Two auth modes, checked in this order (the one in use is logged once):
 *
 * 1. Static API token (`METRICOOL_API_TOKEN`), sent as `X-Mc-Auth`. This is the
 *    token from Metricool's Account Settings > API page. It requires a paid
 *    Advanced/Custom plan with API access, which Ship Fast does NOT have — the
 *    path is kept only for an operator who sets the token by hand and must
 *    not be relied on.
 *
 * 2. OAuth, via Convex (the supported path). Metricool's refresh_token ROTATES on every use, so any
 *    second holder of the chain kills the first. The chain therefore lives in
 *    exactly one place — the deployment's `metricoolAuth` Convex row — and
 *    only Convex calls Metricool's token endpoint
 *    (`metricoolAuth:getFreshMetricoolAccessToken`). This worker only ever
 *    receives short-lived access tokens; it never holds a refresh token.
 *
 *    The package-local developer token file (dev only) is read ONLY to seed an
 *    empty Convex row once (`seedToken` mode `ifEmpty`). Neither the shared
 *    /app/sessions volume nor a METRICOOL_OAUTH_REFRESH_TOKEN env var is a
 *    bootstrap source: an env copy of a rotating chain is a second holder
 *    that burns it. Deployed environments are seeded only by
 *    `bun run metricool:oauth-connect`.
 */
import { ConvexHttpClient } from 'convex/browser'
import { makeFunctionReference } from 'convex/server'

const METRICOOL_MCP_URL = 'https://ai.metricool.com/mcp'
export const METRICOOL_REVIEW_WINDOW_MS = 24 * 60 * 60 * 1000

export const metricoolReviewDate = (
  now = Date.now(),
  delayHours = METRICOOL_REVIEW_WINDOW_MS / (60 * 60 * 1000),
): Date => {
  if (!Number.isSafeInteger(delayHours) || delayHours <= 0) {
    throw new Error(
      'Metricool publication delay must be a positive whole number of hours',
    )
  }
  const scheduledAt = now + delayHours * 60 * 60 * 1000
  const date = new Date(scheduledAt)
  if (
    !Number.isFinite(now) ||
    !Number.isFinite(date.getTime()) ||
    date.getTime() <= now
  ) {
    throw new Error('Metricool publication date must be a valid future date')
  }
  return date
}

export const metricoolReviewDateFromConfig = async (
  readDelayHours: () => Promise<number>,
  now = Date.now(),
): Promise<Date> => metricoolReviewDate(now, await readDelayHours())

// Access tokens are re-fetched this long before expiry.
const ACCESS_TOKEN_MARGIN_MS = 5 * 60 * 1000

// Legacy token file locations — migration seed sources only, checked in order.
const LEGACY_TOKEN_FILE_LOCATIONS = [
  new URL('../.metricool-token.json', import.meta.url).pathname, // dev
]

// Hardcoded: convex/lib/server_secret.ts is not in the runtime image.
const SERVER_MUTATION_SECRET_ENV = 'SHARE_BONUS_MUTATION_SECRET'

type FreshTokenResponse =
  | { status: 'ok'; accessToken: string; expiresAt: number; version: number }
  | { status: 'not_seeded' }

export type LegacySeed = {
  accessToken?: string
  refreshToken: string
  clientId: string
  expiresAt?: number
}

/** The subset of ConvexHttpClient the token source uses (mockable). */
export type ConvexCaller = {
  action: (
    name: 'metricoolAuth:getFreshMetricoolAccessToken',
    args: { secret: string; rejectedAccessToken?: string },
  ) => Promise<FreshTokenResponse>
  mutation: (
    name: 'metricoolAuth:seedToken',
    args: { secret: string; mode: 'ifEmpty' } & LegacySeed,
  ) => Promise<{ seeded: boolean; version: number }>
}

export type AccessTokenSource = {
  /** A valid access token. Pass the token a call was rejected with to force rotation. */
  getAccessToken: (rejectedAccessToken?: string) => Promise<string>
}

const getFreshRef = makeFunctionReference<'action'>(
  'metricoolAuth:getFreshMetricoolAccessToken',
)
const seedTokenRef = makeFunctionReference<'mutation'>(
  'metricoolAuth:seedToken',
)

const defaultConvexCaller = (): ConvexCaller => {
  const url = process.env.CONVEX_URL ?? process.env.VITE_CONVEX_URL
  if (!url) {
    throw new Error(
      'Metricool OAuth needs CONVEX_URL (the token lives in Convex).',
    )
  }
  const client = new ConvexHttpClient(url)
  return {
    action: (_name, args) => client.action(getFreshRef, args),
    mutation: (_name, args) => client.mutation(seedTokenRef, args),
  }
}

/**
 * Read the dev-only local token file (first readable location), if any.
 * Env vars are deliberately not a source — see the header comment.
 */
export const readLegacySeed = async (
  locations: string[] = LEGACY_TOKEN_FILE_LOCATIONS,
  readFile: (location: string) => Promise<string> = async (location) => {
    const fs = await import('node:fs/promises')
    return fs.readFile(location, 'utf-8')
  },
): Promise<LegacySeed | null> => {
  for (const loc of locations) {
    try {
      const parsed = JSON.parse(await readFile(loc)) as Partial<LegacySeed>
      if (parsed.refreshToken && parsed.clientId) {
        return {
          accessToken: parsed.accessToken || undefined,
          refreshToken: parsed.refreshToken,
          clientId: parsed.clientId,
          expiresAt: parsed.accessToken ? parsed.expiresAt : undefined,
        }
      }
    } catch {
      // missing/unreadable at this location — try next
    }
  }
  return null
}

const OAUTH_CONNECT_HINT =
  'Run `infisical run --env=<env> -- bun run metricool:oauth-connect --env <env>`.'

export const createConvexTokenSource = (deps: {
  convex: ConvexCaller
  secret: string
  now?: () => number
  readSeed?: () => Promise<LegacySeed | null>
}): AccessTokenSource => {
  const now = deps.now ?? Date.now
  const readSeed = deps.readSeed ?? (() => readLegacySeed())
  let cached: { accessToken: string; expiresAt: number } | null = null
  let inflight: Promise<string> | null = null

  const fetchFromConvex = async (
    rejectedAccessToken?: string,
  ): Promise<string> => {
    const args = {
      secret: deps.secret,
      ...(rejectedAccessToken ? { rejectedAccessToken } : {}),
    }
    let res = await deps.convex.action(
      'metricoolAuth:getFreshMetricoolAccessToken',
      args,
    )
    if (res.status === 'not_seeded') {
      const seed = await readSeed()
      if (!seed) {
        throw new Error(
          'No Metricool credentials: the Convex metricoolAuth row is empty and no local dev token file exists. ' +
            OAUTH_CONNECT_HINT,
        )
      }
      await deps.convex.mutation('metricoolAuth:seedToken', {
        secret: deps.secret,
        mode: 'ifEmpty',
        ...seed,
      })
      console.log(
        '🔐 Seeded Convex metricoolAuth from the local dev token file',
      )
      res = await deps.convex.action(
        'metricoolAuth:getFreshMetricoolAccessToken',
        args,
      )
      if (res.status === 'not_seeded') {
        throw new Error('Metricool token seeding did not persist in Convex')
      }
    }
    cached = { accessToken: res.accessToken, expiresAt: res.expiresAt }
    return res.accessToken
  }

  return {
    getAccessToken: (rejectedAccessToken) => {
      if (rejectedAccessToken !== undefined) {
        if (cached?.accessToken === rejectedAccessToken) cached = null
        return fetchFromConvex(rejectedAccessToken)
      }
      if (cached && now() < cached.expiresAt - ACCESS_TOKEN_MARGIN_MS) {
        return Promise.resolve(cached.accessToken)
      }
      // Dedupe concurrent callers in this process onto one Convex round-trip.
      inflight ??= fetchFromConvex().finally(() => {
        inflight = null
      })
      return inflight
    },
  }
}

/** Static-token mode (paid API plan only; not relied on — see header). */
const readStaticToken = (): string | null =>
  process.env.METRICOOL_API_TOKEN?.trim() || null

let defaultTokenSource: AccessTokenSource | null = null
const getDefaultTokenSource = (): AccessTokenSource => {
  if (defaultTokenSource) return defaultTokenSource
  const secret = process.env[SERVER_MUTATION_SECRET_ENV]
  if (!secret) {
    throw new Error(
      `Metricool OAuth needs ${SERVER_MUTATION_SECRET_ENV} to call Convex.`,
    )
  }
  defaultTokenSource = createConvexTokenSource({
    convex: defaultConvexCaller(),
    secret,
  })
  return defaultTokenSource
}

type JsonRpcResponse<T = unknown> = {
  jsonrpc: '2.0'
  id: number
  result?: T
  error?: { code: number; message: string; data?: unknown }
}

export type McpCaller = <T = unknown>(
  method: string,
  params?: Record<string, unknown>,
) => Promise<T>

export type MetricoolToolResult = {
  content?: { type?: string; text?: string }[]
  isError?: boolean
  structuredContent?: unknown
}

export type MetricoolScheduleAck = {
  plannerUrl: string
}

export type MetricoolScheduledPost = {
  id: number
  publicationDate: { dateTime: string; timezone: string }
  text: string
  providers: { network: string }[]
  media: string[]
  /** Present only when the read-back reports it as a boolean. */
  draft?: boolean
}

const isMetricoolScheduledPost = (
  value: unknown,
): value is MetricoolScheduledPost => {
  if (typeof value !== 'object' || value === null) return false
  if (
    !('id' in value) ||
    typeof value.id !== 'number' ||
    !('text' in value) ||
    typeof value.text !== 'string' ||
    !('media' in value) ||
    !Array.isArray(value.media) ||
    !value.media.every((item) => typeof item === 'string') ||
    !('providers' in value) ||
    !Array.isArray(value.providers)
  ) {
    return false
  }
  if (
    !('publicationDate' in value) ||
    typeof value.publicationDate !== 'object' ||
    value.publicationDate === null ||
    !('dateTime' in value.publicationDate) ||
    typeof value.publicationDate.dateTime !== 'string' ||
    !('timezone' in value.publicationDate) ||
    typeof value.publicationDate.timezone !== 'string'
  ) {
    return false
  }
  return value.providers.every(
    (provider) =>
      typeof provider === 'object' &&
      provider !== null &&
      'network' in provider &&
      typeof provider.network === 'string',
  )
}

export type ScheduledPostReceiptExpectation = {
  dateTime: string
  timezone: string
  text: string
  networks: string[]
  sourceMediaUrl: string
}

/** `YYYY-MM-DDTHH:MM` — Metricool stores publication times to the minute. */
const toMinute = (dateTime: string): string => dateTime.slice(0, 16)

/** Read-back posts matching the requested datetime, timezone, text and networks. */
export const matchScheduledPosts = (
  posts: MetricoolScheduledPost[],
  expected: Omit<ScheduledPostReceiptExpectation, 'sourceMediaUrl'>,
): MetricoolScheduledPost[] => {
  const expectedNetworks = [...new Set(expected.networks)].sort()
  return posts.filter((post) => {
    const postNetworks = [
      ...new Set(post.providers.map(({ network }) => network)),
    ].sort()
    return (
      toMinute(post.publicationDate.dateTime) === toMinute(expected.dateTime) &&
      post.publicationDate.timezone === expected.timezone &&
      post.text === expected.text &&
      postNetworks.join('\0') === expectedNetworks.join('\0')
    )
  })
}

/**
 * Verify mode: the matched read-back post must be reported as a draft. A
 * missing flag is a distinct failure — it means the read-back cannot prove
 * the post will never publish.
 */
export const confirmMetricoolDraft = (post: MetricoolScheduledPost): void => {
  if (post.draft === undefined) {
    throw new Error(
      `Metricool read-back did not report a draft flag for post ${post.id}; cannot confirm it will not publish`,
    )
  }
  if (post.draft !== true) {
    throw new Error(
      `Metricool post ${post.id} is NOT a draft — delete it in the Metricool planner before ${post.publicationDate.dateTime} (${post.publicationDate.timezone})`,
    )
  }
}

export const confirmMetricoolHostedMedia = (
  posts: MetricoolScheduledPost[],
  expected: ScheduledPostReceiptExpectation,
): MetricoolScheduledPost => {
  const matches = matchScheduledPosts(posts, expected)

  if (matches.length !== 1) {
    throw new Error(
      `Metricool media confirmation expected one matching scheduled post, found ${matches.length}`,
    )
  }

  const [post] = matches
  const normalizedMedia =
    post.media.length > 0 &&
    post.media.every((mediaUrl) => {
      try {
        const url = new URL(mediaUrl)
        return (
          url.protocol === 'https:' &&
          !url.username &&
          !url.password &&
          url.hostname === 'static.metricool.com' &&
          mediaUrl !== expected.sourceMediaUrl
        )
      } catch {
        return false
      }
    })

  if (!normalizedMedia) {
    throw new Error(
      'Metricool media confirmation found no normalized hosted media',
    )
  }
  return post
}

export const verifyMetricoolHostedMedia = async (
  mediaUrl: string,
  fetchImpl: typeof fetch = fetch,
): Promise<void> => {
  let url: URL
  try {
    url = new URL(mediaUrl)
  } catch {
    throw new Error('Metricool hosted media URL is invalid')
  }
  if (url.protocol !== 'https:' || url.hostname !== 'static.metricool.com') {
    throw new Error('Metricool hosted media URL is outside the trusted host')
  }

  let response: Response
  try {
    response = await fetchImpl(url, {
      method: 'HEAD',
      redirect: 'manual',
      signal: AbortSignal.timeout(5000),
    })
  } catch {
    throw new Error('Metricool hosted media HEAD request failed')
  }

  if (response.status >= 300 && response.status < 400) {
    throw new Error('Metricool hosted media unexpectedly redirected')
  }
  if (!response.ok) {
    throw new Error(
      `Metricool hosted media HEAD returned HTTP ${response.status}`,
    )
  }

  const contentLength = Number(response.headers.get('content-length'))
  const contentType = response.headers.get('content-type')?.split(';', 1)[0]
  if (
    !Number.isFinite(contentLength) ||
    contentLength <= 0 ||
    !contentType?.trim().toLowerCase().startsWith('video/')
  ) {
    throw new Error('Metricool hosted media HEAD lacked video content metadata')
  }
}

const findPlannerUrl = (value: unknown): string | undefined => {
  if (typeof value !== 'object' || value === null) return undefined
  if ('plannerUrl' in value && typeof value.plannerUrl === 'string') {
    return value.plannerUrl
  }
  if ('data' in value) return findPlannerUrl(value.data)
  return undefined
}

export const parseMetricoolScheduleAck = (
  result: MetricoolToolResult,
): MetricoolScheduleAck => {
  if (result.isError)
    throw new Error('Metricool schedule tool returned an error')

  const text = result.content?.find((item) => item.type === 'text')?.text
  let payload: unknown = result.structuredContent
  if (findPlannerUrl(payload) === undefined && text) {
    try {
      payload = JSON.parse(text)
    } catch {
      const match = text.match(/https:\/\/[^\s<>"']+/u)
      payload = match
        ? { plannerUrl: match[0].replace(/[).,;]+$/u, '') }
        : undefined
    }
  }

  const plannerUrl = findPlannerUrl(payload)
  if (!plannerUrl) {
    throw new Error('Metricool schedule response did not include a planner URL')
  }

  let url: URL
  try {
    url = new URL(plannerUrl)
  } catch {
    throw new Error(
      'Metricool schedule response included an invalid planner URL',
    )
  }
  const host = url.hostname.toLowerCase()
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    (host !== 'metricool.com' && !host.endsWith('.metricool.com'))
  ) {
    throw new Error(
      'Metricool schedule response included an unsafe planner URL',
    )
  }

  return { plannerUrl: url.toString() }
}

/**
 * Build the JSON-RPC caller. Static token wins when set. On OAuth, a 401
 * forces exactly one rotation (via Convex) and one retry.
 */
export const createMcpCaller = (deps: {
  fetchImpl?: typeof fetch
  staticToken?: () => string | null
  tokenSource?: () => AccessTokenSource
  log?: (message: string) => void
}): McpCaller => {
  const fetchImpl = deps.fetchImpl ?? fetch
  const staticToken = deps.staticToken ?? readStaticToken
  const tokenSource = deps.tokenSource ?? getDefaultTokenSource
  const log = deps.log ?? console.log
  let loggedMode: 'static' | 'oauth' | null = null
  const logModeOnce = (mode: 'static' | 'oauth') => {
    if (loggedMode === mode) return
    loggedMode = mode
    log(
      mode === 'static'
        ? '🔑 Metricool auth mode: static (METRICOOL_API_TOKEN, X-Mc-Auth)'
        : '🔑 Metricool auth mode: oauth (access token from Convex metricoolAuth)',
    )
  }
  let requestId = 0

  const post = (
    id: number,
    method: string,
    params: Record<string, unknown>,
    auth: Record<string, string>,
  ) =>
    fetchImpl(METRICOOL_MCP_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        ...auth,
      },
      body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
    })

  return async <T = unknown>(
    method: string,
    params: Record<string, unknown> = {},
  ): Promise<T> => {
    const id = ++requestId
    const fixed = staticToken()
    logModeOnce(fixed ? 'static' : 'oauth')
    let resp: Response
    if (fixed) {
      resp = await post(id, method, params, { 'X-Mc-Auth': fixed })
    } else {
      const source = tokenSource()
      const token = await source.getAccessToken()
      resp = await post(id, method, params, {
        Authorization: `Bearer ${token}`,
      })
      if (resp.status === 401) {
        console.warn(
          `⚠️  Metricool MCP ${method} got 401 — forcing one token rotation and retrying`,
        )
        const rotated = await source.getAccessToken(token)
        resp = await post(id, method, params, {
          Authorization: `Bearer ${rotated}`,
        })
      }
    }

    if (!resp.ok) {
      const body = await resp.text()
      const authHint = fixed
        ? ' (X-Mc-Auth static token rejected — check METRICOOL_API_TOKEN and that the plan has API access)'
        : ''
      throw new Error(
        `Metricool MCP ${method} HTTP ${resp.status}: ${body}${authHint}`,
      )
    }

    const data = (await resp.json()) as JsonRpcResponse<T>
    if (data.error) {
      throw new Error(`Metricool MCP ${method} error: ${data.error.message}`)
    }
    if (
      typeof data.result === 'object' &&
      data.result !== null &&
      'isError' in data.result &&
      data.result.isError === true
    ) {
      throw new Error(`Metricool MCP ${method} tool error`)
    }
    return data.result as T
  }
}

const mcpCall = createMcpCaller({})

/**
 * Preflight: prove this worker can authenticate to Metricool BEFORE any
 * irreversible work (capturing, rendering, marking a winner). Gets an access
 * token (OAuth mode; skipped when a static token is set) and calls
 * getBrands(), which needs a working token and a connected brand.
 * Throws `Error('Metricool not ready: …')`.
 */
export const assertMetricoolReady = async (
  deps: {
    staticToken?: () => string | null
    tokenSource?: () => AccessTokenSource
    listBrands?: () => Promise<MetricoolBrand[]>
  } = {},
): Promise<void> => {
  const staticToken = deps.staticToken ?? readStaticToken
  const tokenSource = deps.tokenSource ?? getDefaultTokenSource
  const listBrands = deps.listBrands ?? getBrands
  try {
    if (!staticToken()) await tokenSource().getAccessToken()
    const brands = await listBrands()
    if (brands.length === 0) {
      throw new Error('the Metricool account has no brands connected')
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    throw new Error(`Metricool not ready: ${message}`, { cause: error })
  }
}

// ─── Public API ───

export type MetricoolBrand = {
  id: number
  userId: number
  label: string
  timezone: string
  networksData: {
    instagramData?: string
    tiktokData?: string
    youtubeData?: string
    facebookData?: string
    twitterData?: string
    linkedinData?: string
    threadsData?: string
    blueskyData?: string
    pinterestData?: string
    twitchData?: string
  }
}

export type SchedulePostArgs = {
  blogId: string
  date: string // ISO 8601 with timezone offset
  info: {
    publicationDate: {
      dateTime: string // YYYY-MM-DDTHH:mm:ss
      timezone: string // IANA timezone
    }
    text: string
    media: string[] // public URLs to video/image files
    autoPublish?: boolean
    draft?: boolean
    saveExternalMediaFiles?: boolean
    providers: { network: string }[]
    // Network-specific data — matches Metricool MCP schema exactly.
    // See https://glama.ai/mcp/servers/metricool/mcp-metricool/tools/post_schedule_post
    tiktokData?: {
      disableComment?: boolean
      disableDuet?: boolean
      disableStitch?: boolean
      privacyOption?: string // PUBLIC_TO_EVERYONE | MUTUAL_FOLLOW_FRIENDS | FOLLOWER_OF_CREATOR | SELF_ONLY
      autoAddMusic?: boolean
      // Branded-content flags. Never set true: a branded flag likely got
      // our launch video muted on TikTok.
      commercialContentThirdParty?: boolean
      commercialContentOwnBrand?: boolean
      title?: string
      photoCoverIndex?: number
    }
    youtubeData?: {
      title: string
      type: string // "video" or "short"
      privacy?: string // "public" | "unlisted" | "private"
      tags?: string[]
      category?: string
      madeForKids?: boolean
    }
    instagramData?: {
      type?: string // "POST" | "REEL" | "STORY"
      autoPublish?: boolean
      showReelOnFeed?: boolean
    }
    facebookData?: {
      type: string // "POST" | "REEL" | "STORY"
      title?: string
    }
    twitterData?: {
      tags?: string[]
    }
    linkedinData?: {
      type?: string // "post" | "poll"
      previewIncluded?: boolean
    }
    threadsData?: {
      allowedCountryCodes?: string[]
    }
    blueskyData?: {
      postLanguages?: string[]
    }
    pinterestData?: {
      boardId: string
      pinTitle: string
      pinLink?: string
    }
  }
}

export async function getBrands(): Promise<MetricoolBrand[]> {
  const result = await mcpCall<{ content: { type: string; text: string }[] }>(
    'tools/call',
    { name: 'getBrandSettings', arguments: {} },
  )
  const text = result.content?.[0]?.text ?? '{}'
  const parsed = JSON.parse(text)
  return parsed.data ?? []
}

export async function createScheduledPost(
  args: SchedulePostArgs,
): Promise<MetricoolScheduleAck> {
  const result = await mcpCall<MetricoolToolResult>('tools/call', {
    name: 'createScheduledPost',
    arguments: {
      blogId: args.blogId,
      date: args.date,
      info: JSON.stringify(args.info),
    },
  })
  return parseMetricoolScheduleAck(result)
}

export async function getScheduledPosts(args: {
  brandId: string
  fromDate: string
  toDate: string
  timezone: string
  extendedRange: false
}): Promise<MetricoolScheduledPost[]> {
  const result = await mcpCall<MetricoolToolResult>('tools/call', {
    name: 'getScheduledPosts',
    arguments: args,
  })
  return parseMetricoolScheduledPosts(result)
}

/**
 * Parse a getScheduledPosts tool result. An optional `draft` flag is kept
 * only when Metricool reports it as a boolean; any other value is dropped so
 * verify mode treats it as "not reported" rather than guessing.
 */
export const parseMetricoolScheduledPosts = (
  result: MetricoolToolResult,
): MetricoolScheduledPost[] => {
  const text = result.content?.find((item) => item.type === 'text')?.text
  let parsed: unknown
  try {
    parsed = text ? JSON.parse(text) : undefined
  } catch {
    throw new Error('Metricool scheduled-post readback returned invalid JSON')
  }

  // The live hosted MCP returns `{"data":[…]}` (verified 2026-11-06); the
  // nested `{"data":{"data":[…]}}` shape is still accepted.
  const list =
    typeof parsed === 'object' && parsed !== null && 'data' in parsed
      ? Array.isArray(parsed.data)
        ? parsed.data
        : typeof parsed.data === 'object' &&
            parsed.data !== null &&
            'data' in parsed.data &&
            Array.isArray(parsed.data.data)
          ? parsed.data.data
          : null
      : null
  if (!list || !list.every(isMetricoolScheduledPost)) {
    throw new Error('Metricool scheduled-post readback returned no posts array')
  }
  return list.map((post) => {
    const { draft, ...rest } = post
    return typeof draft === 'boolean' ? { ...rest, draft } : rest
  })
}

export async function getBestTimeToPost(
  brandId: string,
  socialNetwork: string,
  fromDate: string,
  toDate: string,
  timezone: string,
): Promise<unknown> {
  const result = await mcpCall<{ content: { type: string; text: string }[] }>(
    'tools/call',
    {
      name: 'getBestTimeToPostByNetwork',
      arguments: { brandId, socialNetwork, fromDate, toDate, timezone },
    },
  )
  const text = result.content?.[0]?.text ?? '{}'
  return JSON.parse(text)
}
