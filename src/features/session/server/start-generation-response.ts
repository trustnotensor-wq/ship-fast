import type { Id } from '../../../../convex/_generated/dataModel'
import { api } from '../../../../convex/_generated/api'
import { startVpsGeneration } from '@/features/generation/server/vps-generation-handler'
import { createRuntimeConvexHttpClient } from '@/shared/convex/http-client'
import { checkRateLimit, generationHits } from '@/lib/rate-limit'
import { admitModelCall, modelSpendBlockedResponse } from '@/lib/spend-cap'
import {
  getClientIp,
  hashClientIp,
} from '@/features/session/server/session-create-response'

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

type StartGenerationDependencies = {
  authenticate?: (token: string) => Promise<boolean>
  start?: typeof startVpsGeneration
  /**
   * Resolves whether the session is still a speculative draft. Injectable so
   * the guard can be exercised without a live Convex deployment.
   */
  isDraftSession?: (
    sessionId: Id<'sessions'>,
    token: string,
  ) => Promise<boolean>
}

const authenticateBearerToken = async (token: string): Promise<boolean> => {
  try {
    const client = createRuntimeConvexHttpClient(10_000)
    client.setAuth(token)
    await client.query(api.billing.getSubscriptionStatus, {})
    return true
  } catch {
    return false
  }
}

/**
 * Reads the session and reports whether it is still a speculative draft.
 *
 * A read failure returns `false` (treat as non-draft): this guard exists to
 * close a quota-bypass path, not to become a new way to fail an ordinary
 * regenerate when Convex hiccups.
 */
const resolveIsDraftSession = async (
  sessionId: Id<'sessions'>,
  token: string,
): Promise<boolean> => {
  try {
    const client = createRuntimeConvexHttpClient(10_000)
    client.setAuth(token)
    const session = await client.query(
      api.sessions.getGenerationSessionPublic,
      {
        sessionId,
        secret: process.env.SHARE_BONUS_MUTATION_SECRET,
      },
    )
    return session !== null && session.isDraft === true
  } catch {
    return false
  }
}

/**
 * Starts VPS generation for an existing session. Used by the dashboard
 * regenerate button after the Convex `regenerateSession` mutation creates
 * the new session. The mutation handles admin-only access control; this
 * route just bridges the Convex-created session to the warm VPS engine.
 */
export async function createStartGenerationResponse(
  request: Request,
  sessionIdParam: string,
  dependencies: StartGenerationDependencies = {},
): Promise<Response> {
  // Rate limit: max 5 generation starts per 10 minutes per IP.
  const ipHash = hashClientIp(getClientIp(request))
  if (!checkRateLimit(ipHash, generationHits, 5, 10 * 60 * 1000)) {
    return json(
      { error: 'Too many generation requests. Please wait a few minutes.' },
      { status: 429 },
    )
  }

  const token = getBearerToken(request)
  if (token === null) {
    return json({ error: 'Authentication required.' }, { status: 401 })
  }

  const isAuthenticated = await (
    dependencies.authenticate ?? authenticateBearerToken
  )(token)
  if (!isAuthenticated) {
    return json({ error: 'Authentication required.' }, { status: 401 })
  }

  const sessionId = sessionIdParam as Id<'sessions'>

  // Enforce the draft invariant that was, until now, only asserted in a
  // comment ("drafts ... never start generation",
  // convex/lib/session/session_creation_helpers.ts).
  //
  // `isDraft` is a client-supplied field on session creation, and a draft is
  // excluded from the generation quota *and* from the per-IP session-create
  // rate limit. Without this check, `POST /api/sessions/create {isDraft:true}`
  // followed by this route generated a site for free, unlimited times — the
  // whole quota system bypassed by one boolean. Drafts are promoted by
  // re-posting the workspace with `isDraft:false`, which is where generation
  // legitimately starts, so rejecting here breaks no real flow.
  const isDraft = await (dependencies.isDraftSession ?? resolveIsDraftSession)(
    sessionId,
    token,
  )
  if (isDraft) {
    return json(
      {
        error:
          'This session is still a draft. Publish it before starting generation.',
      },
      { status: 400 },
    )
  }

  // Admission happens only after Convex validates the bearer token. Otherwise
  // a cross-site POST with a forged or absent token could spend the global
  // model-call allowance before ownership validation rejects the request.
  // The `generation.enabled` kill-switch is enforced inside the
  // `regenerateSession` mutation that created this session; only the daily
  // spend cap remains to check here.
  const spend = admitModelCall()
  if (!spend.allowed) return modelSpendBlockedResponse()

  try {
    const result = await (dependencies.start ?? startVpsGeneration)({
      sessionId,
      bearerToken: token,
      appOrigin: new URL(request.url).origin,
    })

    if (result.status === 'skipped') {
      return json({ status: 'skipped', reason: result.reason }, { status: 200 })
    }

    if (result.status === 'failed') {
      return json(
        { status: 'failed', error: 'Generation failed' },
        { status: 500 },
      )
    }

    return json({ status: 'started', sessionId })
  } catch {
    return json(
      { status: 'failed', error: 'Generation failed' },
      { status: 500 },
    )
  }
}
