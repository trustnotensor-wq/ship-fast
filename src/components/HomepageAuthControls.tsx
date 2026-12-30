import { useQuery } from 'convex/react'
import { ArrowRightIcon, SparklesIcon } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { api } from '../../convex/_generated/api'
import { ProAdminBadge } from '@/features/billing/components/ProAdminBadge'
import { useProStatus } from '@/features/billing/hooks/use-pro-status'
import { GlassPillButton } from '@/features/home/components/GlassPill'
import { getClerkPublishableKey } from '@/shared/auth/clerk-runtime'
import { isAdminSystemRole } from '@/shared/auth/ssr-auth'
import { SsrAuthDetailsBoundary } from '@/shared/auth/SsrAuthDetailsBoundary'
import {
  useIsAdmin,
  useOptionalAuth,
  useOptionalClerk,
} from '@/shared/auth/use-optional-auth'

const clerkPublishableKey = getClerkPublishableKey()

type HomepageAuthControlsProps = {
  autoOpen?: boolean
  renderButton?: boolean
}

type ClerkWindow = Window & {
  Clerk?: {
    openSignIn?: () => unknown
    openSignUp?: () => unknown
    user?: unknown
    mountUserButton?: (element: HTMLElement) => unknown
    unmountUserButton?: (element: HTMLElement) => unknown
  }
}

const appContentElementId = 'ship-fast-app-content'
const clerkDialogSelector = '.cl-modalContent[role="dialog"]'
const publicLaunchPausedEventName = 'ship-fast:public-launch-paused'

const syncAuthModalBackgroundState = () => {
  if (typeof document === 'undefined') return

  const appContent = document.getElementById(appContentElementId)
  if (appContent === null) return

  const modalOpen = document.querySelector(clerkDialogSelector) !== null
  if (modalOpen) {
    appContent.setAttribute('aria-hidden', 'true')
    appContent.setAttribute('inert', '')
  } else {
    appContent.removeAttribute('aria-hidden')
    appContent.removeAttribute('inert')
  }
}

