import type { ConvexHttpClient } from 'convex/browser'
import type { FunctionArgs } from 'convex/server'

import { api } from '../../../../convex/_generated/api'
import type { Id } from '../../../../convex/_generated/dataModel'
import {
  ConvexHttpTimeoutError,
  createRuntimeConvexHttpClient,
} from '@/shared/convex/http-client'
import { corsHeadersFor, isAllowedAppOrigin } from '@/shared/http/cors'
import { readOwnerSecretHeader } from '@/shared/http/owner-secret'
import { startVpsGeneration } from '@/features/generation/server/vps-generation-handler'
import { verifyClerkJwtAndGetAdminIdentity } from '@/features/admin/server/clerk-jwt'
import { createDeterministicSessionId } from '@/shared/deterministic-fixture'
import { prefetchIntroPhotoUrls } from '@/features/generation/server/generation-runner'
import { createSessionWorkspaceKey } from '@/features/session/services/session-create-payload'
import { getClientIp, hashClientIp } from '@/lib/client-ip'
import {
  checkRateLimit,
  sessionCreateHits,
  sessionDraftCreateHits,
} from '@/lib/rate-limit'
import { admitModelCall, modelSpendBlockedResponse } from '@/lib/spend-cap'
import { MAX_PROMPT_LENGTH } from '@/lib/home/constants'
import { createLogger } from '@/lib/logger'
import {
  enforceUserInputModeration,
  moderationErrorResponse,
} from '@/features/moderation/server/enforce-user-input-moderation'
import { sanitizeUtm } from '@/features/attribution/lib/utm'
import { resolvePromptLanguage } from '@/features/localization/server/prompt-language-classifier'
import { assertPublicUrlPreflight } from '@ship-fast/engine/clone/security.ts'
import {
  extractMoodboardStyleBrief,
  validateMoodboardReferenceUrl,
} from '@ship-fast/engine/moodboard/style-brief.ts'

// Re-exported for the many call sites that already import them from here.
export { getClientIp, hashClientIp }

type CreateSessionArgs = FunctionArgs<typeof api.sessions.create>

type SessionCreateClient = Pick<ConvexHttpClient, 'mutation' | 'query'> &
  Partial<Pick<ConvexHttpClient, 'setAuth'>>

type SessionCreateResult = {
  sessionId: Id<'sessions'>
  cached?: boolean
  cloned?: boolean
  remaining?: number
}

const MAX_REQUEST_BODY_BYTES = 1_048_576
const REQUEST_BODY_TOO_LARGE_ERROR = 'Request body is too large.'

function json(body: unknown, init?: ResponseInit) {
  const headers = new Headers({
    'Cache-Control': 'no-store',
    'Content-Type': 'application/json',
    'X-Content-Type-Options': 'nosniff',
  })
  new Headers(init?.headers).forEach((value, name) => headers.set(name, value))
  return new Response(JSON.stringify(body), {
    ...init,
    headers,
  })
}

function getBearerToken(request: Request): string | null {
  const match = (request.headers.get('authorization') ?? '').match(
    /^Bearer\s+(.+)$/i,
  )
  return match?.[1]?.trim() || null
}

async function readJsonBody(
  request: Request,
): Promise<Record<string, unknown>> {
  const contentLength = Number(request.headers.get('content-length'))
  if (
    Number.isFinite(contentLength) &&
    contentLength > MAX_REQUEST_BODY_BYTES
  ) {
    throw new Error(REQUEST_BODY_TOO_LARGE_ERROR)
  }

  const reader = request.body?.getReader()
  if (!reader) return {}

  const decoder = new TextDecoder()
  let byteLength = 0
  let text = ''

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break

      byteLength += value.byteLength
      if (byteLength > MAX_REQUEST_BODY_BYTES) {
        await reader.cancel()
        throw new Error(REQUEST_BODY_TOO_LARGE_ERROR)
      }
      text += decoder.decode(value, { stream: true })
    }
    text += decoder.decode()
  } finally {
    reader.releaseLock()
  }

  if (!text.trim()) return {}
  const parsed = JSON.parse(text) as unknown
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Request body must be a JSON object.')
  }
  return parsed as Record<string, unknown>
}

