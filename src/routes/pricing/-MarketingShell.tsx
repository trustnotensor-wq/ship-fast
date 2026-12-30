import { useEffect, useRef } from 'react'
import { Link, useRouter } from '@tanstack/react-router'
import { GlassDefs } from '@/features/home/components/GlassPill'
import { marketingHomeReturnState } from '@/lib/marketing-home-transition'
import styles from './MarketingShell.module.css'

const MARKETING_SHELL_PREWARM_DELAY_MS = 700
const MARKETING_SHELL_PREWARM_IDLE_TIMEOUT_MS = 1400

type IdleWindow = Window & {
  requestIdleCallback?: (
    callback: IdleRequestCallback,
    options?: IdleRequestOptions,
  ) => number
  cancelIdleCallback?: (handle: number) => void
}

export function MarketingShell({
  children,
  animateContent = true,
  footer = false,
  footerAtViewportBottom = false,
}: {
  children: React.ReactNode
  animateContent?: boolean
  footer?: boolean
  footerAtViewportBottom?: boolean
}) {
  const router = useRouter()
  const routerRef = useRef(router)
  useEffect(() => {
    routerRef.current = router
  }, [router])

  useEffect(() => {
    if (typeof window === 'undefined') return
    document.body.classList.add('sf-marketing-page')

    return () => {
      document.body.classList.remove('sf-marketing-page')
    }
  }, [])

  useEffect(() => {
    if (typeof window === 'undefined') return

    const idleWindow = window as IdleWindow
    let cancelled = false
    let didPrewarm = false
    let idleHandle: number | undefined
    let idleHandleUsesIdleCallback = false

    const prewarmInternalDestinations = () => {
      if (cancelled || didPrewarm) return
      didPrewarm = true

      void routerRef.current.preloadRoute({ to: '/' }).catch(() => undefined)
      void import('@/routes/index').catch(() => undefined)
      void import('@/features/home/components/HomePage').catch(() => undefined)
      void import('@/features/gallery/components/PublicGallery').catch(
        () => undefined,
      )
      void import('@/routes/pricing/-MarketingShell').catch(() => undefined)

      const homeRocket = new Image()
      homeRocket.decoding = 'async'
      homeRocket.width = 1920
      homeRocket.height = 1080
      homeRocket.src = '/assets/rocket-transparent.png'

      if ('fonts' in document) {
        void document.fonts.ready.then(() =>
          Promise.all([
            document.fonts.load('1em Archivo Black'),
            document.fonts.load('1em JetBrains Mono'),
          ]),
        )
      }
    }

    const delayHandle = window.setTimeout(() => {
      if (cancelled) return
      if (idleWindow.requestIdleCallback) {
        idleHandleUsesIdleCallback = true
        idleHandle = idleWindow.requestIdleCallback(
          prewarmInternalDestinations,
          {
            timeout: MARKETING_SHELL_PREWARM_IDLE_TIMEOUT_MS,
          },
        )
        return
      }

      idleHandleUsesIdleCallback = false
      idleHandle = window.setTimeout(
        prewarmInternalDestinations,
        MARKETING_SHELL_PREWARM_IDLE_TIMEOUT_MS,
      )
    }, MARKETING_SHELL_PREWARM_DELAY_MS)

    return () => {
      cancelled = true
      window.clearTimeout(delayHandle)
      if (idleHandle === undefined) return
      if (idleHandleUsesIdleCallback && idleWindow.cancelIdleCallback) {
        idleWindow.cancelIdleCallback(idleHandle)
      } else {
        window.clearTimeout(idleHandle)
      }
    }
  }, [])

  return (
    <>
      <div className={styles.chrome}>
        <GlassDefs />
      </div>

      <div
        className={[
          animateContent ? styles.pageEnter : undefined,
          footerAtViewportBottom ? styles.viewportPage : undefined,
        ]
          .filter(Boolean)
          .join(' ')}
      >
        <div
          className={
            footerAtViewportBottom ? styles.viewportContent : undefined
          }
        >
          {children}
        </div>

        {footer && (
          <footer className="site-footer">
            <span className="footer-brand">
              SHIP FAST © {new Date().getFullYear()}
            </span>
            <nav className="footer-nav" aria-label="Footer links">
              <Link
                to="/"
                preload="intent"
                resetScroll
                viewTransition
                state={marketingHomeReturnState}
              >
                Home
              </Link>
              <Link to="/pricing" preload="intent" viewTransition>
                Pricing
              </Link>
              <Link to="/referrals" preload="intent" viewTransition>
                Referrals
              </Link>
              <Link to="/about" preload="intent" viewTransition>
                About
              </Link>
              {/* Partner program disabled — Dub stack taken down. */}
              {/*
              {partnersEnabled ? (
                <Link to="/partners" preload="intent">
                  Partners
                </Link>
              ) : null}
              */}
              <Link to="/privacy" preload="intent" viewTransition>
                Privacy
              </Link>
              <Link to="/terms" preload="intent" viewTransition>
                Terms
              </Link>
            </nav>
          </footer>
        )}
      </div>
    </>
  )
}
