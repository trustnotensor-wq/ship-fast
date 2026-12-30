import { getGlobalStartContext } from '@tanstack/react-start'

import { readSsrAuthHolder } from '@/shared/auth/ssr-auth'

/**
 * The current document request's Convex token, from the auth request
 * middleware (`src/start.ts`). Null outside a document request, when the
 * visitor is signed out/unknown, or when the Clerk mint failed or timed out.
 */
export async function readRequestConvexToken(): Promise<string | null> {
  let startContext: unknown
  try {
    startContext = getGlobalStartContext()
  } catch {
    return null
  }
  const holder = readSsrAuthHolder(startContext)
  return holder === null ? null : await holder.getConvexToken()
}
