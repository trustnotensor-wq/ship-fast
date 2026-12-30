import { createFileRoute } from '@tanstack/react-router'

import { api } from '../../../convex/_generated/api'
import { createRuntimeConvexHttpClient } from '@/shared/convex/http-client'
import {
  getClientIp,
  hashClientIp,
} from '@/features/session/server/session-create-response'
import {
  sendSharedNotification,
  userRegisteredEvent,
} from '../../../convex/lib/slack_notifications_shared'

// ConvexError carries structured data in .data (e.g. {code, message}). The
// convex-browser client also throws plain Error/HTTPError for transport or
// auth failures. Extract a {code, message} payload either way.
function convexErrorPayload(
  error: unknown,
): { code?: string; message?: string } | null {
  if (error && typeof error === 'object' && 'data' in error) {
    const data = (error as { data: unknown }).data
    if (data && typeof data === 'object' && !Array.isArray(data)) {
      const payload = data as Record<string, unknown>
      return {
        code: typeof payload.code === 'string' ? payload.code : undefined,
        message:
          typeof payload.message === 'string' ? payload.message : undefined,
      }
    }
  }
  const message = error instanceof Error ? error.message : String(error)
  const match = message.match(/\{.*\}/)
  if (!match) return null
  try {
    const parsed = JSON.parse(match[0]) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null
    }
    const payload = parsed as Record<string, unknown>
    return {
      code: typeof payload.code === 'string' ? payload.code : undefined,
      message:
        typeof payload.message === 'string' ? payload.message : undefined,
    }
  } catch {
    return null
  }
}

function json(body: unknown, init?: ResponseInit) {
  return new Response(JSON.stringify(body), {
    ...init,
    headers: {
      'Cache-Control': 'no-store',
      'Content-Type': 'application/json',
      'X-Content-Type-Options': 'nosniff',
      ...init?.headers,
    },
  })
}

function getBearerToken(request: Request): string | null {
  const match = (request.headers.get('authorization') ?? '').match(
    /^Bearer\s+(.+)$/i,
  )
  return match?.[1]?.trim() || null
}

// Body is optional JSON `{ anonymousClientId }`. Anything malformed is treated
// as "no client id", which claims nothing (signup marker is still recorded).
const readAnonymousClientId = async (
  request: Request,
): Promise<string | undefined> => {
  try {
    const body = (await request.json()) as unknown
    if (!body || typeof body !== 'object') return undefined
    const value = (body as { anonymousClientId?: unknown }).anonymousClientId
    return typeof value === 'string' && value.length > 0 && value.length <= 200
      ? value
      : undefined
  } catch {
    return undefined
  }
}

// Link the caller's own guest sessions to their signed-in userId. A session is
// claimed only when it matches BOTH the clientIpHash derived server-side from
// request headers (unforgeable) AND the browser's anonymousClientId. IP alone
// handed strangers' sessions to newcomers on shared carrier CGNAT IPs; the
// client id alone is forgeable, the IP pins it to the caller's network. The
// userId comes from the Clerk JWT. Quota counting does not depend on this —
// loadGenerationAdmission counts signed-in quota per userId and anonymous
// quota per IP bucket directly.
async function claimAnonymousSessions(request: Request) {
  const token = getBearerToken(request)
  if (token === null) {
    return json(
      { error: 'Authentication required to claim anonymous sessions.' },
      { status: 401 },
    )
  }

  const clientIp = getClientIp(request)
  const clientIpHash = hashClientIp(clientIp)
  const anonymousClientId = await readAnonymousClientId(request)

  // Guard: if the server secret is not configured, the Convex mutation will
  // throw FORBIDDEN. Return a clear 500 so the misconfiguration is visible in
  // server logs instead of surfacing as a generic 403.
  if (!process.env.SHARE_BONUS_MUTATION_SECRET) {
    return json(
      {
        error:
          'Server configuration error: SHARE_BONUS_MUTATION_SECRET is not set.',
      },
      { status: 500 },
    )
  }

  const client = createRuntimeConvexHttpClient()
  client.setAuth(token)
  let result
  try {
    result = await client.mutation(
      api.sessions.claimAnonymousSessionsByIpMutation,
      {
        clientIpHash,
        anonymousClientId,
        secret: process.env.SHARE_BONUS_MUTATION_SECRET,
      },
    )
  } catch (error) {
    const payload = convexErrorPayload(error)
    const code = payload?.code
    const message =
      payload?.message ?? (error instanceof Error ? error.message : undefined)

    // AUTH_REQUIRED: convex rejected the bearer token (missing/invalid/
    // expired Clerk JWT) or getUserId() returned undefined.
    if (
      code === 'AUTH_REQUIRED' ||
      message?.includes('AuthenticationRequired') ||
      message?.includes('Unauthenticated') ||
      message?.includes('Invalid token')
    ) {
      return json(
        { error: 'Authentication required to claim anonymous sessions.' },
        { status: 401 },
      )
    }
    // FORBIDDEN: server-secret mismatch — the mutation is server-only.
    if (code === 'FORBIDDEN') {
      return json(
        { error: 'This operation can only be called from the server.' },
        { status: 403 },
      )
    }
    // Anything else is an upstream Convex failure — surface as 502, never
    // an unhandled 500 (which signals the API itself crashed).
    return json(
      { error: 'Failed to claim anonymous sessions. Try again.' },
      { status: 502 },
    )
  }

  // Best-effort Slack notification — never blocks the response.
  // Sends exactly one notification per user, on their first sign-in, and only
  // when we can resolve both a name and an email from the Clerk JWT.
  if (result.isNewUser) {
    let userId = 'unknown'
    let userName: string | undefined
    let userEmail: string | undefined
    try {
      const payload = token.split('.')[1]
      if (payload) {
        const decoded = JSON.parse(
          Buffer.from(payload, 'base64url').toString('utf-8'),
        )
        userId =
          decoded.sub ?? decoded['https://clerk.com/user_id'] ?? 'unknown'
        userEmail = decoded.email ?? decoded['https://clerk.com/email']

        // Build the full name from whichever fields the Clerk JWT template
        // exposes. A single `name` claim is preferred; otherwise combine
        // first/last name (Clerk can emit them separately depending on the
        // JWT template configuration). Both snake_case and camelCase variants
        // are checked, plus the Clerk-namespaced equivalents.
        const directName =
          decoded.name ?? decoded['https://clerk.com/name'] ?? undefined
        const firstName =
          decoded.first_name ??
          decoded.firstName ??
          decoded.given_name ??
          decoded['https://clerk.com/first_name'] ??
          undefined
        const lastName =
          decoded.last_name ??
          decoded.lastName ??
          decoded.family_name ??
          decoded['https://clerk.com/last_name'] ??
          undefined
        const composedName =
          [firstName, lastName].filter(Boolean).join(' ').trim() || undefined
        userName = directName ?? composedName
      }
    } catch {}

    if (userName && userEmail) {
      void sendSharedNotification(
        userRegisteredEvent({
          userId,
          userName,
          userEmail,
          ipHash: clientIpHash,
        }),
      ).catch(() => {})
    }
  }

  return json(result)
}

export const Route = createFileRoute('/api/claim-anon-sessions')({
  server: {
    handlers: {
      POST: async ({ request }) => claimAnonymousSessions(request),
    },
  },
})
