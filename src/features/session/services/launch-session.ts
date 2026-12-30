/**
 * Shared session-launch logic — the single source of truth for creating a
 * generation session and navigating to it.
 *
 * Both the homepage (`usePromptHomeController`) and the dashboard siderail
 * new-thread flow (`useSiderailNewThreadController`) compose this module so
 * that behaviour changes in one place propagate everywhere.
 */

import {
  buildCreateSessionPayload,
  createAnonymousClientId,
  createSessionWorkspaceKey,
  toSessionCreateRequestInit,
} from '@/features/session/services/session-create-payload'
import type { BuildCreateSessionPayloadInput } from '@/features/session/services/session-create-payload'
import {
  createAnonymousOwnerSecret,
  persistAnonymousOwnerSecret,
} from '@/features/session/services/anonymous-owner-secret'
import { getReferralAuthToken } from '@/features/referrals/lib/referral-client'
import { normalizePromptDraft } from '@/features/home/services/home-prompts'
import { getCustomSystemPrompt } from '@/lib/home/prompt-style'
import { AppError } from '@/shared/errors/app-error'

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

export const CREATE_SESSION_TIMEOUT_MS = 12_000
export const CREATE_SESSION_RETRY_DELAY_MS = 450
export const MIN_LAUNCH_FEEDBACK_MS = 500
export const SPECULATIVE_COMPLETED_FINGERPRINT_LIMIT = 8

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type CreateSessionPayload = ReturnType<typeof buildCreateSessionPayload>

export type RunSubmitOptions = Partial<
  Pick<
    BuildCreateSessionPayloadInput,
    | 'prompt'
    | 'preferredLanguage'
    | 'designReferenceUrl'
    | 'designReferenceUrls'
    | 'designReferenceNotes'
    | 'moodboard'
    | 'cloneUrl'
    | 'makePrivate'
    | 'promptStyle'
    | 'customSystemPrompt'
  >
>

export type CreateSessionResult = {
  sessionId: string
  cached?: boolean
  cloned?: boolean
  reused?: boolean
}

type CreateSessionErrorResult = {
  code?: unknown
  error?: unknown
}

export type LaunchErrorAction = 'share' | 'sign-in' | 'upgrade'

export type SessionLaunch = {
  anonymousOwnerSecret: string
  fingerprint: string
  payload: CreateSessionPayload
}

export type SpeculativeGeneration = SessionLaunch & {
  request: Promise<CreateSessionResult>
  /** Aborts the draft create — and with it the model calls it triggers. */
  abort: () => void
}

export type CachedSpeculativeSession = {
  fingerprint: string
  sessionId: string
  anonymousOwnerSecret: string
  workspace: string
  preferredLanguage: string
}

// ---------------------------------------------------------------------------
// Error classification — shared by all callers
// ---------------------------------------------------------------------------

class SessionCreateTimeoutError extends Error {}
class UpgradeAdmissionError extends AppError {}
class ShareAdmissionError extends AppError {}
class SignInAdmissionError extends AppError {}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

export function admissionErrorFromResponse(data: unknown): AppError | null {
  if (!isRecord(data) || typeof data.error !== 'string') return null
  if (data.code === 'PUBLIC_LAUNCH_PAUSED') {
    window.dispatchEvent(new Event('ship-fast:public-launch-paused'))
    return new AppError('INTEGRATION_UNAVAILABLE', data.error)
  }
  if (data.code === 'AUTH_REQUIRED') {
    return new AppError('UNAUTHENTICATED', data.error)
  }
  if (data.code === 'QUOTA_EXCEEDED' || data.code === 'IP_QUOTA_EXCEEDED') {
    return new UpgradeAdmissionError('QUOTA_EXCEEDED', data.error)
  }
  if (data.code === 'AUTH_DAILY_LIMIT_REACHED') {
    return new UpgradeAdmissionError('DAILY_LIMIT_REACHED', data.error)
  }
  if (data.code === 'ANON_DAILY_LIMIT_REACHED') {
    return new ShareAdmissionError('DAILY_LIMIT_REACHED', data.error)
  }
  if (data.code === 'ANON_DAILY_EXHAUSTED') {
    return new SignInAdmissionError('DAILY_LIMIT_REACHED', data.error)
  }
  if (data.code === 'CONTENT_POLICY') {
    return new AppError('VALIDATION_ERROR', data.error)
  }
  if (
    data.code === 'CONTENT_MODERATION_UNAVAILABLE' ||
    data.code === 'SAFETY_REVIEW_INCOMPLETE'
  ) {
    return new AppError('INTEGRATION_UNAVAILABLE', data.error)
  }
  return null
}

