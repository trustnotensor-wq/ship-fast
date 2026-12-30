import { ScriptOnce } from '@tanstack/react-router'
import { getGlobalStartContext } from '@tanstack/react-start'
import { useEffect, useState, type ReactNode } from 'react'

import { setSsrSignedInHint } from './clerk-loaded'
import {
  publishStreamedSsrAuthDetails,
  readSsrAuthHolder,
  SsrAuthDetailsPromiseProvider,
  SsrAuthSeedProvider,
  SSR_SIGNED_IN_FLAG,
  unknownSsrAuthSeed,
  type RootSsrAuth,
  type SsrAuthSeed,
} from './ssr-auth'

const unknownRootSsrAuth: RootSsrAuth = {
  seed: unknownSsrAuthSeed,
  details: null,
}

/**
 * Root `beforeLoad` step — synchronous, never waits on the network. On the
 * server it returns the request middleware's locally verified seed plus the
 * UNAWAITED details promise; both are dehydrated with the root match (the
 * promise is streamed when it settles).
 *
 * In the browser it returns null: the hydrated root match already carries
 * the server's value, and after hydration clerk-js is the live source.
 */
export function resolveRootSsrAuth(): RootSsrAuth | null {
  if (typeof window !== 'undefined') return null
  let holder: ReturnType<typeof readSsrAuthHolder> = null
  try {
    holder = readSsrAuthHolder(getGlobalStartContext())
  } catch {
    // No request context (e.g. called outside a Start request).
  }
  // Only the seed and the details promise go into the (dehydrated) route
  // context — never the token accessor.
  return holder === null
    ? unknownRootSsrAuth
    : { seed: holder.seed, details: holder.details }
}

/**
 * Signed-in documents only: a nonce'd, self-removing inline script in the
 * first chunk that tells `getRouter` (which runs later, in the client entry)
 * to hold the Convex websocket until the user's token is ready. Carries no
 * token or user data. Renders nothing in the browser (ScriptOnce).
 */
export function SsrSignedInFlagScript({
  ssrAuth,
}: {
  ssrAuth: RootSsrAuth | null | undefined
}) {
  if (ssrAuth?.seed.status !== 'signed-in') return null
  return <ScriptOnce>{`window.${SSR_SIGNED_IN_FLAG}=1`}</ScriptOnce>
}

/**
 * Provides the request's auth seed (synchronous readers) and details promise
 * (`SsrAuthDetailsBoundary`). Captured once: client navigations re-run the
 * root `beforeLoad` (which returns null in the browser), but by then clerk-js
 * is the source of truth.
 *
 * When the details settle in the browser they are published to the
 * non-suspending store (applied after hydration). If the server found the
 * session ended (`invalid`), the seed is downgraded to `unknown` so the page
 * stops claiming a signed-in user before clerk-js confirms it.
 */
export function SsrAuthRoot({
  ssrAuth,
  children,
}: {
  ssrAuth: RootSsrAuth | null | undefined
  children: ReactNode
}) {
  const [initial] = useState<RootSsrAuth>(() => {
    const value = ssrAuth ?? unknownRootSsrAuth
    if (typeof window !== 'undefined') {
      setSsrSignedInHint(value.seed.status === 'signed-in')
    }
    return value
  })
  const [seed, setSeed] = useState<SsrAuthSeed>(initial.seed)

  useEffect(() => {
    const { details } = initial
    if (details === null) return
    let cancelled = false
    void details.then((value) => {
      if (cancelled) return
      publishStreamedSsrAuthDetails(value)
      if (value.session === 'invalid') {
        setSsrSignedInHint(false)
        setSeed(unknownSsrAuthSeed)
      }
    })
    return () => {
      cancelled = true
    }
  }, [initial])

  return (
    <SsrAuthSeedProvider value={seed}>
      <SsrAuthDetailsPromiseProvider
        value={seed.status === 'signed-in' ? initial.details : null}
      >
        {children}
      </SsrAuthDetailsPromiseProvider>
    </SsrAuthSeedProvider>
  )
}
