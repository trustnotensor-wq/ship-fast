import { convexQuery } from '@convex-dev/react-query'
import { useQuery } from '@tanstack/react-query'

import {
  settleIdentityGatedResult,
  useConvexAuthState,
} from '@/shared/auth/convex-auth-state'

import { api } from '../../../../convex/_generated/api'
import type { Id } from '../../../../convex/_generated/dataModel'

type GenerationViewArgs = {
  sessionId?: Id<'sessions'>
  lookup?: string
}

/**
 * Client-side composition of the split generation-view queries.
 *
 * `getGenerationView` still exists for server-side callers, but subscribing to
 * it re-reads fat artifact docs (preview/module/spec, ~100s of KB) on every
 * progress tick. This hook subscribes to the slim progress query (session +
 * tasks + events, which tick constantly) and the fat artifacts query (which
 * only re-runs when a new preview/module/spec doc lands), and returns the
 * same merged shape the old single query produced.
 *
 * Semantics match useQuery: undefined while either half loads, null when the
 * session is missing/inaccessible. A private session answers null to a caller
 * Convex does not know yet, so null is only reported once auth has settled;
 * before that it stays undefined (loading) — see `convex-auth-state`. Backed by TanStack Query + ConvexQueryClient
 * so a route loader can seed both halves during SSR; after hydration they are
 * the same live Convex subscriptions.
 */
export function useGenerationView(
  args: GenerationViewArgs | 'skip' | undefined,
) {
  const auth = useConvexAuthState()
  const progressQuery = useQuery(
    convexQuery(api.sessions.getGenerationProgress, args ?? 'skip'),
  )
  const artifactsQuery = useQuery(
    convexQuery(api.sessions.getGenerationArtifacts, args ?? 'skip'),
  )
  // Convex's own useQuery rethrows query errors during render; keep that
  // contract so the existing error boundaries still see them.
  if (progressQuery.error) throw progressQuery.error
  if (artifactsQuery.error) throw artifactsQuery.error

  const progress = progressQuery.data
  const artifacts = artifactsQuery.data

  if (progress === undefined || artifacts === undefined) return undefined
  if (progress === null || artifacts === null) {
    return settleIdentityGatedResult(null, auth)
  }
  return { ...progress, ...artifacts }
}

/**
 * Query options for the two halves of the generation view, for route loaders
 * that prefetch them into the SSR cache (see `generate.$sessionId.$.tsx`).
 * Must stay identical to the keys `useGenerationView` subscribes to.
 */
export const generationViewQueries = (args: GenerationViewArgs) =>
  [
    convexQuery(api.sessions.getGenerationProgress, args),
    convexQuery(api.sessions.getGenerationArtifacts, args),
  ] as const

/**
 * Just the slim half of the generation view (session + tasks + events): the
 * same query key `useGenerationView` subscribes to, so it shares that
 * subscription. Lets a server-rendered dashboard render everything that
 * depends on the session itself before the page sources (the fat half,
 * ~100s of KB, never put in HTML) arrive in the browser.
 */
export function useGenerationProgress(
  args: GenerationViewArgs | 'skip' | undefined,
) {
  const auth = useConvexAuthState()
  const progressQuery = useQuery(
    convexQuery(api.sessions.getGenerationProgress, args ?? 'skip'),
  )
  if (progressQuery.error) throw progressQuery.error
  return settleIdentityGatedResult(progressQuery.data, auth)
}
