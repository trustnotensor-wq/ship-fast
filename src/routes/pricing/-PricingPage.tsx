import { useCallback, useEffect, useRef, useState } from 'react'
import { claimPendingWhopAffiliateBeforeCheckout } from '@/features/partners/hooks/useWhopAffiliateCapture'
import { useNavigate } from '@tanstack/react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { MarketingShell } from './-MarketingShell'
import { PricingContent, type PricingProCtaLabel } from './-PricingContent'
import {
  requestClerkSignIn,
  useIsAdmin,
  useOptionalAuth,
  useOptionalClerk,
} from '@/shared/auth/use-optional-auth'
import { handleShareClick } from '@/features/home/components/ShareBonusPanel'
import { useReferralCode } from '@/features/referrals/hooks/useReferralCode'
import { useOptionalReferralStatus } from '@/features/referrals/hooks/useOptionalReferralStatus'
import {
  confirmRazorpaySubscriptionPayment,
  type RazorpaySubscriptionPaymentResponse,
} from '@/features/billing/client/razorpay-confirm'
import '@/styles/pricing-page.css'
import {
  pricingAccountState$,
  persistBillingOverviewForUser,
  readUserScopedBillingOverview,
  type BillingOverview,
} from './-pricing-account-state'
import { marketingHomeReturnState } from '@/lib/marketing-home-transition'

type CheckoutStartResponse = {
  error?: string
  provider?: string
  keyId?: string
  url?: string
  subscriptionId?: string
  orderId?: string
  amount?: number
  currency?: string
}

const billingOverviewQueryKey = ['pricing', 'billing-overview'] as const
const CHECKOUT_CONFIRM_POLL_MS = 2_000
const CHECKOUT_CONFIRM_TIMEOUT_MS = 90_000
const CHECKOUT_SUCCESS_DISMISS_MS = 5_000
// Terminal success messages auto-dismiss so the pill does not stay over the
// referral section for the rest of the session. In-progress and error
// messages are never scheduled: they are either replaced by a later state or
// need the user's attention.

type PricingRazorpayCheckoutOptions = {
  key: string
  name: string
  description: string
  handler: (response: RazorpaySubscriptionPaymentResponse) => void
  modal: { ondismiss: () => void }
  notes: Record<string, string>
  theme: { color: string }
  amount?: number
  currency?: string
  order_id?: string
  subscription_id?: string
}

type PricingRazorpayCheckout = {
  open: () => void
  on: (event: 'payment.failed', handler: () => void) => void
}

type PricingRazorpayConstructor = new (
  options: PricingRazorpayCheckoutOptions,
) => PricingRazorpayCheckout

type PricingRazorpayWindow = Window & {
  Razorpay?: PricingRazorpayConstructor
  Clerk?: {
    session?: unknown | null
    user?: unknown | null
  }
}

let razorpayScriptPromise: Promise<void> | null = null
const signedInVerificationMessage =
  'Your signed-in session could not be verified. Refresh the page or sign out and sign in again.'
const proCheckoutEndpoint = '/api/checkout/start'

type RequestProCheckout = (token: string) => Promise<{
  data: CheckoutStartResponse
  response: Response
}>

type ParseBillingOverview = (value: unknown) => BillingOverview | null

const parseBillingOverview: ParseBillingOverview = (value) => {
  if (
    typeof value !== 'object' ||
    value === null ||
    !('subscription' in value)
  ) {
    return null
  }

  const subscription = value.subscription
  if (subscription === null) return { subscription: null }
  if (
    typeof subscription !== 'object' ||
    !('active' in subscription) ||
    typeof subscription.active !== 'boolean'
  ) {
    return null
  }

  return { subscription: { active: subscription.active } }
}

type RequestBillingOverview = (token: string) => Promise<{
  overview: BillingOverview | null
  status: number
}>

const requestBillingOverview: RequestBillingOverview = async (token) => {
  try {
    const response = await fetch('/api/billing-overview', {
      headers: { Authorization: `Bearer ${token}` },
    })
    const data: unknown = await response.json().catch(() => null)
    return {
      overview: response.ok ? parseBillingOverview(data) : null,
      status: response.status,
    }
  } catch {
    return { overview: null, status: 0 }
  }
}

const requestProCheckout: RequestProCheckout = (token) =>
  fetch(proCheckoutEndpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      mode: 'subscription',
      tier: 'pro',
    }),
  }).then(async (response) => ({
    data: await response.json().catch(() => ({})),
    response,
  }))

const hasActiveClerkSession = (): boolean => {
  if (typeof window === 'undefined') return false

  const clerk = (window as PricingRazorpayWindow).Clerk
  return Boolean(clerk?.user || clerk?.session)
}

