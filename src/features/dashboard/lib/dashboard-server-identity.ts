import { createServerOnlyFn } from '@tanstack/react-start'

/**
 * Server-only entry points for the `/generate` loader (see
 * `../server/anonymous-identity.ts`). The imports live inside the
 * server-only bodies, so the request/cookie readers and the Convex HTTP
 * client never reach the client bundle that ships the route loaders.
 */
export const readServerAnonymousIdentity = createServerOnlyFn(
  async (): Promise<{
    ownerSecret: string | undefined
    anonymousClientId: string | undefined
  }> => {
    const { readRequestAnonymousIdentity } =
      await import('../server/anonymous-identity')
    return readRequestAnonymousIdentity()
  },
)