/**
 * Maps a thrown error from the launch flow to a user-facing message and
 * optional action. Both the homepage and the siderail use this so error
 * presentation stays consistent.
 */
export function classifyLaunchError(error: unknown): {
  message: string
  action: LaunchErrorAction | undefined
  isPublicServerError: boolean
} {
  const isPublicServerError =
    error instanceof AppError &&
    (error.code === 'UNAUTHENTICATED' ||
      error.code === 'QUOTA_EXCEEDED' ||
      error.code === 'DAILY_LIMIT_REACHED' ||
      error.code === 'VALIDATION_ERROR' ||
      error.code === 'INTEGRATION_UNAVAILABLE')
  if (isPublicServerError) {
    const action =
      error instanceof UpgradeAdmissionError
        ? 'upgrade'
        : error instanceof ShareAdmissionError
          ? 'share'
          : error instanceof SignInAdmissionError
            ? 'sign-in'
            : undefined
    return { message: error.message, action, isPublicServerError }
  }
  // Surface server-provided messages (e.g. "Origin is not allowed.") instead
  // of masking them with the generic fallback. Network/timeout errors have
  // non-user-friendly messages, so those still get the generic text.
  if (error instanceof Error && !isNetworkOrTimeoutError(error)) {
    return {
      message: error.message,
      action: undefined,
      isPublicServerError: false,
    }
  }
  const timedOut =
    error instanceof Error && error.message === 'create_session_timeout'
  return {
    message: timedOut
      ? 'Generation took too long to start. Try again.'
      : 'Generation could not start — the network request failed. Try again.',
    action: undefined,
    isPublicServerError: false,
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const NETWORK_ERROR_PATTERNS = [
  'create_session_timeout',
  'Failed to fetch',
  'NetworkError',
  'network request failed',
  'Load failed',
  'fetch failed',
]

function isNetworkOrTimeoutError(error: Error): boolean {
  const message = error.message
  return NETWORK_ERROR_PATTERNS.some((pattern) =>
    message.toLowerCase().includes(pattern.toLowerCase()),
  )
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms)
  })
}

export async function waitForMinimumLaunchFeedback(
  startedAt: number,
): Promise<void> {
  const remainingMs = MIN_LAUNCH_FEEDBACK_MS - (Date.now() - startedAt)
  if (remainingMs > 0) await delay(remainingMs)
}

async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
): Promise<T> {
  return await new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      reject(new Error('create_session_timeout'))
    }, timeoutMs)

    promise.then(
      (value) => {
        window.clearTimeout(timer)
        resolve(value)
      },
      (error) => {
        window.clearTimeout(timer)
        reject(error)
      },
    )
  })
}

function isRetryableCreateSessionError(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  return (
    error instanceof SessionCreateTimeoutError ||
    error.message === 'create_session_timeout' ||
    error.name === 'NetworkError' ||
    /\b(?:network|failed to fetch|fetch failed|temporarily unavailable)\b/i.test(
      error.message,
    )
  )
}

// ---------------------------------------------------------------------------
// Session launch building blocks
// ---------------------------------------------------------------------------

export async function createSessionWithRetry<Payload, Result>(
  createSession: (payload: Payload) => Promise<Result>,
  payload: Payload,
): Promise<Result> {
  let lastError: unknown

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return await withTimeout(
        createSession(payload),
        CREATE_SESSION_TIMEOUT_MS,
      )
    } catch (error) {
      lastError = error
      if (attempt === 1 || !isRetryableCreateSessionError(error)) break
      await delay(CREATE_SESSION_RETRY_DELAY_MS)
    }
  }

  throw lastError
}

