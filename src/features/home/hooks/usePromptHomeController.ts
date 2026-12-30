import { useNavigate, useRouter } from '@tanstack/react-router'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from 'convex/react'

import {
  examplePrompts,
  normalizePromptDraft,
} from '@/features/home/services/home-prompts'
import { usePromptLanguage } from '@/features/home/hooks/usePromptLanguage'
import { usePromptCompletion } from '@/features/home/hooks/use-prompt-completion'
import {
  captureLogRocketException,
  trackLogRocketEvent,
} from '@/features/logrocket/client/logrocket-init'
import {
  clearPromptSessionCache,
  readPromptSessionCache,
  updatePromptInCache,
  updateSessionInCache,
} from '@/features/home/services/prompt-session-cache'
import { useOptionalAuth } from '@/shared/auth/use-optional-auth'
import { MAX_PROMPT_LENGTH } from '@/lib/home/constants'
import { isSubmittablePrompt } from '@/lib/home/prompt-admission'
import {
  classifyLaunchError,
  createSessionFromHttp,
  createSessionLaunch,
  createSessionWithRetry,
  type LaunchErrorAction,
  launchSession,
  type RunSubmitOptions,
  type SpeculativeGeneration,
  type CachedSpeculativeSession,
  sessionFingerprint,
  waitForMinimumLaunchFeedback,
  SPECULATIVE_COMPLETED_FINGERPRINT_LIMIT,
} from '@/features/session/services/launch-session'
import { AppError } from '@/shared/errors/app-error'
import { withViewTransition } from '@/lib/view-transition'
import { rememberGenerationLaunchHandoff } from '@/features/session/services/generation-launch-handoff'
import {
  beginGenerationLaunchTiming,
  bindGenerationLaunchTimingSession,
  recordGenerationLaunchPhase,
} from '@/features/session/services/generation-launch-timing'
import { rememberShareLanguage } from '@/features/home/services/share-language'
import {
  incrementOptimisticQuota,
  isQuotaExhausted,
  useAuthUserStore,
} from '@/shared/auth/auth-user-store'
import { api } from '../../../../convex/_generated/api'

export type PromptHomeErrorAction = LaunchErrorAction

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

/** Jev completion probability at or above this starts speculative generation. */
const SPECULATION_COMPLETE_PROBABILITY = 0.7

