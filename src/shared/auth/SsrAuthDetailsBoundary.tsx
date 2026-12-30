import { Suspense, use, type ReactNode } from 'react'

import { useSsrAuthDetailsPromise, type SsrAuthDetails } from './ssr-auth'

type RenderDetails = (details: SsrAuthDetails | null) => ReactNode

function SsrAuthDetailsReader({
  promise,
  children,
}: {
  promise: Promise<SsrAuthDetails>
  children: RenderDetails
}) {
  return <>{children(use(promise))}</>
}

/**
 * Renders `children` with the server-streamed auth details (profile, Pro
 * state). On a signed-in document this is the ONLY place that suspends on
 * them: the server sends `fallback` in the first HTML chunk and React streams
 * the resolved markup into the same response when the details arrive (well
 * before clerk-js loads). Everything outside the boundary renders
 * immediately. With nothing to stream (signed out / unknown) `children(null)`
 * renders synchronously.
 *
 * Keep `children` hook-free and derive values the same way on both sides:
 * the browser hydrates this markup against the same resolved promise.
 */
export function SsrAuthDetailsBoundary({
  fallback,
  children,
}: {
  fallback: ReactNode
  children: RenderDetails
}) {
  const promise = useSsrAuthDetailsPromise()
  if (promise === null) return <>{children(null)}</>
  return (
    <Suspense fallback={fallback}>
      <SsrAuthDetailsReader promise={promise}>{children}</SsrAuthDetailsReader>
    </Suspense>
  )
}