/**
 * Which awaited step the request was in when it failed, for cause-aware
 * logging. Each step sets this immediately before the `await` that can throw,
 * so the value at the point of throw is the step that produced the error:
 * - `null` — the error escaped before any step tagged the pipeline (body
 *   parsing, rate limiting, arg parsing).
 * - a stage name — the named step's awaited call rejected.
 */
type SessionCreateFailureStage =
  | 'moderation'
  | 'session_create_mutation'

function errorPayload(error: unknown) {
  // ConvexError carries structured data in .data (e.g. {code, message}).
  const errorData =
    error && typeof error === 'object' && 'data' in error
      ? (error as { data: unknown }).data
      : undefined
  const code =
    errorData && typeof errorData === 'object' && 'code' in errorData
      ? (errorData as { code: string }).code
      : undefined
  const dataMessage =
    errorData && typeof errorData === 'object' && 'message' in errorData
      ? (errorData as { message: string }).message
      : undefined

  if (code === 'PUBLIC_LAUNCH_PAUSED') {
    return {
      status: 503,
      headers: { 'Retry-After': '3600' },
      body: {
        code: 'PUBLIC_LAUNCH_PAUSED',
        error:
          dataMessage ??
          'New Ship Fast builds are temporarily paused while we prepare the next launch.',
      },
    }
  }

  if (
    code === 'ANON_DAILY_LIMIT_REACHED' ||
    code === 'ANON_DAILY_EXHAUSTED' ||
    code === 'AUTH_DAILY_LIMIT_REACHED' ||
    code === 'QUOTA_EXCEEDED' ||
    code === 'IP_QUOTA_EXCEEDED'
  ) {
    return {
      status: 429,
      body: {
        code,
        error: dataMessage ?? 'Quota exceeded.',
      },
    }
  }
  if (code === 'RATE_LIMITED') {
    return {
      status: 429,
      body: {
        code: 'RATE_LIMITED',
        error:
          'Too many generation requests. Please wait a few minutes and try again.',
      },
    }
  }
  if (code === 'FORBIDDEN') {
    return {
      status: 403,
      body: {
        code: 'FORBIDDEN',
        error:
          dataMessage ??
          'Session creation is blocked by server configuration. Check SHARE_BONUS_MUTATION_SECRET.',
      },
    }
  }
  if (code === 'CLIENT_IP_REQUIRED') {
    return {
      status: 409,
      body: {
        code: 'CLIENT_IP_REQUIRED',
        error:
          dataMessage ??
          'Client IP identity missing and server secret not set. Check SHARE_BONUS_MUTATION_SECRET.',
      },
    }
  }
  if (code === 'DUPLICATE_WORKSPACE') {
    return {
      status: 409,
      body: {
        code: 'DUPLICATE_WORKSPACE',
        error:
          dataMessage ??
          'This generation request was already used for a different session.',
      },
    }
  }
  if (code === 'GENERATION_DISABLED') {
    return {
      status: 503,
      headers: { 'Retry-After': '3600' },
      body: {
        code: 'GENERATION_DISABLED',
        error:
          dataMessage ??
          'Generation is temporarily disabled for maintenance. Please try again in a few minutes.',
      },
    }
  }
  // The `code` is for operators: the body message is safe to show, but the
  // catch-all must not leak a server-specific cause into the response. A
  // client that does not recognise this code ignores it — the generic message
  // is unchanged.
  return {
    status: 500,
    body: {
      code: 'SESSION_CREATE_FAILED',
      error: 'Generation could not start. Try again.',
    },
  }
}