export async function createSessionFromHttp(
  payload: CreateSessionPayload,
  signal?: AbortSignal,
): Promise<CreateSessionResult> {
  const token = await getReferralAuthToken()
  // The owner secret is split out of the body into the canonical header.
  const { body, headers: ownerHeaders } = toSessionCreateRequestInit(payload)
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...ownerHeaders,
  }
  if (token) headers.Authorization = `Bearer ${token}`
  const response = await fetch('/api/sessions/create', {
    method: 'POST',
    headers,
    body,
    ...(signal ? { signal } : {}),
  })

  const contentType = response.headers?.get('content-type') ?? ''
  const isHtml = contentType.includes('text/html')
  const data = isHtml
    ? null
    : ((await response.json().catch(() => null)) as
        | CreateSessionResult
        | CreateSessionErrorResult
        | null)

  const hasSessionId =
    data !== null &&
    'sessionId' in data &&
    typeof data.sessionId === 'string' &&
    data.sessionId.trim() !== ''

  if (response.ok && hasSessionId) return data as CreateSessionResult

  const admissionError = admissionErrorFromResponse(data)
  if (admissionError) throw admissionError
  const serverMessage =
    data !== null &&
    'error' in data &&
    typeof data.error === 'string' &&
    data.error
      ? data.error
      : null
  if (
    response.status === 504 &&
    data !== null &&
    'code' in data &&
    data.code === 'SESSION_CREATE_TIMEOUT'
  ) {
    throw new SessionCreateTimeoutError(
      serverMessage ?? 'Session creation timed out. Try again.',
    )
  }
  if (serverMessage) throw new Error(serverMessage)
  // No usable body — carry the status so the failure is identifiable from a
  // screenshot alone instead of collapsing into the generic sentence that a
  // client-side timeout also produces.
  throw new Error(
    `Generation could not start (HTTP ${response.status}). Try again.`,
  )
}

async function publishDraftSessionFromHttp(
  payload: CreateSessionPayload,
): Promise<CreateSessionResult> {
  return await createSessionFromHttp({ ...payload, isDraft: false })
}

export const getGeneratedSessionPath = (sessionId: string): string =>
  `/generate/${encodeURIComponent(sessionId)}/`

/** The normalised inputs that decide whether two launches are the same one. */
function sessionLaunchInputs(
  opts: RunSubmitOptions | undefined,
  fallbackPrompt: string,
) {
  return {
    cloneUrl: (opts?.cloneUrl ?? '').trim(),
    designReferenceUrl: (opts?.designReferenceUrl ?? '').trim(),
    designReferenceNotes: (opts?.designReferenceNotes ?? '').trim(),
    designReferenceUrls: (opts?.designReferenceUrls ?? [])
      .map((url) => url.trim())
      .filter(Boolean)
      .slice(0, 4),
    moodboard: opts?.moodboard,
    // `null` = submitted before the classifier verdict landed — the server
    // resolves the language via Jev. Never collapse it to 'en' here.
    preferredLanguage: opts?.preferredLanguage?.trim() || null,
    prompt: normalizePromptDraft(opts?.prompt ?? fallbackPrompt),
  }
}

/**
 * Identity of a session launch. Speculation and submit must agree on this or
 * the draft that was already paid for cannot be recognised and reused.
 */
export function sessionFingerprint(
  opts: RunSubmitOptions | undefined,
  fallbackPrompt: string,
): string {
  return JSON.stringify(sessionLaunchInputs(opts, fallbackPrompt))
}

export function createSessionLaunch(
  opts: RunSubmitOptions | undefined,
  fallbackPrompt: string,
  isDraft = false,
): SessionLaunch {
  const inputs = sessionLaunchInputs(opts, fallbackPrompt)
  const {
    cloneUrl,
    designReferenceUrl,
    designReferenceNotes,
    designReferenceUrls,
    moodboard,
    preferredLanguage,
    prompt,
  } = inputs
  const fingerprint = JSON.stringify(inputs)
  const anonymousOwnerSecret = createAnonymousOwnerSecret()
  const anonymousClientId = createAnonymousClientId(window.localStorage)
  const workspace = createSessionWorkspaceKey()

  return {
    anonymousOwnerSecret,
    fingerprint,
    payload: buildCreateSessionPayload({
      prompt,
      preferredLanguage,
      anonymousOwnerSecret,
      anonymousClientId,
      workspace,
      designReferenceUrl,
      designReferenceUrls,
      designReferenceNotes,
      moodboard,
      cloneUrl,
      isDraft,
      makePrivate: opts?.makePrivate,
      // Ordinary launches defer to the live admin prompt; playground callers
      // can still select an explicit style.
      promptStyle: opts?.promptStyle,
      // Only carry the custom prompt when the style is actually 'custom',
      // so a stale stored value never leaks into a simple/art-director run.
      customSystemPrompt:
        opts?.promptStyle === 'custom'
          ? (opts?.customSystemPrompt ?? getCustomSystemPrompt())
          : undefined,
    }),
  }
}

// ---------------------------------------------------------------------------
// Launch orchestration — the single entry point for "create + navigate"
// ---------------------------------------------------------------------------