function HomepageAuthInner({
  autoOpen = false,
  renderButton = true,
}: HomepageAuthControlsProps) {
  const { isSignedIn } = useOptionalAuth()
  const { user } = useOptionalClerk()
  const isAdmin = useIsAdmin()
  const { hasPro, isLoading: isProLoading } = useProStatus({
    enabled: isSignedIn,
  })
  const hasAutoOpenedRef = useRef(false)
  const userButtonRef = useRef<HTMLDivElement | null>(null)
  const [isLaunchPauseOpen, setIsLaunchPauseOpen] = useState(false)
  const launchControl = useQuery(api.launchControl.getStatus, {})

  const openSignUp = () => {
    if (typeof window === 'undefined') return false
    const clerk = (window as ClerkWindow).Clerk
    // Open sign-up by default — the modal includes a "Sign in" link.
    // Falls back to openSignIn if openSignUp is unavailable.
    if (typeof clerk?.openSignUp === 'function') {
      try {
        void clerk.openSignUp()
        return true
      } catch {
        return false
      }
    }
    if (typeof clerk?.openSignIn !== 'function') return false

    try {
      void clerk.openSignIn()
      return true
    } catch {
      return false
    }
  }

  const openSignIn = () => {
    if (typeof window === 'undefined') return
    const clerk = (window as ClerkWindow).Clerk
    if (typeof clerk?.openSignIn !== 'function') return
    try {
      void clerk.openSignIn()
    } catch {
      // Clerk may still be loading; keep the pause dialog open and retryable.
    }
  }

  const handleSignUp = () => {
    if (launchControl?.enabled === true) {
      setIsLaunchPauseOpen(true)
      return
    }
    openSignUp()
  }

  useEffect(() => {
    if (typeof window === 'undefined') return

    let cancelled = false
    let attempts = 0
    let mountedUserButtonElement: HTMLElement | null = null
    let mountedClerk: ClerkWindow['Clerk']

    const syncWhenReady = () => {
      if (cancelled) return
      const clerk = (window as ClerkWindow).Clerk

      if (isSignedIn) {
        if (!renderButton) return
        if (
          userButtonRef.current &&
          typeof clerk?.mountUserButton === 'function'
        ) {
          try {
            mountedUserButtonElement = userButtonRef.current
            void clerk.mountUserButton(mountedUserButtonElement)
            mountedClerk = clerk
            return
          } catch {
            // Clerk can be authenticated before its imperative UI is ready.
          }
        }
      } else if (!autoOpen || hasAutoOpenedRef.current) {
        return
      } else {
        if (launchControl?.enabled === true) {
          hasAutoOpenedRef.current = true
          setIsLaunchPauseOpen(true)
          return
        }
        if (openSignUp()) {
          hasAutoOpenedRef.current = true
          return
        }
      }

      // A server-rendered signed-in header mounts before clerk-js has
      // loaded, so keep trying for as long as clerk-js may take (~20s).
      attempts += 1
      if (attempts < 400) window.setTimeout(syncWhenReady, 50)
    }

    syncWhenReady()

    return () => {
      cancelled = true
      if (
        mountedUserButtonElement &&
        typeof mountedClerk?.unmountUserButton === 'function'
      ) {
        void mountedClerk.unmountUserButton(mountedUserButtonElement)
      }
    }
  }, [autoOpen, isSignedIn, launchControl?.enabled, renderButton])

  useEffect(() => {
    if (typeof window === 'undefined') return

    syncAuthModalBackgroundState()
    const observer = new MutationObserver(syncAuthModalBackgroundState)
    observer.observe(document.body, { childList: true, subtree: true })

    return () => {
      observer.disconnect()
      const appContent = document.getElementById(appContentElementId)
      appContent?.removeAttribute('aria-hidden')
      appContent?.removeAttribute('inert')
    }
  }, [])

  useEffect(() => {
    const openPauseDialog = () => setIsLaunchPauseOpen(true)
    window.addEventListener(publicLaunchPausedEventName, openPauseDialog)
    return () =>
      window.removeEventListener(publicLaunchPausedEventName, openPauseDialog)
  }, [])

  const authControl = isSignedIn ? (
    <div
      className="animate-in fade-in-0 relative grid size-9 place-items-center duration-200"
      data-auth-state="signed-in"
    >
      {/* Avatar placeholder until Clerk's mountUserButton takes over this
          slot. The image is server-streamed (SsrAuthDetailsBoundary): the
          signed-in layout is in the first HTML chunk, the picture follows in
          the same response. */}
      <SsrAuthDetailsBoundary fallback={null}>
        {(details) => {
          const imageUrl = user?.imageUrl ?? details?.profile?.imageUrl ?? null
          return imageUrl ? (
            <img
              src={imageUrl}
              alt=""
              className="absolute inset-0 size-9 rounded-full object-cover"
              aria-hidden="true"
            />
          ) : null
        }}
      </SsrAuthDetailsBoundary>
      <div
        ref={userButtonRef}
        data-testid="auth-user-button"
        className="relative grid size-9 place-items-center"
      />
      <SsrAuthDetailsBoundary
        fallback={<ProAdminBadge isAdmin={isAdmin} hasPro={false} />}
      >
        {(details) => (
          <ProAdminBadge
            isAdmin={isAdmin || isAdminSystemRole(details?.profile?.systemRole)}
            hasPro={isProLoading ? details?.hasPro === true : hasPro}
          />
        )}
      </SsrAuthDetailsBoundary>
    </div>
  ) : (
    <div
      className="animate-in fade-in-0 duration-200"
      data-auth-state="signed-out"
    >
      <GlassPillButton
        className="pill--top-actions min-h-9 px-4 py-0 font-sans text-[13px] font-medium text-[#f0f0f5] [&>span:last-child]:gap-1.5"
        data-testid="auth-sign-up-button"
        onClick={handleSignUp}
      >
        Sign up
      </GlassPillButton>
    </div>
  )

  return (
    <>
      {renderButton ? authControl : null}
      <Dialog open={isLaunchPauseOpen} onOpenChange={setIsLaunchPauseOpen}>
        <DialogContent className="border-white/10 bg-[#081321]/96 p-0 text-white shadow-[0_32px_100px_rgba(0,0,0,0.55)] backdrop-blur-xl sm:max-w-md">
          <div className="border-b border-cyan-200/10 bg-[radial-gradient(circle_at_top,rgba(68,211,226,0.16),transparent_58%)] px-6 pb-5 pt-7">
            <div className="mb-5 grid size-11 place-items-center rounded-2xl border border-cyan-200/25 bg-cyan-200/10 text-cyan-100 shadow-[0_0_32px_rgba(68,211,226,0.14)]">
              <SparklesIcon className="size-5" aria-hidden="true" />
            </div>
            <DialogHeader className="gap-2 text-left">
              <DialogTitle className="text-2xl font-semibold tracking-tight text-white">
                New accounts open soon
              </DialogTitle>
              <DialogDescription className="max-w-[34ch] text-sm leading-6 text-white/64">
                We&apos;re making the next Ship Fast launch more reliable before
                welcoming new builders.
              </DialogDescription>
            </DialogHeader>
          </div>
          <div className="space-y-4 px-6 pb-6 pt-5">
            <p className="text-sm leading-6 text-white/72">
              Existing projects stay available. Already have an account? Sign in
              to continue where you left off.
            </p>
            <button
              type="button"
              onClick={openSignIn}
              className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold text-[#07111a] transition hover:bg-cyan-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-200/85 focus-visible:ring-offset-2 focus-visible:ring-offset-[#081321]"
            >
              Sign in to your project
              <ArrowRightIcon className="size-4" aria-hidden="true" />
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}

/**
 * Header auth control (Sign up pill or avatar + plan badge). Expects a
 * `<ClerkProvider>` above it when it needs Clerk UI; the anonymous sign-in
 * host wraps it via `HomepageAuthControlsWithClerk`. Kept free of Clerk's
 * React SDK so the server-rendered header does not pull Clerk into the entry
 * chunk — clerk-js arrives with the (preloaded) provider chunk.
 */
export function HomepageAuthControls({
  autoOpen = false,
  renderButton = true,
}: HomepageAuthControlsProps) {
  if (
    typeof clerkPublishableKey !== 'string' ||
    clerkPublishableKey.trim().length === 0
  ) {
    return null
  }

  return <HomepageAuthInner autoOpen={autoOpen} renderButton={renderButton} />
}