export const usePromptHomeController = () => {
  const navigate = useNavigate()
  const router = useRouter()
  const { isSignedIn } = useOptionalAuth()
  const [prompt, setPromptState] = useState('')
  // Quota is read from the centralized user store (Legend-State), fed by the
  // single `useQuotaSync` subscription mounted at the app root. No local
  // useState mirror — the store is the source of truth and auto-persists to
  // localStorage for no-flash reloads.
  const authUser = useAuthUserStore()
  const quotaRemaining = authUser.quotaRemaining.get()
  const quotaLimit = authUser.quotaDailyLimit.get()
  const isAnonymousQuota = authUser.quotaIsAnonymous.get()
  const quotaPeriod = authUser.quotaPeriod.get()
  const quotaLoading = authUser.quotaLoading.get()
  const quotaShareBonusClaimed = authUser.quotaShareBonusClaimed.get()
  // The Jev classification is the speculative-generation gate: its
  // `completion.confidence` is the model's probability that the user has
  // finished writing the prompt on screen. When no verdict exists for the
  // current text — still typing, inside the throttle window, or the
  // classifier unreachable — the on-device completion model decides instead.
  const completion = usePromptCompletion(prompt)
  const language = usePromptLanguage(prompt)
  const { classification, preferredLanguage, submittedLanguage } = language
  const [errorMessage, setErrorMessage] = useState<string>()
  const [errorAction, setErrorAction] = useState<PromptHomeErrorAction>()
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [shareBonusClaimed, setShareBonusClaimed] = useState(false)
  // Track the last generated session ID so the share panel can link to
  // the deployed site. Read from localStorage on mount; updated when a
  // new session is created.
  const [lastSessionId, setLastSessionId] = useState<string | null>(null)
  const submitInFlightRef = useRef(false)
  const shareBonusClaimedRef = useRef(false)
  const shareBonusHydratedRef = useRef(false)
  const shareBonusRefreshInFlightRef = useRef<Promise<void> | null>(null)
  const shareBonusClaimInFlightRef = useRef<Promise<void> | null>(null)
  const speculativeGenerationRef = useRef<SpeculativeGeneration | null>(null)
  const completedSpeculativeFingerprintsRef = useRef<string[]>([])
  // A speculative session restored from localStorage on mount. When the user
  // hits Generate with a matching fingerprint, we navigate to this session
  // instead of creating a new one — preventing duplicate draft sessions on
  // reload.
  const cachedSpeculativeRef = useRef<CachedSpeculativeSession | null>(null)
  // Tracks whether a session was launched — used to clear the prompt from
  // localStorage on unmount so returning to the home page doesn't show
  // the old prompt (which would appear "concatenated" with new typing).
  const sessionStartedRef = useRef(false)

  const preloadGenerationRoute = useCallback(
    (sessionId: string) => {
      void router
        .preloadRoute({
          to: '/generate/$sessionId/$',
          params: { sessionId },
        })
        .catch(() => undefined)
    },
    [router],
  )

  // On mount: hydrate the cached speculative session from localStorage. If a
  // valid cache entry exists with a sessionId, populate the completed-
  // fingerprints ref so speculative generation does NOT re-fire for the same
  // prompt on reload (which would create a duplicate draft session). Also
  // store the session info so runSubmit can navigate to it directly.
  useEffect(() => {
    try {
      const cache = readPromptSessionCache(window.localStorage)
      setPromptState(cache?.prompt ?? '')
      if (cache === null) return
      if (
        cache.sessionId !== undefined &&
        cache.fingerprint !== undefined &&
        cache.fingerprint !== '' &&
        cache.anonymousOwnerSecret !== undefined &&
        cache.workspace !== undefined
      ) {
        completedSpeculativeFingerprintsRef.current = [
          cache.fingerprint,
          ...completedSpeculativeFingerprintsRef.current,
        ].slice(-SPECULATIVE_COMPLETED_FINGERPRINT_LIMIT)
        cachedSpeculativeRef.current = {
          fingerprint: cache.fingerprint,
          sessionId: cache.sessionId,
          anonymousOwnerSecret: cache.anonymousOwnerSecret,
          workspace: cache.workspace,
          preferredLanguage: cache.preferredLanguage,
        }
      }
    } catch {
      // Storage may be blocked; non-critical.
    }
    // Read the last generated session ID so the share panel can fetch
    // its deployed URL + generation time.
    try {
      const id = window.localStorage.getItem('ship-fast:last-session-id')
      if (id) setLastSessionId(id)
    } catch {
      // Storage may be blocked; non-critical.
    }
  }, [])

  // Fetch the deployed URL + elapsed time for the last generated session.
  // Used by the share panel to link to the actual generated site.
  const shareSessionInfo = useQuery(
    api.sessions.getShareSessionInfo,
    lastSessionId ? { lookup: lastSessionId } : 'skip',
  )

  // On unmount: if a session was started, ensure the prompt cache is cleared
  // so returning to the home page doesn't show stale text that would appear
  // "concatenated" with new typing.
  useEffect(
    () => () => {
      if (sessionStartedRef.current) {
        try {
          clearPromptSessionCache(window.localStorage)
        } catch {
          // Storage may be blocked
        }
      }
    },
    [],
  )

  // bfcache restore: when the browser restores the page from the back-forward
  // cache, the frozen React state may still hold the old prompt even though
  // localStorage was cleared by runSubmit. Re-sync from the cache so the
  // textarea is empty after Generate → Back.
  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return
      try {
        const cache = readPromptSessionCache(window.localStorage)
        setPromptState(cache?.prompt ?? '')
        if (cache === null) {
          cachedSpeculativeRef.current = null
        }
      } catch {
        // Storage may be blocked; non-critical.
      }
    }
    window.addEventListener('pageshow', onPageShow)
    return () => window.removeEventListener('pageshow', onPageShow)
  }, [])

  // Clean up stale ready-session cache entries on mount.
  // These are no longer written, but old entries from previous visits
  // should be purged to free up localStorage space.
  useEffect(() => {
    try {
      const keysToRemove: string[] = []
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const key = window.localStorage.key(i)
        if (key?.startsWith('ship-fast:ready-session:v1:')) {
          keysToRemove.push(key)
        }
      }
      for (const key of keysToRemove) {
        window.localStorage.removeItem(key)
      }
    } catch {
      // Storage may be blocked; non-critical.
    }
  }, [])

  const refreshShareBonusStatus = useCallback(() => {
    if (shareBonusHydratedRef.current) return Promise.resolve()
    if (shareBonusRefreshInFlightRef.current) {
      return shareBonusRefreshInFlightRef.current
    }

    const request = (async () => {
      try {
        const resp = await fetch('/api/share-bonus')
        if (!resp.ok) return
        const data: unknown = await resp.json()
        if (!isRecord(data) || typeof data.claimed !== 'boolean') return
        shareBonusHydratedRef.current = true
        shareBonusClaimedRef.current = data.claimed
        setShareBonusClaimed(data.claimed)
      } catch {
        // Keep hydration retryable after network and parsing failures.
      } finally {
        shareBonusRefreshInFlightRef.current = null
      }
    })()
    shareBonusRefreshInFlightRef.current = request
    return request
  }, [])

  const claimShareBonus = useCallback((platform?: string) => {
    if (shareBonusClaimedRef.current) return Promise.resolve()
    if (shareBonusClaimInFlightRef.current) {
      return shareBonusClaimInFlightRef.current
    }

    const request = (async () => {
      try {
        const resp = await fetch('/api/share-bonus', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ platform }),
        })
        if (!resp.ok) return
        const data: unknown = await resp.json()
        if (!isRecord(data) || data.claimed !== true) return
        shareBonusHydratedRef.current = true
        shareBonusClaimedRef.current = true
        setShareBonusClaimed(true)
      } catch {
        // Leave the claim retryable after network and parsing failures.
      } finally {
        shareBonusClaimInFlightRef.current = null
      }
    })()
    shareBonusClaimInFlightRef.current = request
    return request
  }, [])

  const normalizedPrompt = useMemo(() => normalizePromptDraft(prompt), [prompt])

  // Quota is now live from the centralized `authUserStore$`, fed by the
  // single `useQuotaSync` subscription mounted at the app root. No local
  // sync effects needed here — the store updates in real-time.

  // Generate is never gated on the classifier. Waiting on it would make the
  // button feel broken while typing and dead during an outage; create-submit
  // remains the authoritative moderation boundary. The button enables once
  // the prompt is a substantive brief (prompt-admission.ts) — a content test,
  // never a character count, so dense scripts are not penalised.
  const canSubmit = isSubmittablePrompt(normalizedPrompt) && !isSubmitting

  /**
   * The draft worth minting right now, or `null` when there is none.
   *
   * Speculation costs a real session, so it runs only on positive evidence
   * about the exact text on screen: the on-device completion model says the
   * user is done, and any server verdict is not incoherent. A missing server
   * verdict does not block the draft; `sessions/create` remains the safety
   * authority before it performs model work.
   *
   * Speculation is also blocked when the user has no remaining quota —
   * matching the CTA's client-side paywall gate. Firing a draft session
   * for a user who cannot generate wastes a server call and a session.
   */
  const speculativeFingerprint = useMemo(() => {
    if (isSubmitting) return null
    const promptComplete =
      classification !== null
        ? classification.completion.confidence >=
          SPECULATION_COMPLETE_PROBABILITY
        : completion.complete
    if (!promptComplete) return null
    if (classification !== null && !classification.coherent) return null
    if (!normalizedPrompt) return null
    if (isSignedIn ? quotaRemaining === 0 : isQuotaExhausted()) return null
    return sessionFingerprint(
      { prompt: normalizedPrompt, preferredLanguage: submittedLanguage },
      normalizedPrompt,
    )
  }, [
    classification,
    completion.complete,
    isSignedIn,
    isSubmitting,
    normalizedPrompt,
    submittedLanguage,
    quotaRemaining,
  ])

  // One effect, one job: keep at most one draft in flight, for the current
  // fingerprint. Anything that changes the fingerprint tears the previous
  // attempt down through the cleanup, which aborts its request — so a
  // superseded draft stops costing money the moment it is superseded.
  //
  // `normalizedPrompt` and `preferredLanguage` are the fingerprint's only
  // ingredients, so they never change without it changing too: listing them
  // keeps the dependencies honest without causing a redundant re-run.
  useEffect(() => {
    const fingerprint = speculativeFingerprint
    if (fingerprint === null) return
    if (completedSpeculativeFingerprintsRef.current.includes(fingerprint)) {
      return
    }

    const launch = createSessionLaunch(
      { prompt: normalizedPrompt, preferredLanguage: submittedLanguage },
      normalizedPrompt,
      true,
    )
    const controller = new AbortController()
    const request = createSessionWithRetry(
      (payload) => createSessionFromHttp(payload, controller.signal),
      launch.payload,
    )
    const speculativeGeneration: SpeculativeGeneration = {
      ...launch,
      request,
      abort: () => controller.abort(),
    }
    speculativeGenerationRef.current = speculativeGeneration

    void request
      .then((result) => {
        if (typeof result.sessionId !== 'string' || !result.sessionId) return
        preloadGenerationRoute(result.sessionId)
        // Persist the draft so a reload reuses it instead of minting a second
        // one for the same prompt.
        try {
          updateSessionInCache(window.localStorage, {
            sessionId: result.sessionId,
            anonymousOwnerSecret: speculativeGeneration.anonymousOwnerSecret,
            workspace: speculativeGeneration.payload.workspace,
            fingerprint,
            preferredLanguage:
              speculativeGeneration.payload.preferredLanguage ?? 'en',
          })
        } catch {
          // Storage may be blocked; non-critical.
        }
        // Remember what already succeeded so typing away and back does not
        // mint a duplicate. Bounded to keep the list from growing forever.
        const completed = completedSpeculativeFingerprintsRef.current
        if (!completed.includes(fingerprint)) {
          completedSpeculativeFingerprintsRef.current = [
            ...completed,
            fingerprint,
          ].slice(-SPECULATIVE_COMPLETED_FINGERPRINT_LIMIT)
        }
      })
      .catch(() => {
        // A failed or aborted draft is not a user-facing error: the prompt is
        // still there and Generate will create the session for real.
        if (speculativeGenerationRef.current === speculativeGeneration) {
          speculativeGenerationRef.current = null
        }
      })

    return () => {
      // Only abort what is still ours. `runSubmit` clears the ref when it
      // adopts the draft, so claiming a request protects it from this cleanup.
      if (speculativeGenerationRef.current === speculativeGeneration) {
        speculativeGenerationRef.current = null
        controller.abort()
      }
    }
  }, [
    speculativeFingerprint,
    normalizedPrompt,
    submittedLanguage,
    preloadGenerationRoute,
  ])

  const runSubmit = async (opts?: RunSubmitOptions) => {
    const runtimePrompt = normalizePromptDraft(opts?.prompt ?? prompt)
    const hasPrompt = runtimePrompt.length > 0

    if (!hasPrompt || isSubmitting || submitInFlightRef.current) {
      return
    }
    if (classification?.coherent === false) {
      setErrorAction(undefined)
      setErrorMessage(
        'Your prompt looks like random text. Please describe a website you want to build.',
      )
      return
    }
    // Max-length enforcement (UI maxLength is not enough — paste/programmatic
    // submit can bypass it). Truncate rather than reject to avoid losing work.
    if (runtimePrompt.length > MAX_PROMPT_LENGTH) {
      setErrorAction(undefined)
      setErrorMessage(
        `Prompt is too long (${runtimePrompt.length} chars). Please keep it under ${MAX_PROMPT_LENGTH} characters.`,
      )
      return
    }
    submitInFlightRef.current = true
    const launchTraceId = beginGenerationLaunchTiming()
    const launchFeedbackStartedAt = Date.now()
    setErrorMessage(undefined)
    setErrorAction(undefined)
    setIsSubmitting(true)
    rememberShareLanguage(preferredLanguage)
    window.dispatchEvent(
      new CustomEvent('ship-fast:generation-brand-stage', { detail: 'launch' }),
    )

    // Let React paint the homepage departure and persistent-logo movement
    // before the session request begins. This keeps the CTA responsive even
    // when session admission needs a network round trip.
    await new Promise<void>((resolve) => {
      window.requestAnimationFrame(() => resolve())
    })

    try {
      // The speculative generation (if any) is adopted by launchSession so
      // its cleanup cannot abort the request. A draft for different text is
      // now unreachable, so cancel it and stop paying for it.
      const pending = speculativeGenerationRef.current
      speculativeGenerationRef.current = null

      await launchSession({
        prompt,
        preferredLanguage: submittedLanguage,
        opts,
        navigate: async (sessionId) => {
          recordGenerationLaunchPhase(sessionId, 'navigation_started')
          rememberGenerationLaunchHandoff(
            window.sessionStorage,
            sessionId,
            runtimePrompt,
          )
          // Cross-fade the home page into the generation dashboard instead
          // of hard-cutting: the loader's rising frame is the first thing
          // the new route paints, so the whole launch reads as one motion.
          await withViewTransition(async () => {
            await navigate({
              to: '/generate/$sessionId/$',
              params: { sessionId },
            })
          })
          // Quota is live from the auth user store — no manual refresh needed.
        },
        speculativeGeneration: pending,
        cachedSpeculative: cachedSpeculativeRef.current,
        onSessionCreated: (result) => {
          bindGenerationLaunchTimingSession(launchTraceId, result.sessionId)
          setPrompt('')
          sessionStartedRef.current = true
          cachedSpeculativeRef.current = null
          try {
            clearPromptSessionCache(window.localStorage)
          } catch {
            // Storage may be blocked; session launch should still continue.
          }
          // Preserve prompt locally before navigation in case navigation fails
          try {
            window.localStorage.setItem('lastPrompt', runtimePrompt)
          } catch {
            // Storage may be blocked; session launch should still continue.
          }
          // Remember the last session ID so the share panel can fetch
          // its deployed URL + generation time when the user returns.
          try {
            window.localStorage.setItem(
              'ship-fast:last-session-id',
              result.sessionId,
            )
          } catch {
            // Storage may be blocked; non-critical.
          }
          // Optimistic +1 for instant UI feedback. The live Convex query
          // (mounted at the app root via useQuotaSync) will reset the
          // count to the server value shortly.
          if (!isSignedIn) {
            incrementOptimisticQuota()
          }
        },
      })
    } catch (error) {
      window.dispatchEvent(
        new CustomEvent('ship-fast:generation-brand-stage', {
          detail: 'cancel',
        }),
      )
      await waitForMinimumLaunchFeedback(launchFeedbackStartedAt)
      submitInFlightRef.current = false
      const { message, action, isPublicServerError } =
        classifyLaunchError(error)
      setErrorMessage(message)
      setErrorAction(action)
      // Log to LogRocket so "Generation could not start" is observable with a
      // stack trace and session context, not just a silent toast.
      const errorCode = error instanceof AppError ? error.code : 'unknown_error'
      trackLogRocketEvent('generation_start_failed', {
        errorCode,
        promptLength: prompt.length,
        isPublicServerError,
      })
      captureLogRocketException(
        error instanceof Error
          ? error
          : new Error(`generation_start_failed: ${errorCode}`),
        {
          tags: {
            stage: 'session_create',
            errorCode,
            isPublicServerError,
          },
        },
      )
      setIsSubmitting(false)
    }
  }

  const setPrompt = useCallback((value: string) => {
    setPromptState(value)
    try {
      updatePromptInCache(window.localStorage, value)
    } catch {
      // Storage may be blocked; prompt still works in-session.
    }
  }, [])

  const selectExamplePrompt = (value: string) => {
    setPrompt(value)
  }

  const submitButtonLabel = isSubmitting
    ? 'Starting generation'
    : 'Start generating'

  // Quota exhaustion — from the centralized store. While loading, returns
  // false so the UI does not block; the server remains the authoritative gate.
  const anonQuotaExhausted = !isSignedIn && isQuotaExhausted()

  return {
    ...language,
    anonQuotaCount: Math.max(
      quotaLimit - quotaRemaining,
      authUser.quotaOptimisticCount.get(),
    ),
    anonQuotaExhausted,
    anonQuotaLimit: quotaLimit,
    anonQuotaLoading: quotaLoading,
    canSubmit,
    claimShareBonus,
    clearError: () => {
      setErrorAction(undefined)
      setErrorMessage(undefined)
    },
    errorAction,
    errorMessage,
    examplePrompts,
    isAnonymousQuota,
    isSubmitting,
    prompt,
    quotaLimit,
    quotaLoading,
    quotaPeriod,
    quotaRemaining,
    refreshQuotaStatus: async () => {
      // No-op: the live Convex subscription is the source of truth.
    },
    refreshShareBonusStatus,
    selectExamplePrompt,
    setPrompt,
    shareBonusClaimed: shareBonusClaimed || quotaShareBonusClaimed,
    shareSessionInfo,
    submitButtonLabel,
    submitPrompt: runSubmit,
  }
}
