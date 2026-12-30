/**
 *
 * Generated components run in a sandboxed iframe with no Convex client SDK.
 * This proxy lets them do CRUD via same-origin fetch('/api/convex-proxy').
 *
 * Security:
 * - Only allows the generatedAppData functions (list, get, upsert, remove, clearNamespace)
 * - The caller MUST prove it owns the session it names. `sessionId` arrives in
 *   the request body and is therefore attacker-chosen: on its own it scopes
 *   nothing. Ownership is proved by a Clerk bearer token or by the anonymous
 *   owner secret in the `x-ship-fast-owner-secret` header, and is verified
 *   against Convex before any generatedAppData call is made.
 *   (This comment previously claimed "apps can only access their own session's
 *   data" while the route was fully unauthenticated — it was not true, and
 *   anyone could read or wipe any session's app data by guessing an id.)
 * - Namespace is a free-form string for the app to organize its data (e.g. "todos", "inventory")
 * - Key is a free-form string identifier within the namespace
 * - Value is a JSON string
 * - Per-IP rate limited: every call spends our Convex function budget
 */

import { api } from '../../../../convex/_generated/api'
import type { Id } from '../../../../convex/_generated/dataModel'
import { createRuntimeConvexHttpClient } from '@/shared/convex/http-client'
import { readOwnerSecretHeader } from '@/shared/http/owner-secret'
import {
  isOwnerSecretThrottledError,
  ownerSecretThrottleResponse,
  withOwnerSecretThrottle,
} from '@/lib/owner-secret-throttle'
import { payloadTooLargeResponse, readBoundedJson } from '@/lib/bounded-body'
import { convexProxyHits, rateLimitByIp } from '@/lib/rate-limit'

const ALLOWED_OPERATIONS = new Set(['list', 'get', 'upsert', 'delete', 'clear'])

/** A single key/value write; not a bulk import channel. */
const MAX_PROXY_BODY_BYTES = 256_000
/** CRUD calls per IP per 10 minutes. */
const MAX_PROXY_CALLS = 300
/** Convex document ids are 32 lowercase alphanumerics. */
const CONVEX_DOCUMENT_ID_PATTERN = /^[a-z0-9]{32}$/

interface ConvexProxyRequestBody {
  operation: 'list' | 'get' | 'upsert' | 'delete' | 'clear'
  sessionId: string
  namespace: string
  key?: string
  value?: string
}

const jsonError = (message: string, status: number): Response =>
  new Response(JSON.stringify({ error: message }), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    },
  })

function getBearerToken(request: Request): string | undefined {
  const match = (request.headers.get('authorization') ?? '').match(
    /^Bearer\s+(.+)$/i,
  )
  return match?.[1]?.trim() || undefined
}

