import { createMiddleware, createStart } from '@tanstack/react-start'

import { shouldAuthenticateRequest } from '@/shared/auth/ssr-auth-scope'
import {
  SSR_AUTH_CONTEXT_KEY,
  type SsrAuthHolder,
} from '@/shared/auth/ssr-auth'

/**
 * Authenticated SSR: verify the Clerk session for app documents so the
 * server knows the signed-in user, `ClerkProvider` receives its SSR state, and
 * the root route can render the signed-in layout in the first HTML chunk.
 *
 * Nothing here waits on the network: the session JWT is verified locally,
 * and the per-user details (profile, Pro state) are started here but handed
 * to the router as an unawaited promise that React streams in.
 *
 * Customer-site hosts and API/asset paths are skipped entirely (see
 * `shouldAuthenticateRequest`). Everything heavy is imported inside the
 * server handler: the Start compiler strips `.server()` bodies from the client
 * build, and the dynamic import keeps Clerk's backend SDK and the Convex HTTP
 * client out of every client chunk.
 */
const ssrAuthMiddleware = createMiddleware().server(
  async ({ request, next, handlerType }) => {
    if (!shouldAuthenticateRequest(request)) return next()

    const ssrAuth = await import('@/shared/auth/server/ssr-auth-request')

    let authentication: Awaited<
      ReturnType<typeof ssrAuth.authenticateDocumentRequest>
    >
    try {
      authentication = await ssrAuth.authenticateDocumentRequest(request)
    } catch (error) {
      // A Clerk failure (bad keys, JWKS outage) must not take the page down:
      // render it exactly as before SSR auth — unauthenticated, resolved by
      // clerk-js in the browser.
      console.warn(
        '[ssr-auth] Clerk request authentication failed; rendering without it:',
        error instanceof Error ? error.message : String(error),
      )
      const result = await next()
      ssrAuth.applySsrAuthResponseHeaders(result.response, false, request)
      return result
    }

    // Never redirect (no Clerk handshake round trip): render as `unknown`.
    if (authentication.kind === 'unresolved') {
      const result = await next()
      ssrAuth.applySsrAuthResponseHeaders(result.response, false, request)
      return result
    }

    const holder: SsrAuthHolder | undefined =
      handlerType === 'router'
        ? {
            seed: authentication.seed,
            details: authentication.signedIn
              ? authentication.startDetails()
              : null,
            getConvexToken: authentication.getConvexToken,
          }
        : undefined

    const result = await next({
      context: {
        ...authentication.clerkContext,
        ...(holder === undefined ? {} : { [SSR_AUTH_CONTEXT_KEY]: holder }),
      },
    })

    authentication.responseHeaders.forEach((value, key) => {
      result.response.headers.append(key, value)
    })
    ssrAuth.applySsrAuthResponseHeaders(
      result.response,
      authentication.signedIn,
      request,
    )
    return result
  },
)

export const startInstance = createStart(() => ({
  requestMiddleware: [ssrAuthMiddleware],
}))
