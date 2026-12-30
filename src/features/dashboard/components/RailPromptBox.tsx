import { useNavigate } from '@tanstack/react-router'
import { Loader2, Zap } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { toast } from 'sonner'

import { PromptCharCounter } from '@/components/PromptCharCounter'

import {
  buildCreateSessionPayload,
  createAnonymousClientId,
  createSessionWorkspaceKey,
  toSessionCreateRequestInit,
} from '@/features/session/services/session-create-payload'
import {
  createAnonymousOwnerSecret,
  persistAnonymousOwnerSecret,
} from '@/features/session/services/anonymous-owner-secret'
import { getReferralAuthToken } from '@/features/referrals/lib/referral-client'
import { useOptionalAuth } from '@/shared/auth/use-optional-auth'

const PAYWALL_EVENT = 'ship-fast:open-paywall'

type QuotaStatus = {
  remaining: number
  dailyLimit: number
  isAnonymous: boolean
  shareBonusClaimed?: boolean
}

const QUOTA_ERROR_PATTERNS = [
  'daily limit',
  'quota',
  'exhausted',
  'limit reached',
  'too many',
] as const

function isQuotaError(message: string): boolean {
  const lower = message.toLowerCase()
  return QUOTA_ERROR_PATTERNS.some((pattern) => lower.includes(pattern))
}

function dispatchOpenPaywall() {
  window.dispatchEvent(new CustomEvent(PAYWALL_EVENT))
}

async function fetchQuotaStatus(
  token: string,
  signal?: AbortSignal,
): Promise<QuotaStatus | null> {
  try {
    const response = await fetch('/api/quota-status', {
      signal,
      headers: { Authorization: `Bearer ${token}` },
    })
    if (!response.ok) return null
    const data = (await response.json()) as unknown
    if (
      data !== null &&
      typeof data === 'object' &&
      'remaining' in data &&
      'dailyLimit' in data &&
      'isAnonymous' in data
    ) {
      return data as QuotaStatus
    }
    return null
  } catch {
    return null
  }
}

const RAIL_PLACEHOLDERS = [
  'A SaaS dashboard for remote teams',
  'A travel landing page with booking',
  'A dark mode portfolio for a designer',
  'An ecommerce store for coffee gear',
  'A landing page for a fitness app',
] as const

type CreateSessionResult = {
  sessionId: string
  cached?: boolean
  cloned?: boolean
  reused?: boolean
}

async function createSessionFromHttp(
  payload: ReturnType<typeof buildCreateSessionPayload>,
): Promise<CreateSessionResult> {
  const token = await getReferralAuthToken()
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
  })

  const data = (await response
    .json()
    .catch(() => null)) as CreateSessionResult | null

  const hasSessionId =
    data !== null &&
    'sessionId' in data &&
    typeof data.sessionId === 'string' &&
    data.sessionId.trim() !== ''

  if (response.ok && hasSessionId) return data as CreateSessionResult

  throw new Error(
    data && 'error' in data && typeof data.error === 'string' && data.error
      ? data.error
      : 'Generation could not start. Try again.',
  )
}