const VALID_EXPORT_TARGETS = [
  'html',
  'react',
  'next',
  'lakebed',
  'convex',
] as const
type ExportTarget = (typeof VALID_EXPORT_TARGETS)[number]

function isExportTarget(value: unknown): value is ExportTarget {
  return (
    typeof value === 'string' &&
    VALID_EXPORT_TARGETS.some((target) => target === value)
  )
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((v) => typeof v === 'string')
}

// Same admission check as the singular moodboard URL: http(s) only, no
// loopback/private literals. The generation sink re-checks with DNS.
function isPublicReferenceUrl(value: string): boolean {
  try {
    assertPublicUrlPreflight(value.trim())
    return true
  } catch {
    return false
  }
}

function parseCreateSessionArgs(
  body: Record<string, unknown>,
  clientIpHash: string,
  request: Request,
): CreateSessionArgs {
  const prompt =
    typeof body.prompt === 'string'
      ? body.prompt
      : typeof body.query === 'string'
        ? body.query
        : ''
  // `null`/absent means "submitted before the language verdict landed" — an
  // explicit user pick always arrives as a code. The empty string is the
  // in-parse sentinel; the handler resolves it via Jev before the mutation.
  const preferredLanguage =
    typeof body.preferredLanguage === 'string' && body.preferredLanguage.trim()
      ? body.preferredLanguage
      : ''
  const preferredExportTarget: ExportTarget = isExportTarget(
    body.preferredExportTarget,
  )
    ? body.preferredExportTarget
    : 'html'
  const workspace =
    typeof body.workspace === 'string' && body.workspace.trim()
      ? body.workspace
      : createSessionWorkspaceKey()

  const args: CreateSessionArgs = {
    prompt,
    preferredLanguage,
    preferredExportTarget,
    workspace,
    clientIpHash,
    serverSecret: process.env.SHARE_BONUS_MUTATION_SECRET,
  }

  // Owner secrets travel only in the canonical header. See
  // `src/shared/http/owner-secret.ts`.
  const headerOwnerSecret = readOwnerSecretHeader(request)
  if (headerOwnerSecret !== undefined) {
    args.anonymousOwnerSecret = headerOwnerSecret
  }
  if (typeof body.anonymousClientId === 'string') {
    args.anonymousClientId = body.anonymousClientId
  }
  if (isStringArray(body.designReferenceUrls)) {
    args.designReferenceUrls =
      body.designReferenceUrls.filter(isPublicReferenceUrl)
  }
  if (typeof body.designReferenceNotes === 'string') {
    args.designReferenceNotes = body.designReferenceNotes
  }
  if (typeof body.designReferenceUrl === 'string') {
    args.designReferenceUrl = validateMoodboardReferenceUrl(
      body.designReferenceUrl,
    )
  }
  const acquisitionUtm = sanitizeUtm(body.utm)
  if (acquisitionUtm) args.acquisitionUtm = acquisitionUtm
  if (typeof body.cloneUrl === 'string') {
    args.cloneUrl = body.cloneUrl
  }
  if (typeof body.engineVersion === 'string') {
    args.engineVersion = body.engineVersion
  }
  if (body.isDraft === true) {
    args.isDraft = true
  }
  if (typeof body.makePrivate === 'boolean') {
    args.makePrivate = body.makePrivate
  }
  return args
}

const VALID_PROMPT_STYLES = ['simple', 'art-director', 'custom'] as const
type PromptStyle = (typeof VALID_PROMPT_STYLES)[number]

function parsePromptStyle(value: unknown): PromptStyle | undefined {
  return typeof value === 'string' &&
    VALID_PROMPT_STYLES.includes(value as PromptStyle)
    ? (value as PromptStyle)
    : undefined
}

function parseCustomSystemPrompt(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed || undefined
}

function isSessionCreateResult(value: unknown): value is SessionCreateResult {
  return (
    typeof value === 'object' &&
    value !== null &&
    'sessionId' in value &&
    typeof value.sessionId === 'string' &&
    value.sessionId.length > 0
  )
}

