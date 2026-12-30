import { timingSafeEqual } from '@/lib/timingSafeEqual'

/**
 * Name of the shared server-caller secret.
 *
 * Read through a computed member access on purpose. A literal
 * `process.env.SHARE_BONUS_MUTATION_SECRET` is a textual substitution target
 * for the bundler, and a build-time `define` for it with an `|| ''` fallback is
 * exactly how an empty string got baked into the production bundle — which
 * silently answered 403 on every server-gated route while the container env
 * sat there holding the correct value.
 */
export const SERVER_MUTATION_SECRET_ENV = 'SHARE_BONUS_MUTATION_SECRET'

/** The shared server secret, read at runtime. */
export function readServerMutationSecret(): string | undefined {
  const secret = process.env[SERVER_MUTATION_SECRET_ENV]
  return typeof secret === 'string' && secret.length > 0 ? secret : undefined
}

/**
 * Gate a server-only route.
 *
 * Returns a 403 Response when the caller is not this server, otherwise null.
 * One call rather than a boolean plus a separate response body, so a route
 * cannot accept the caller and still forget to reject — the shape these
 * routes had drifted into.
 *
 * The rejection names the missing variable when the deployment has not set it.
 * A bare "can only be called from the server" reads like a caller bug, which
 * is how a misconfigured build got misdiagnosed for days.
 */
export function requireServerCaller(request: Request): Response | null {
  const expected = readServerMutationSecret()
  if (!expected) {
    console.error(
      `[server-secret] ${SERVER_MUTATION_SECRET_ENV} is not set in this ` +
        `deployment — every server-gated route will reject. Set it on the ` +
        `container/host environment.`,
    )
    return Response.json(
      {
        error: 'This operation can only be called from the server.',
        reason: `${SERVER_MUTATION_SECRET_ENV} is not set in this deployment`,
      },
      { status: 403 },
    )
  }

  const provided = request.headers.get('x-server-mutation-secret')
  if (typeof provided !== 'string' || provided.length === 0) {
    return Response.json(
      { error: 'This operation can only be called from the server.' },
      { status: 403 },
    )
  }
  if (!timingSafeEqual(provided, expected)) {
    return Response.json(
      { error: 'This operation can only be called from the server.' },
      { status: 403 },
    )
  }
  return null
}