export function RailPromptBox() {
  const navigate = useNavigate()
  const { getToken, isSignedIn } = useOptionalAuth()
  const [prompt, setPrompt] = useState('')
  const [isExpanded, setIsExpanded] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [quotaExhausted, setQuotaExhausted] = useState(false)
  const [makePrivate] = useState(false)
  const [placeholderIndex, setPlaceholderIndex] = useState(0)
  const [placeholderLength, setPlaceholderLength] = useState(0)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const isHovered = useRef(false)
  const isFocused = useRef(false)

  const currentPlaceholderText = RAIL_PLACEHOLDERS[placeholderIndex]
  const visiblePlaceholder = currentPlaceholderText.slice(0, placeholderLength)

  // Animate the placeholder cycling
  useEffect(() => {
    if (prompt) return

    const fullText = RAIL_PLACEHOLDERS[placeholderIndex]
    if (placeholderLength < fullText.length) {
      const timeout = window.setTimeout(
        () => setPlaceholderLength((len) => len + 1),
        40,
      )
      return () => window.clearTimeout(timeout)
    }

    const pause = window.setTimeout(() => {
      setPlaceholderIndex((i) => (i + 1) % RAIL_PLACEHOLDERS.length)
      setPlaceholderLength(0)
    }, 2000)
    return () => window.clearTimeout(pause)
  }, [placeholderIndex, placeholderLength, prompt])

  // Fetch quota status on mount — fail open (leave form visible) on any error.
  useEffect(() => {
    if (!isSignedIn) return
    const controller = new AbortController()
    void (async () => {
      const token = await getToken({ template: 'convex' }).catch(() => null)
      if (!token) return
      const status = await fetchQuotaStatus(token, controller.signal)
      if (status !== null && status.remaining === 0) {
        setQuotaExhausted(true)
      }
    })()
    return () => controller.abort()
  }, [getToken, isSignedIn])

  // Auto-expand when user is typing or focused
  const shouldExpand = isExpanded || prompt.length > 0

  const handleFocus = () => {
    isFocused.current = true
    setIsExpanded(true)
    if (!isSignedIn) return
    // Re-fetch quota on focus to catch replenishment or mid-session exhaustion.
    void (async () => {
      const token = await getToken({ template: 'convex' }).catch(() => null)
      if (!token) return
      const status = await fetchQuotaStatus(token)
      if (status !== null) {
        setQuotaExhausted(status.remaining === 0)
      }
    })()
  }

  const handleBlur = () => {
    isFocused.current = false
    if (!isHovered.current && prompt.length === 0) {
      setIsExpanded(false)
    }
  }

  const handleMouseEnter = () => {
    isHovered.current = true
    if (!shouldExpand) {
      setIsExpanded(true)
    }
  }

  const handleMouseLeave = () => {
    isHovered.current = false
    if (!isFocused.current && prompt.length === 0) {
      setIsExpanded(false)
    }
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    const trimmed = prompt.trim()
    if (!trimmed || isSubmitting) return

    // If quota already exhausted (free tier, Share bonus not claimed),
    // do not submit — bring up the paywall modal, leaving the prompt intact.

    if (quotaExhausted) {
      toast.error(
        "You've used all free generations today — upgrade to Pro for 30 generations per month",
      )
      dispatchOpenPaywall()
      return
    }

    setIsSubmitting(true)
    try {
      const anonymousOwnerSecret = createAnonymousOwnerSecret()
      const anonymousClientId = createAnonymousClientId(window.localStorage)
      const workspace = createSessionWorkspaceKey()

      const payload = buildCreateSessionPayload({
        prompt: trimmed,
        preferredLanguage: 'en',
        anonymousOwnerSecret,
        anonymousClientId,
        workspace,
        makePrivate: makePrivate || undefined,
      })

      const result = await createSessionFromHttp(payload)

      persistAnonymousOwnerSecret(
        window.localStorage,
        result.sessionId,
        anonymousOwnerSecret,
      )

      setPrompt('')
      setIsExpanded(false)

      await navigate({
        to: '/generate/$sessionId/$',
        params: { sessionId: result.sessionId },
      })
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'Generation could not start. Try again.'
      if (isQuotaError(message)) {
        setQuotaExhausted(true)
        toast.error(
          "You've used all free generations today — upgrade to Pro for 30 generations/month",
        )
        dispatchOpenPaywall()
      } else {
        toast.error(message)
      }
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div
      className="relative mx-2 my-1.5"
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
    >
      <>
        {/* Collapsed state — compact single-line input */}
        <div
          className={cn(
            'relative overflow-hidden transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]',
            shouldExpand
              ? 'opacity-0 pointer-events-none absolute inset-x-0'
              : 'opacity-100',
          )}
        >
          <div className="relative isolate overflow-hidden rounded-[12px] bg-[linear-gradient(145deg,rgba(7,15,38,0.78),rgba(4,6,18,0.62)),radial-gradient(circle_at_50%_0%,rgba(38,231,255,0.2),transparent_32rem)] p-px shadow-[0_0_0_1px_rgba(38,231,255,0.26),0_0_0_3px_rgba(38,231,255,0.04),0_8px_32px_rgba(0,0,0,0.42),0_0_40px_rgba(32,136,255,0.12)] backdrop-blur-[22px] backdrop-saturate-[1.6] before:pointer-events-none before:absolute before:inset-[-1px] before:z-0 before:rounded-[inherit] before:bg-[radial-gradient(ellipse_82%_70%_at_50%_0%,rgba(38,231,255,0.24),transparent_58%),linear-gradient(120deg,rgba(38,231,255,0.28),transparent_24%,rgba(223,53,255,0.2)_76%,transparent)] before:opacity-60 after:pointer-events-none after:absolute after:bottom-0 after:left-[10%] after:right-[10%] after:z-[1] after:h-px after:bg-[linear-gradient(90deg,transparent,rgba(38,231,255,0.66),rgba(223,53,255,0.55),transparent)]">
            <div className="relative z-[2] flex min-w-0 items-center overflow-hidden rounded-[11px] bg-transparent">
              <input
                ref={inputRef}
                type="text"
                value={prompt}
                onChange={(e) => setPrompt(e.currentTarget.value)}
                onFocus={handleFocus}
                onBlur={handleBlur}
                placeholder=""
                className="w-full bg-transparent px-3 py-[9px] font-sans text-[12px] leading-normal text-[#f6fdff] caret-cyan-300 outline-none placeholder:text-transparent"
                maxLength={5000}
                autoComplete="off"
                disabled={isSubmitting}
                aria-label="New site prompt"
              />
              {/* Cycling placeholder overlay */}
              {!prompt ? (
                <span
                  className="pointer-events-none absolute inset-0 flex items-center px-3 text-[12px] leading-normal text-[rgba(219,237,255,0.42)]"
                  aria-hidden="true"
                >
                  <span>{visiblePlaceholder}</span>
                  <span className="ml-0.5 inline-block h-3.5 w-px animate-pulse bg-cyan-200/60 align-middle" />
                </span>
              ) : null}
              <button
                type="button"
                onClick={() => {
                  setIsExpanded(true)
                  setTimeout(() => textareaRef.current?.focus(), 50)
                }}
                className="mr-1.5 grid size-[26px] shrink-0 place-items-center rounded-[7px] border border-[rgba(38,231,255,0.2)] bg-[rgba(38,231,255,0.1)] text-cyan-200/80 transition-all hover:bg-[rgba(38,231,255,0.18)] hover:text-cyan-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300/60 focus-visible:outline-offset-1"
                aria-label="Expand prompt"
                tabIndex={-1}
              >
                <Zap className="size-3" strokeWidth={2.2} />
              </button>
            </div>
          </div>
        </div>

        {/* Expanded state — full homepage-style prompt card */}
        <form
          onSubmit={handleSubmit}
          className={cn(
            'transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]',
            shouldExpand
              ? 'opacity-100 relative'
              : 'opacity-0 pointer-events-none absolute inset-x-0',
          )}
        >
          <div
            className="hero-card launch-prompt-card relative isolate w-full overflow-hidden rounded-[16px] bg-[linear-gradient(145deg,rgba(7,15,38,0.78),rgba(4,6,18,0.62)),radial-gradient(circle_at_50%_0%,rgba(38,231,255,0.2),transparent_32rem)] p-px shadow-[0_0_0_1px_rgba(38,231,255,0.26),0_0_0_5px_rgba(38,231,255,0.04),0_16px_48px_rgba(0,0,0,0.42),0_0_50px_rgba(32,136,255,0.18)] backdrop-blur-[22px] backdrop-saturate-[1.6] before:pointer-events-none before:absolute before:inset-[-1px] before:z-0 before:rounded-[inherit] before:bg-[radial-gradient(ellipse_82%_70%_at_50%_0%,rgba(38,231,255,0.24),transparent_58%),linear-gradient(120deg,rgba(38,231,255,0.28),transparent_24%,rgba(223,53,255,0.2)_76%,transparent)] before:opacity-70 after:pointer-events-none after:absolute after:bottom-0 after:left-[6%] after:right-[6%] after:z-[1] after:h-px after:bg-[linear-gradient(90deg,transparent,rgba(38,231,255,0.66),rgba(223,53,255,0.55),transparent)]"
            id="rail-hero-card"
          >
            <div className="hero-card-inner relative z-[2] min-w-0 overflow-hidden rounded-[15px] bg-transparent p-3">
              <div className="flex w-full min-w-0 flex-col gap-2">
                <label className="sr-only" htmlFor="rail-prompt-textarea">
                  Describe the website you want to build
                </label>
                <div className="relative w-full">
                  <textarea
                    ref={textareaRef}
                    id="rail-prompt-textarea"
                    value={prompt}
                    onChange={(event) => setPrompt(event.currentTarget.value)}
                    placeholder=""
                    className="min-h-[72px] w-full resize-none rounded-[var(--radius-md)] border border-[rgba(38,231,255,0.2)] bg-[rgba(0,8,22,0.72)] px-3 pt-[26px] pb-2 font-sans text-[12px] leading-[1.5] text-[#f6fdff] caret-[var(--accent-primary)] shadow-[inset_0_1px_0_rgba(255,255,255,0.04),inset_0_-22px_70px_rgba(32,136,255,0.08)] outline-none transition-all duration-300 placeholder:text-transparent hover:border-[rgba(38,231,255,0.62)] focus:border-[rgba(38,231,255,0.62)] focus:shadow-[0_0_0_3px_rgba(38,231,255,0.11),0_0_35px_rgba(38,231,255,0.13),inset_0_-22px_70px_rgba(32,136,255,0.1)]"
                    autoComplete="off"
                    required
                    rows={2}
                    maxLength={5000}
                  />
                  <div
                    className="pointer-events-none absolute left-3 right-3 top-2 flex flex-col gap-0.5 text-left"
                    aria-hidden="true"
                  >
                    <span className="block font-sans text-[9px] font-semibold uppercase leading-normal tracking-[0.1em] text-[rgba(38,231,255,0.88)]">
                      {prompt.length > 0 ? 'My prompt' : 'New site'}
                    </span>
                    {!prompt ? (
                      <span className="block max-h-[calc(1.5em*2)] max-w-full overflow-hidden text-[12px] leading-[1.5] text-[rgba(219,237,255,0.42)] [mask-image:linear-gradient(180deg,#000_70%,transparent)]">
                        <span>{visiblePlaceholder}</span>
                        <span className="ml-0.5 inline-block h-3.5 w-px animate-pulse bg-cyan-200/60 align-middle" />
                      </span>
                    ) : null}
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <PromptCharCounter count={prompt.length} />
                  <button
                    type="submit"
                    disabled={!prompt.trim() || isSubmitting}
                    className="submit-btn inline-flex h-7 items-center gap-1.5 rounded-[8px] bg-[linear-gradient(135deg,#6dfbff_0%,#25dff5_45%,#38a8ff_100%)] px-3 font-sans text-[11px] font-extrabold text-[#00121a] shadow-[0_0_0_1px_rgba(255,255,255,0.35)_inset,0_0_24px_rgba(38,231,255,0.22),0_12px_28px_rgba(0,0,0,0.3)] transition-all hover:-translate-y-px disabled:opacity-50 disabled:pointer-events-none"
                  >
                    {isSubmitting ? (
                      <Loader2
                        className="size-3 animate-spin"
                        strokeWidth={2.5}
                      />
                    ) : (
                      <>
                        <Zap className="size-3" strokeWidth={2.5} />
                        <span>Generate another</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </form>
      </>
    </div>
  )
}

function cn(...classes: (string | boolean | undefined | null)[]): string {
  return classes.filter(Boolean).join(' ')
}