const loadRazorpayCheckout = async (): Promise<PricingRazorpayConstructor> => {
  const razorpayWindow = window as PricingRazorpayWindow
  if (razorpayWindow.Razorpay) return razorpayWindow.Razorpay

  razorpayScriptPromise ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = 'https://checkout.razorpay.com/v1/checkout.js'
    script.async = true
    script.onload = () => resolve()
    script.onerror = () => {
      razorpayScriptPromise = null
      reject(new Error('Unable to load Razorpay checkout.'))
    }
    document.body.appendChild(script)
  })

  await razorpayScriptPromise
  if (!razorpayWindow.Razorpay) {
    throw new Error('Razorpay checkout is unavailable.')
  }
  return razorpayWindow.Razorpay
}

export const PricingPage = () => {
  const navigate = useNavigate()
  const { getToken, isSignedIn } = useOptionalAuth()
  const clerk = useOptionalClerk()
  const userId = clerk.user?.id ?? null
  const isAdmin = useIsAdmin()
  const [hasMounted, setHasMounted] = useState(false)
  const [checkoutMessage, setCheckoutMessage] = useState<string>()
  const [isCheckoutStarting, setIsCheckoutStarting] = useState(false)
  const { code: referralCode } = useReferralCode()
  const { status: referralStatus } = useOptionalReferralStatus()
  const billingRequestIdRef = useRef(0)
  const queryClient = useQueryClient()

  // Show a terminal success message that dismisses itself. The timeout clears
  // only the message it was scheduled for, so a message set in the meantime
  // (a new checkout attempt, an error) stays until something replaces it.
  const showCheckoutSuccess = useCallback((message: string) => {
    setCheckoutMessage(message)
    window.setTimeout(() => {
      setCheckoutMessage((current) =>
        current === message ? undefined : current,
      )
    }, CHECKOUT_SUCCESS_DISMISS_MS)
  }, [])

  useEffect(() => {
    setHasMounted(true)
  }, [])

  // Clear cached billing overview when the signed-in user changes (sign-in,
  // sign-out, or account switch). Without this, a previous user's
  // subscription state leaks into the next user's pricing page via
  // localStorage + React Query initialData, showing "Current plan" to a
  // free user.
  const previousUserIdRef = useRef<string | null>(userId)
  useEffect(() => {
    if (previousUserIdRef.current === userId) return
    previousUserIdRef.current = userId
    pricingAccountState$.billingOverview.set(undefined)
    queryClient.removeQueries({ queryKey: billingOverviewQueryKey })
  }, [userId, queryClient])

  // Use user-scoped cached billing overview as initialData so a previous
  // user's subscription state never leaks into the current user's page.
  const userScopedBillingOverview = readUserScopedBillingOverview(userId)

  const hasCheckoutSession =
    hasMounted && (isSignedIn || hasActiveClerkSession())
  const billingOverviewQuery = useQuery({
    queryKey: billingOverviewQueryKey,
    initialData: hasCheckoutSession ? userScopedBillingOverview : undefined,
    // The cached overview renders immediately but is always revalidated on
    // mount: without this, React Query treated the localStorage copy as fresh
    // for `staleTime` on every load, so a buyer who just paid kept seeing
    // "Upgrade to Pro" (staging, 2026-11-04).
    initialDataUpdatedAt: 0,
    staleTime: 5 * 60 * 1000,
    gcTime: 24 * 60 * 60 * 1000,
    enabled: hasCheckoutSession,
    retry: false,
    queryFn: async () => {
      const token = await getToken({ template: 'convex' })
      if (!token) throw new Error('Billing overview token unavailable.')

      let billingResult = await requestBillingOverview(token)
      if (
        billingResult.status === 401 &&
        (isSignedIn || hasActiveClerkSession())
      ) {
        const refreshedToken = await getToken({
          template: 'convex',
          skipCache: true,
        })
        if (refreshedToken) {
          billingResult = await requestBillingOverview(refreshedToken)
        }
      }

      if (!billingResult.overview) {
        throw new Error('Billing overview could not be verified.')
      }

      pricingAccountState$.billingOverview.set(billingResult.overview)
      persistBillingOverviewForUser(userId, billingResult.overview)
      return billingResult.overview
    },
  })

  const billingOverview = hasCheckoutSession
    ? billingOverviewQuery.data
    : undefined
  const refreshBillingOverview = useCallback(
    () => billingOverviewQuery.refetch().then((result) => result.data ?? null),
    [billingOverviewQuery],
  )

  // Return from a hosted checkout (Whop redirects to /pricing?checkout=whop).
  // Pro is granted by the provider webhook, which can land after the
  // redirect, so poll the server until the subscription is active instead of
  // showing the pre-payment plan.
  const refreshBillingOverviewRef = useRef(refreshBillingOverview)
  refreshBillingOverviewRef.current = refreshBillingOverview
  useEffect(() => {
    if (!hasCheckoutSession || typeof window === 'undefined') return
    const params = new URLSearchParams(window.location.search)
    if (params.get('checkout') !== 'whop') return

    const cleanUrl = () => {
      for (const key of [
        'checkout',
        'receipt_id',
        'payment_id',
        'checkout_status',
        'status',
        'state_id',
      ])
        params.delete(key)
      const query = params.toString()
      window.history.replaceState(
        null,
        '',
        `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`,
      )
    }
    if (params.get('status') === 'error') {
      setCheckoutMessage('Payment did not go through. You were not charged.')
      cleanUrl()
      return
    }

    let cancelled = false
    const deadline = Date.now() + CHECKOUT_CONFIRM_TIMEOUT_MS
    setCheckoutMessage('Payment received — activating Pro…')
    const poll = async () => {
      if (cancelled) return
      const overview = await refreshBillingOverviewRef
        .current()
        .catch(() => null)
      if (cancelled) return
      if (overview?.subscription?.active) {
        showCheckoutSuccess('Pro is active. Thank you!')
        cleanUrl()
        return
      }
      if (Date.now() >= deadline) {
        setCheckoutMessage(
          'Payment received. Pro is still being confirmed — refresh in a minute. If it does not appear, contact support.',
        )
        cleanUrl()
        return
      }
      window.setTimeout(() => void poll(), CHECKOUT_CONFIRM_POLL_MS)
    }
    void poll()
    return () => {
      cancelled = true
    }
  }, [hasCheckoutSession])

  const startCheckout = useCallback(async () => {
    if (isCheckoutStarting) return

    setIsCheckoutStarting(true)
    setCheckoutMessage('Opening Pro checkout...')

    try {
      const hasCheckoutSession = isSignedIn || hasActiveClerkSession()

      if (!hasCheckoutSession) {
        setCheckoutMessage('Sign in before checkout.')
        requestClerkSignIn()
        return
      }

      let token = await getToken({ template: 'convex' })
      if (!token) {
        setCheckoutMessage(signedInVerificationMessage)
        return
      }

      const planRequestId = ++billingRequestIdRef.current
      let billingResult = await requestBillingOverview(token)
      if (billingResult.status === 401 && hasCheckoutSession) {
        const refreshedToken = await getToken({
          template: 'convex',
          skipCache: true,
        })
        if (refreshedToken) {
          token = refreshedToken
          billingResult = await requestBillingOverview(token)
        }
      }

      if (planRequestId !== billingRequestIdRef.current) return
      const latestBillingOverview = billingResult.overview
      if (latestBillingOverview) {
        pricingAccountState$.billingOverview.set(latestBillingOverview)
        persistBillingOverviewForUser(userId, latestBillingOverview)
        queryClient.setQueryData(billingOverviewQueryKey, latestBillingOverview)
      }
      if (latestBillingOverview === null) {
        setCheckoutMessage(
          'Your plan status could not be verified. Try again shortly.',
        )
        return
      }
      if (latestBillingOverview.subscription?.active) {
        setCheckoutMessage('Pro is already your current plan.')
        return
      }

      await claimPendingWhopAffiliateBeforeCheckout()
      let { data, response } = await requestProCheckout(token)

      if (response.status === 401 && hasCheckoutSession) {
        const refreshedToken = await getToken({
          template: 'convex',
          skipCache: true,
        })
        if (refreshedToken) {
          token = refreshedToken
          const retriedCheckout = await requestProCheckout(token)
          data = retriedCheckout.data
          response = retriedCheckout.response
        }
      }

      if (response.status === 401) {
        if (hasCheckoutSession || hasActiveClerkSession()) {
          setCheckoutMessage(signedInVerificationMessage)
          return
        }

        setCheckoutMessage(data.error ?? 'Sign in before checkout.')
        requestClerkSignIn()
        return
      }

      if (!response.ok) {
        throw new Error(data.error ?? 'Checkout could not start.')
      }

      if (typeof data.url === 'string' && data.url.length > 0) {
        window.location.href = data.url
        return
      }

      if (
        data.provider === 'razorpay' &&
        typeof data.keyId === 'string' &&
        typeof data.subscriptionId === 'string'
      ) {
        setCheckoutMessage('Opening Razorpay checkout...')
        const Razorpay = await loadRazorpayCheckout()
        const checkout = new Razorpay({
          key: data.keyId,
          name: 'Ship Fast',
          description: 'Ship Fast Pro subscription',
          subscription_id: data.subscriptionId,
          handler: (paymentResponse) => {
            setCheckoutMessage('Payment submitted. Confirming Pro...')
            void confirmRazorpaySubscriptionPayment(token, paymentResponse)
              .then(() => {
                showCheckoutSuccess('Pro activated.')
                void refreshBillingOverview()
              })
              .catch((confirmError: unknown) => {
                setCheckoutMessage(
                  confirmError instanceof Error
                    ? confirmError.message
                    : 'Razorpay payment confirmation failed.',
                )
              })
          },
          modal: {
            ondismiss: () => {
              setCheckoutMessage('Checkout closed.')
            },
          },
          notes: {
            mode: 'subscription',
            tier: 'pro',
          },
          theme: { color: '#67e8f9' },
        })
        checkout.on('payment.failed', () => {
          setCheckoutMessage('Razorpay payment failed.')
        })
        checkout.open()
        return
      }

      setCheckoutMessage(
        data.subscriptionId
          ? `Razorpay subscription created: ${data.subscriptionId}`
          : data.orderId
            ? `Razorpay order created: ${data.orderId}`
            : 'Checkout created.',
      )
    } catch (error) {
      setCheckoutMessage(
        error instanceof Error ? error.message : 'Checkout could not start.',
      )
    } finally {
      setIsCheckoutStarting(false)
    }
  }, [
    getToken,
    isCheckoutStarting,
    isSignedIn,
    queryClient,
    refreshBillingOverview,
  ])

  const onShareClick = (platform: string) => {
    void handleShareClick(platform, async () => {}, referralCode)
  }

  // The free tier has nothing to purchase — "Start Free" sends the visitor to
  // the generator. It must NOT reuse the share-bonus handler: that is typed
  // `(platform: string) => void`, so wiring it to onClick fired the share flow
  // with a React MouseEvent as the platform name.
  const onStartFreeClick = () => {
    void navigate({
      to: '/',
      resetScroll: true,
      state: marketingHomeReturnState,
      viewTransition: true,
    })
  }

  const isCurrentPlan = Boolean(billingOverview?.subscription?.active)
  const showSignedInPlanState = hasCheckoutSession
  const isBillingOverviewPending =
    showSignedInPlanState &&
    billingOverview === undefined &&
    billingOverviewQuery.isFetching
  // Hold the logged-out default (both cards, "Start Pro") until the signed-in
  // user's billing status resolves. This prevents the multi-step glitch where
  // labels, dim state, and the free card flipped 2-3 times during load. Now
  // there is at most ONE transition: logged-out default → final plan state.
  const planStateResolved =
    isAdmin || !showSignedInPlanState || billingOverview !== undefined
  // Admins get Pro feature access (single-plan layout, no free card) without
  // claiming they have a Pro subscription. `isProPlan` controls layout only;
  // `isProCurrentPlan` controls the CTA label + button disable and reflects
  // actual subscription state, so an admin on a free plan still sees
  // "Upgrade to Pro" and can subscribe.
  const isProPlan = planStateResolved && (isCurrentPlan || isAdmin)
  const isProCurrentPlan = planStateResolved && isCurrentPlan
  const isPlanStatePending =
    showSignedInPlanState &&
    !isAdmin &&
    billingOverview === undefined &&
    billingOverviewQuery.isFetching
  // "Upgrade to Pro" shows as soon as we know the user is signed in (no need
  // to wait for billing). Only "Current plan" is gated on resolution, so the
  // label swaps at most once (Upgrade → Current) for pro users, and never for
  // free users.
  const proCtaLabel: PricingProCtaLabel =
    isCurrentPlan && planStateResolved
      ? 'Current plan'
      : showSignedInPlanState
        ? 'Upgrade to Pro'
        : 'Start Pro'

  return (
    <MarketingShell footer>
      {/* Named landmark: assistive technology needs a way to skip the shell
          and reach the page's own content. */}
      <main className="pricing-main">
        <PricingContent
          onCheckoutClick={startCheckout}
          isCheckoutStarting={isCheckoutStarting || isBillingOverviewPending}
          onStartFreeClick={onStartFreeClick}
          onShareClick={onShareClick}
          referralCode={referralCode}
          referralStatus={referralStatus}
          // Free tier is hidden entirely for pro users (single-plan layout).
          // While pending, show it so the page matches the logged-out default.
          showFreePlan={!isProPlan}
          isFreePlanCurrent={
            planStateResolved && showSignedInPlanState && !isCurrentPlan
          }
          proCtaLabel={proCtaLabel}
          isProCurrentPlan={isProCurrentPlan}
          isPlanStatePending={isPlanStatePending}
        />
      </main>
      {checkoutMessage ? (
        <div
          className="fixed bottom-5 left-1/2 z-[80] max-w-[min(420px,calc(100%-32px))] -translate-x-1/2 rounded-full border border-white/12 bg-[#070a12]/92 px-4 py-2.5 text-center font-sans text-sm text-[#f0f0f5] shadow-[0_18px_60px_rgba(0,0,0,0.42)] backdrop-blur-xl"
          role="status"
          aria-live="polite"
        >
          {checkoutMessage}
        </div>
      ) : null}
    </MarketingShell>
  )
}