export async function createConvexProxyResponse(
  request: Request,
): Promise<Response> {
  if (request.method !== 'POST') {
    return new Response(
      JSON.stringify({ error: 'Method not allowed. Use POST.' }),
      { status: 405, headers: { 'Content-Type': 'application/json' } },
    )
  }

  const limited = rateLimitByIp(request, convexProxyHits, MAX_PROXY_CALLS)
  if (limited !== null) return limited

  const parsed = await readBoundedJson(request, MAX_PROXY_BODY_BYTES)
  if (!parsed.ok) {
    if (parsed.reason === 'too_large') return payloadTooLargeResponse()
    return jsonError('Invalid JSON body', 400)
  }
  if (
    parsed.value === null ||
    typeof parsed.value !== 'object' ||
    Array.isArray(parsed.value)
  ) {
    return jsonError('Invalid JSON body', 400)
  }
  const body = parsed.value as ConvexProxyRequestBody

  if (!body.operation || !ALLOWED_OPERATIONS.has(body.operation)) {
    return new Response(
      JSON.stringify({
        error: `Invalid operation. Must be one of: ${[...ALLOWED_OPERATIONS].join(', ')}`,
      }),
      { status: 400, headers: { 'Content-Type': 'application/json' } },
    )
  }

  if (!body.sessionId || typeof body.sessionId !== 'string') {
    return new Response(
      JSON.stringify({ error: 'Missing "sessionId" field' }),
      { status: 400, headers: { 'Content-Type': 'application/json' } },
    )
  }

  if (!body.namespace || typeof body.namespace !== 'string') {
    return new Response(
      JSON.stringify({ error: 'Missing "namespace" field' }),
      { status: 400, headers: { 'Content-Type': 'application/json' } },
    )
  }

  // Sanitize namespace — only allow alphanumeric, hyphens, underscores
  const sanitizedNamespace = body.namespace.replace(/[^a-zA-Z0-9_-]/g, '')
  if (sanitizedNamespace !== body.namespace) {
    return new Response(
      JSON.stringify({
        error:
          'Namespace contains invalid characters. Only alphanumeric, hyphens, underscores allowed.',
      }),
      { status: 400, headers: { 'Content-Type': 'application/json' } },
    )
  }

  // key is required for get, upsert, delete
  if (
    (body.operation === 'get' ||
      body.operation === 'upsert' ||
      body.operation === 'delete') &&
    (!body.key || typeof body.key !== 'string')
  ) {
    return new Response(
      JSON.stringify({
        error: `Operation "${body.operation}" requires "key" field`,
      }),
      { status: 400, headers: { 'Content-Type': 'application/json' } },
    )
  }

  // value is required for upsert
  if (
    body.operation === 'upsert' &&
    (body.value === undefined || typeof body.value !== 'string')
  ) {
    return new Response(
      JSON.stringify({
        error: 'Operation "upsert" requires "value" field (must be a string)',
      }),
      { status: 400, headers: { 'Content-Type': 'application/json' } },
    )
  }

  // ── Ownership ────────────────────────────────────────────────────────────
  // `sessionId` is attacker-chosen, so it is only meaningful once the caller
  // has proved it owns that session. Credentials travel exactly as they do on
  // every other session-scoped route: a Clerk bearer token, or the anonymous
  // owner secret in `x-ship-fast-owner-secret`.
  if (!CONVEX_DOCUMENT_ID_PATTERN.test(body.sessionId)) {
    return jsonError('"sessionId" must be a valid session id', 400)
  }
  const sessionId = body.sessionId as Id<'sessions'>
  const bearer = getBearerToken(request)
  const anonymousOwnerSecret = readOwnerSecretHeader(request)
  if (bearer === undefined && anonymousOwnerSecret === undefined) {
    return jsonError('Session ownership is required.', 401)
  }

  const client = createRuntimeConvexHttpClient()
  if (bearer !== undefined) client.setAuth?.(bearer)

  try {
    // Throttled so a wrong owner secret cannot be brute-forced against a
    // known session id.
    const ownership = await withOwnerSecretThrottle(
      body.sessionId,
      anonymousOwnerSecret,
      () =>
        client.query(api.sessions.getSessionOwnership, {
          sessionId,
          anonymousOwnerSecret,
        }),
    )
    if (!ownership.allowed) {
      return jsonError(
        'Not authorized for this session.',
        ownership.code === 'not_found' ? 404 : 403,
      )
    }
  } catch (error) {
    if (isOwnerSecretThrottledError(error)) return ownerSecretThrottleResponse()
    return jsonError('Could not verify session ownership.', 502)
  }

  try {
    const args = {
      sessionId: body.sessionId,
      namespace: sanitizedNamespace,
      key: body.key,
      value: body.value,
    }

    let result: unknown

    switch (body.operation) {
      case 'list':
        result = await client.query(api.generatedAppData.list, {
          sessionId: args.sessionId,
          namespace: args.namespace,
          anonymousOwnerSecret,
        })
        break

      case 'get':
        result = await client.query(api.generatedAppData.get, {
          sessionId: args.sessionId,
          namespace: args.namespace,
          key: args.key!,
          anonymousOwnerSecret,
        })
        break

      case 'upsert':
        result = await client.mutation(api.generatedAppData.upsert, {
          sessionId: args.sessionId,
          namespace: args.namespace,
          key: args.key!,
          value: args.value!,
          anonymousOwnerSecret,
        })
        break

      case 'delete':
        result = await client.mutation(api.generatedAppData.remove, {
          sessionId: args.sessionId,
          namespace: args.namespace,
          key: args.key!,
          anonymousOwnerSecret,
        })
        break

      case 'clear':
        result = await client.mutation(api.generatedAppData.clearNamespace, {
          sessionId: args.sessionId,
          namespace: args.namespace,
          anonymousOwnerSecret,
        })
        break
    }

    return new Response(JSON.stringify({ ok: true, data: result }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    return new Response(
      JSON.stringify({
        error: 'Convex operation failed',
        message,
        operation: body.operation,
      }),
      { status: 502, headers: { 'Content-Type': 'application/json' } },
    )
  }
}
