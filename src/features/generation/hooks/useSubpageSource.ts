import { convexQuery } from '@convex-dev/react-query'
import { useQuery } from '@tanstack/react-query'
import type { FunctionReturnType } from 'convex/server'

import { api } from '@/../convex/_generated/api'
import type { Id } from '@/../convex/_generated/dataModel'

export type SubpageSourceResult =
  | FunctionReturnType<typeof api.sessions.getSubpage>
  | undefined

/** The `.html`-less alias a missing `<page>.html` key falls back to. */
export const subpageAliasKey = (moduleKey: string): string | undefined => {
  const stem = moduleKey.endsWith('.html') ? moduleKey.slice(0, -5) : ''
  return stem && !stem.endsWith('/') ? stem : undefined
}

/** Exact stored keys win. Only a confirmed missing .html key enables its alias. */
export const useSubpageSource = (
  sessionId: Id<'sessions'> | undefined,
  moduleKey: string,
): SubpageSourceResult => {
  const exactQuery = useQuery(
    convexQuery(
      api.sessions.getSubpage,
      sessionId === undefined || moduleKey === ''
        ? 'skip'
        : { sessionId, moduleKey },
    ),
  )
  const exact = exactQuery.data
  const aliasKey = exact === null ? subpageAliasKey(moduleKey) : undefined
  const aliasQuery = useQuery(
    convexQuery(
      api.sessions.getSubpage,
      sessionId === undefined || aliasKey === undefined
        ? 'skip'
        : { sessionId, moduleKey: aliasKey },
    ),
  )
  // Convex's own useQuery rethrows query errors during render; keep that
  // contract so the existing error boundaries still see them.
  if (exactQuery.error) throw exactQuery.error
  if (aliasQuery.error) throw aliasQuery.error
  const alias = aliasQuery.data

  // Keep undefined (loading/skipped) distinct from null (confirmed missing).
  return exact !== null ? exact : aliasKey === undefined ? null : alias
}
