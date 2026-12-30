import { convexQuery } from '@convex-dev/react-query'
import { useQuery } from '@tanstack/react-query'
import type {
  FunctionArgs,
  FunctionReference,
  FunctionReturnType,
} from 'convex/server'

type QueryReference = FunctionReference<'query'>

const argsSessionId = (queryKey: readonly unknown[] | undefined): unknown => {
  const args = queryKey?.[2]
  return typeof args === 'object' && args !== null && 'sessionId' in args
    ? args.sessionId
    : undefined
}

/**
 * Convex's `useQuery(query, args | 'skip')` contract — `undefined` while
 * loading, then the live value — backed by TanStack Query + ConvexQueryClient
 * instead of Convex's own hook.
 *
 * Convex's hook has no server-render path: it is always "loading" on the
 * server and during hydration, so anything gated on it pops in after the
 * page has painted. Through TanStack Query, a route loader can start the same
 * query on the server; its result is rendered into the first HTML, streamed
 * with it, hydrated into the browser cache, and resumed as the same live
 * websocket subscription.
 *
 * When only non-identity args change for the same session (e.g. an owner
 * secret read after mount), the previous value stays on screen until the new
 * one arrives instead of blinking back to "loading".
 */
export function useLiveQuery<Query extends QueryReference>(
  query: Query,
  args: FunctionArgs<Query> | 'skip',
  options: { throwOnError?: boolean } = {},
): FunctionReturnType<Query> | undefined {
  const options_ = convexQuery(query, args)
  const result = useQuery({
    ...options_,
    placeholderData: (previous, previousQuery) =>
      args !== 'skip' &&
      argsSessionId(previousQuery?.queryKey) !== undefined &&
      argsSessionId(previousQuery?.queryKey) ===
        argsSessionId(options_.queryKey)
        ? previous
        : undefined,
  })
  if (options.throwOnError && result.error) throw result.error
  return result.data as FunctionReturnType<Query> | undefined
}
