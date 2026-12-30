import type { QueryClient } from '@tanstack/react-query'
import { createServerFn } from '@tanstack/react-start'

import { prefetchSiteDocument } from '@/features/generation/server/prefetch-site-document'
import type { SessionPageOutcome } from '@/features/generation/server/session-page-waiter'
import { generationViewQueries } from '@/features/session/hooks/useGenerationView'

/**
 * Resolves when the session's page exists — its homepage is renderable — or
 * when there is nothing left to wait for (failed, missing, past the
 * generation deadline). While the page is being built it simply does not
 * resolve: `/generate/<id>` renders its loader as the Suspense fallback of
 * this promise, on the server for a document request and in the browser for
 * an in-app navigation, and the content replaces it the moment it resolves.
 *
 * One call is held at most 100 s (below TanStack Start's fixed 120 s SSR
 * stream lifetime); a call that reaches that limit while the page is still
 * being built answers `building`, and the browser calls again
 * (`waitForPageInBrowser`).
 *
 * The wait itself is one shared Convex websocket subscription per session on
 * the app host (`session-page-waiter.ts`); the import stays inside the
 * handler so it, and the server secret it reads, never reach the client
 * bundle.
 */
export const waitForSessionPage = createServerFn()
  .validator((lookup: string) => lookup)
  .handler(async ({ data: lookup }): Promise<SessionPageOutcome> => {
    const { waitForSessionPageOnServer } =
      await import('@/features/generation/server/session-page-waiter')
    const outcome = await waitForSessionPageOnServer(lookup)
    // The frame's document (with the in-frame health bridge) is read now,
    // so the frame's own request — sent the moment the dashboard renders, on
    // a document request or an in-app navigation alike — finds it under way.
    if (outcome === 'ready') prefetchSiteDocument(lookup, null, true)
    return outcome
  })

/**
 * Browser side: calls `waitForSessionPage` until it settles — each call held
 * open on the server, never a poll — then makes sure the generation view the
 * dashboard renders from is current, so it mounts with the finished page.
 * Never rejects and never answers `building`: a failed or aborted call ends
 * the wait (`deadline`) and the dashboard's live queries take over.
 */
export const waitForPageInBrowser = async (
  queryClient: QueryClient,
  lookup: string,
  signal?: AbortSignal,
): Promise<SessionPageOutcome> => {
  const [progressQuery, artifactsQuery] = generationViewQueries({ lookup })
  // Read alongside the wait, not after it: a finished site's data is usually
  // here by the time the server answers.
  const views = Promise.allSettled([
    queryClient.ensureQueryData(progressQuery),
    queryClient.ensureQueryData(artifactsQuery),
  ])
  let outcome: SessionPageOutcome = 'deadline'
  try {
    do {
      outcome = await waitForSessionPage({ data: lookup, signal })
    } while (outcome === 'building')
  } catch {
    // Aborted (navigated away) or the request failed: stop waiting.
    outcome = 'deadline'
  }
  if (signal?.aborted) return outcome
  await views
  // A view read while the page was still being built is refreshed once (the
  // live subscription usually has already).
  const status = queryClient.getQueryData<{ session?: { status?: string } }>(
    progressQuery.queryKey,
  )?.session?.status
  if (outcome === 'ready' && status !== 'preview_ready') {
    await Promise.allSettled([
      queryClient.fetchQuery({ ...progressQuery, staleTime: 0 }),
      queryClient.fetchQuery({ ...artifactsQuery, staleTime: 0 }),
    ])
  }
  return outcome
}