export type LaunchSessionOptions = {
  /** The prompt text to generate from. */
  prompt: string
  /** BCP-47 language code, or `null` when no verdict/pick existed at submit. */
  preferredLanguage: string | null
  /** Optional design references, clone URL, privacy flag. */
  opts?: Omit<RunSubmitOptions, 'prompt' | 'preferredLanguage'>
  /**
   * Navigate to the generated session route. Called with the sessionId.
   * If it throws, `launchSession` falls back to `window.location.assign`.
   */
  navigate: (sessionId: string) => Promise<void> | void
  /** Optional in-flight speculative generation to reuse. */
  speculativeGeneration?: SpeculativeGeneration | null
  /** Optional cached speculative session (from localStorage) to reuse. */
  cachedSpeculative?: CachedSpeculativeSession | null
  /**
   * Called after the session is created (or reused) but before navigation.
   * The caller can use this to clear prompt state, caches, etc.
   */
  onSessionCreated?: (result: CreateSessionResult) => void
}

export type LaunchSessionResult = {
  sessionId: string
  result: CreateSessionResult
  launch: SessionLaunch
}

/**
 * Creates a generation session (or reuses a speculative/cached one) and
 * navigates to the generated route. This is the single source of truth —
 * both the homepage and the dashboard siderail call this.
 *
 * Throws on failure; the caller is responsible for error state via
 * `classifyLaunchError`.
 */
export async function launchSession(
  options: LaunchSessionOptions,
): Promise<LaunchSessionResult> {
  const { prompt, preferredLanguage, opts, navigate, onSessionCreated } =
    options

  const launch = createSessionLaunch(
    { prompt, preferredLanguage, ...opts },
    prompt,
  )

  const speculativeGeneration = options.speculativeGeneration ?? null
  const cachedSpeculative = options.cachedSpeculative ?? null

  // Match speculative / cached sessions for reuse.
  const pending = speculativeGeneration
  const matchedSpeculative =
    pending?.fingerprint === launch.fingerprint ? pending : null
  if (matchedSpeculative === null) pending?.abort()

  const cachedSessionMatch =
    cachedSpeculative !== null &&
    cachedSpeculative.fingerprint === launch.fingerprint

  const result = cachedSessionMatch
    ? ({
        sessionId: cachedSpeculative!.sessionId,
        cached: true,
        reused: true,
      } satisfies CreateSessionResult)
    : await (matchedSpeculative?.request ??
        createSessionWithRetry(createSessionFromHttp, launch.payload))

  const sessionId = result.sessionId
  if (!sessionId || typeof sessionId !== 'string' || !sessionId.trim()) {
    throw new Error('Session creation returned no session id.')
  }

  const isOwnedCachedClone = result.cached === true && result.cloned === true

  // Promote the draft session (flip isDraft → false) so it becomes a real
  // session and the TTL cleanup cron doesn't delete it.
  if (cachedSessionMatch) {
    const promotePayload = {
      ...launch.payload,
      workspace: cachedSpeculative!.workspace,
      anonymousOwnerSecret: cachedSpeculative!.anonymousOwnerSecret,
    }
    void publishDraftSessionFromHttp(promotePayload).catch((error: unknown) => {
      // Fire-and-forget by design (promotion must not add latency to
      // launch), but a swallowed failure here means the session stays
      // isDraft and the TTL cleanup cron deletes it — log so it's at
      // least visible instead of silently disappearing.
      console.error('[launch-session] draft promotion failed', error)
    })
  } else if (matchedSpeculative !== null && result.cached !== true) {
    void publishDraftSessionFromHttp(matchedSpeculative.payload).catch(
      (error: unknown) => {
        console.error('[launch-session] draft promotion failed', error)
      },
    )
  }

  if (result.cached !== true || isOwnedCachedClone || cachedSessionMatch) {
    try {
      persistAnonymousOwnerSecret(
        window.localStorage,
        sessionId,
        cachedSessionMatch
          ? cachedSpeculative!.anonymousOwnerSecret
          : (matchedSpeculative?.anonymousOwnerSecret ??
              launch.anonymousOwnerSecret),
      )
    } catch {
      // Storage can be blocked; session launch should still continue.
    }
  }

  onSessionCreated?.(result)

  try {
    await navigate(sessionId)
  } catch {
    window.location.assign(getGeneratedSessionPath(sessionId))
  }

  return { sessionId, result, launch }
}