export async function createSessionCreateResponse(
  request: Request,
  clientOverride?: SessionCreateClient,
): Promise<Response> {
  if (request.headers.has('origin') && !isAllowedAppOrigin(request)) {
    return json({ error: 'Origin is not allowed.' }, { status: 403 })
  }

  const respond = (body: unknown, init?: ResponseInit) =>
    json(body, {
      ...init,
      headers: new Headers([
        ...Object.entries(corsHeadersFor(request)),
        ...Array.from(new Headers(init?.headers).entries()),
      ]),
    })
  const contentType = request.headers
    .get('content-type')
    ?.split(';', 1)[0]
    ?.trim()
    .toLowerCase()
  if (request.headers.has('origin') && contentType !== 'application/json') {
    return respond(
      { error: 'Content-Type must be application/json.' },
      { status: 415 },
    )
  }

  // Pipeline progress pointer for cause-aware logging. Declared in the
  // function scope (not the `try`) so the `catch` below can read which step
  // the failure escaped from. Each awaited step sets it to its own name
  // before running; `null` until a step has tagged it.
  let failureStage: SessionCreateFailureStage | null = null

  try {
    const body = await readJsonBody(request)
    const clientIpHash = hashClientIp(getClientIp(request))

    const client = clientOverride ?? createRuntimeConvexHttpClient()
    const token = getBearerToken(request)
    if (token !== null) client.setAuth?.(token)

    // The public launch control sits before all admission work, including
    // speculative drafts, so a paused production cannot create sessions or
    // spend moderation/rate-limit capacity. Tests may supply a mutation-only
    // client override; production's Convex HTTP client always has `query`.
    // This check is non-critical: if the query fails (network blip, Convex
    // cold start, timeout), session creation proceeds — a failed status check
    // must not block the user. The pause is opt-in, not a safety gate.
    let launchStatus: { enabled?: boolean } | undefined
    try {
      launchStatus = client.query
        ? await client.query(api.launchControl.getStatus, {})
        : undefined
    } catch {
      createLogger('session-create').warn(
        'launch_control_status_check_failed',
        {},
      )
    }
    if (launchStatus?.enabled === true) {
      return respond(
        {
          code: 'PUBLIC_LAUNCH_PAUSED',
          error:
            'New Ship Fast builds are temporarily paused while we prepare the next launch.',
        },
        { status: 503, headers: { 'Retry-After': '3600' } },
      )
    }

    // Rate limit: 30 non-draft session creations per 5 minutes per IP.
    // This is the primary generation entry point — without this, an attacker
    // could spam session creation requests to exhaust Convex function calls
    // before the server-side quota check kicks in. Speculative draft creations
    // are excluded: drafts are exploratory, TTL'd after 15 minutes, and never
    // start generation — they are already excluded from every Convex quota
    // count (see loadGenerationAdmission in
    // convex/lib/session_creation_helpers.ts).
    //
    // Drafts skip THIS budget, but they no longer skip admission entirely:
    // `isDraft` is a client-supplied boolean, so "excluded from the limit"
    // read as "set one flag and the limit is gone". They now spend a separate,
    // much larger draft budget, which leaves speculative prefetching untouched
    // while still bounding an anonymous caller's ability to mint Convex rows.
    const createLimitOk =
      body.isDraft === true
        ? checkRateLimit(
            clientIpHash,
            sessionDraftCreateHits,
            200,
            5 * 60 * 1000,
          )
        : checkRateLimit(clientIpHash, sessionCreateHits, 30, 5 * 60 * 1000)
    if (!createLimitOk) {
      return respond(
        { error: 'Too many generation requests. Please try again later.' },
        { status: 429 },
      )
    }

    const args = parseCreateSessionArgs(body, clientIpHash, request)

    // Deterministic fixture mode — the `generation.deterministic` flag. When
    // it resolves on, the request short-circuits HERE: a synthetic `det-`
    // session id is returned and nothing else runs — no language classifier,
    // no moderation, no session row, no engine. The /generate/<det-id> route
    // renders the fixed waterfall-hero site client-side, so the whole run is
    // token-free and writes nothing to the database. Off unless an admin
    // turns the flag on — the fixture is kept as a test harness, never a
    // default.
    const deterministicGenerationPromise = (async () => {
      try {
        return await client.query(api.featureFlags.isDeterministicGeneration, {
          secret: process.env.SHARE_BONUS_MUTATION_SECRET,
          default: false,
        })
      } catch (error) {
        createLogger('session-create').warn('deterministic_flag_read_failed', {
          error: error instanceof Error ? error.message : String(error),
        })
        return false
      }
    })()

    if (await deterministicGenerationPromise) {
      return respond({ sessionId: createDeterministicSessionId() })
    }

    // `preferredLanguage` empty = the client submitted before Jev's verdict
    // landed (autofill+instant-submit, paste+Enter, speculative draft). The
    // user may still have wanted non-English output, so resolve it here.
    // An explicit pick or a landed verdict arrives as a code and is trusted
    // as-is — it is never re-judged.
    if (args.preferredLanguage === '') {
      args.preferredLanguage = await resolvePromptLanguage(args.prompt)
    }

    // A Moodboard URL is never treated as a clone URL and never reaches the
    // generator as a raw reference. Capture failure is non-fatal: normal
    // generation proceeds, with an explicit persisted availability state.
    if (args.designReferenceUrl !== undefined) {
      try {
        const extracted = await extractMoodboardStyleBrief(
          args.designReferenceUrl,
          request.signal,
        )
        args.designReferenceUrl = extracted.finalUrl
        args.moodboard = extracted.profile
        args.moodboardExtractionStatus = 'ready'
      } catch (error) {
        args.moodboardExtractionStatus = 'unavailable'
        createLogger('session-create').warn('moodboard_capture_unavailable', {
          error: error instanceof Error ? error.message : String(error),
        })
      }
    }

    // A non-draft request with no prompt can never generate anything; without
    // this guard it falls through to the Convex mutation, whose rejection
    // surfaces as a generic 500 instead of a client error.
    if (body.isDraft !== true && args.prompt.trim() === '') {
      return respond({ error: 'Prompt is required.' }, { status: 400 })
    }

    // Server-side prompt length guard. The client enforces MAX_PROMPT_LENGTH
    // in the textarea and submit handler, but a bypassed client (curl,
    // tampered JS) could send an unbounded prompt straight to Convex and the
    // engine. Reject before the mutation to protect both.
    if (args.prompt.length > MAX_PROMPT_LENGTH) {
      return respond(
        {
          error: `Prompt is too long (${args.prompt.length} chars). Please keep it under ${MAX_PROMPT_LENGTH} characters.`,
        },
        { status: 400 },
      )
    }

    // Content moderation: run the safeguard model on the prompt and all
    // user-supplied text fields before creating the session. This catches
    // XSS payloads, prompt injection, and harmful content at the entry point
    // — the same classifier that clone/rewrite/translate use. Drafts are
    // also moderated: a draft that survives to promotion would bypass this
    // check otherwise.
    try {
      const moderationFields: Record<string, unknown> = {
        prompt: args.prompt,
      }
      if (args.designReferenceNotes) {
        moderationFields.designReferenceNotes = args.designReferenceNotes
      }
      if (args.designReferenceUrls) {
        moderationFields.designReferenceUrls = args.designReferenceUrls
      }
      if (args.cloneUrl) {
        moderationFields.cloneUrl = args.cloneUrl
      }
      failureStage = 'moderation'
      await enforceUserInputModeration({
        anonymousClientId: args.anonymousClientId,
        bearerToken: token,
        clientIpHash,
        fields: moderationFields,
        surface: 'session_create',
      })
    } catch (error) {
      const response = moderationErrorResponse(error)
      if (response) return response
      throw error
    }

    // Prompt-style overrides (including a caller-supplied system prompt) are a
    // playground tool, so they are honoured only for a verified admin (#311).
    // Everyone else gets the production prompt, as if no style were sent. The
    // JWT check runs only when a style is actually requested.
    const requestedPromptStyle = parsePromptStyle(body.promptStyle)
    const promptStyle =
      requestedPromptStyle !== undefined &&
      token !== null &&
      (await verifyClerkJwtAndGetAdminIdentity(token))?.isAdmin === true
        ? requestedPromptStyle
        : undefined
    // This independent read overlaps session creation. Start only after
    // moderation, and skip drafts/explicit styles. It may finish after a
    // rejected create or spend admission; it never dispatches generation.
    const productionPromptPromise =
      args.isDraft !== true && promptStyle === undefined
        ? (async () => {
            try {
              return await client.query(
                api.featureFlags.getGenerationSystemPrompt,
                {
                  secret: process.env.SHARE_BONUS_MUTATION_SECRET,
                },
              )
            } catch (error) {
              createLogger('session-create').warn(
                'production_prompt_flag_read_failed',
                {
                  error: error instanceof Error ? error.message : String(error),
                },
              )
              return ''
            }
          })()
        : Promise.resolve('')

    let result: unknown
    try {
      try {
        failureStage = 'session_create_mutation'
        result = await client.mutation(api.sessions.create, args)
      } catch (mutationError) {
        // If Convex rejects the auth token (InvalidAuthHeader), retry without
        // auth so a signed-in user whose Clerk convex template is misconfigured
        // still gets an anonymous session instead of a 500.
        if (
          mutationError instanceof Error &&
          /InvalidAuthHeader/i.test(mutationError.message)
        ) {
          const anonClient = createRuntimeConvexHttpClient()
          result = await anonClient.mutation(api.sessions.create, args)
        } else {
          throw mutationError
        }
      }
    } catch (error) {
      // The rethrow lands in the handler's catch-all, where the tagged stage
      // tells the logs whether this was a Convex mutation failure, a
      // moderation failure, or a missing/invalid result.
      //
      // Only the create mutation can issue this retry signal: admission and
      // generation dispatch have not run, even if Convex committed the row.
      if (error instanceof ConvexHttpTimeoutError) {
        return respond(
          {
            code: 'SESSION_CREATE_TIMEOUT',
            error: 'Session creation timed out. Try again.',
          },
          { status: 504 },
        )
      }
      throw error
    }

    if (!isSessionCreateResult(result)) {
      // Convex acknowledged the request but returned no session id. The
      // generic 502 hides the cause, so log the shape of the mutation result.
      createLogger('session-create').error('session_create_result_invalid', {
        result: JSON.stringify(result).slice(0, 512),
      })
      return respond(
        { error: 'Generation could not start. Try again.' },
        { status: 502 },
      )
    }

    const anonymousOwnerSecret = args.anonymousOwnerSecret

    // Draft sessions are speculative: they exist only so the row is warm if the
    // user presses Generate, and they are hard-deleted by the TTL cron if they
    // are never promoted. Starting the engine here would run the full LLM
    // pipeline for a prompt nobody submitted, which is the single most
    // expensive thing this route can do. Generation starts on promotion, when
    // the client re-posts the same workspace with `isDraft: false`.
    if (args.isDraft !== true) {
      // Global model-spend admission, immediately before the engine dispatch.
      // The session row already exists at this point; the client sees the
      // 503 and the row is never promoted into a generation.
      const spend = admitModelCall()
      if (!spend.allowed) return modelSpendBlockedResponse()

      const clientCustomPrompt = parseCustomSystemPrompt(
        body.customSystemPrompt,
      )

      // The live admin snapshot is read only when no explicit style was
      // requested. Its failure retains the existing built-in default fallback.
      const productionPrompt = await productionPromptPromise

      // Resolve the final prompt:
      // - Explicit playground request (promptStyle + customSystemPrompt) wins
      // - Production prompt flag is used when no explicit style is sent
      // - Empty flag = built-in default (art-director)
      const finalPromptStyle =
        promptStyle ?? (productionPrompt ? 'custom' : undefined)
      const finalCustomPrompt =
        promptStyle === 'custom'
          ? clientCustomPrompt
          : productionPrompt || undefined

      // Warm introImageUrls right now — the intro loader is already on the
      // client's screen, and the sooner the candidate URLs land the sooner
      // the browser starts caching the photos it fades in (and later reuses
      // in the preview). The engine republishes its own refined list once
      // its media lookup resolves; last write wins.
      void prefetchIntroPhotoUrls(args.prompt)
        .then((imageUrls) =>
          imageUrls.length > 0
            ? client.mutation(api.sessions.setGenerationIntroImagesPublic, {
                sessionId: result.sessionId,
                anonymousOwnerSecret,
                imageUrls,
              })
            : null,
        )
        .catch(() => {})

      // Session admitted — kick off generation on the VPS (warm Node process).
      // Fire-and-forget: the client subscribes to getGenerationView on Convex
      // and sees progress reactively. No data flows through the client.
      void startVpsGeneration({
        sessionId: result.sessionId,
        anonymousOwnerSecret,
        bearerToken: token,
        appOrigin: new URL(request.url).origin,
        ...(finalPromptStyle !== undefined
          ? { promptStyle: finalPromptStyle }
          : {}),
        ...(finalPromptStyle === 'custom' && finalCustomPrompt !== undefined
          ? { customSystemPrompt: finalCustomPrompt }
          : {}),
      }).catch((error) => {
        createLogger('session-create').error('vps_generation_failed', {
          sessionId: result.sessionId,
          error: error instanceof Error ? error.message : String(error),
        })
      })
    }

    return respond(result)
  } catch (error) {
    if (error instanceof SyntaxError) {
      return respond(
        { error: 'Request body must be valid JSON.' },
        { status: 400 },
      )
    }
    if (
      error instanceof Error &&
      error.message === 'Request body must be a JSON object.'
    ) {
      return respond({ error: error.message }, { status: 400 })
    }
    if (
      error instanceof Error &&
      error.message === REQUEST_BODY_TOO_LARGE_ERROR
    ) {
      return respond({ error: error.message }, { status: 413 })
    }
    if (
      error instanceof Error &&
      (error.message.startsWith('Moodboard URL') ||
        error.message.startsWith('Blocked URL'))
    ) {
      return respond({ error: error.message }, { status: 400 })
    }
    const payload = errorPayload(error)
    if (
      payload.status >= 500 &&
      !('code' in payload.body && payload.body.code === 'PUBLIC_LAUNCH_PAUSED')
    ) {
      // `stage` is the pipeline pointer: which awaited step (moderation, the
      // Convex mutation, or a missing/invalid result) produced the failure.
      // `null` means the error escaped before any step tagged the request.
      createLogger('session-create').error('unhandled_error', {
        stage: failureStage,
        error: error instanceof Error ? error.message : String(error),
        name: error instanceof Error ? error.name : typeof error,
        stack: error instanceof Error ? error.stack : undefined,
      })
    }
    return respond(payload.body, {
      status: payload.status,
      ...('headers' in payload ? { headers: payload.headers } : {}),
    })
  }
}

export const createSessionCreatePreflightResponse = (
  request: Request,
): Response => {
  if (!request.headers.has('origin') || !isAllowedAppOrigin(request)) {
    return json({ error: 'Origin is not allowed.' }, { status: 403 })
  }
  return new Response(null, { status: 204, headers: corsHeadersFor(request) })
}
