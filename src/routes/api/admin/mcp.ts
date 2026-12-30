import { createFileRoute } from '@tanstack/react-router'
import { ConvexHttpClient } from 'convex/browser'
import { z } from 'zod'

import { api } from '../../../../convex/_generated/api'
import { verifyClerkJwtAndGetAdminIdentity } from '@/features/admin/server/clerk-jwt'
import {
  grantAdmin,
  inviteAdmin,
  listAdmins,
  revokeAdmin,
} from '@/features/admin/server/admin-roles'
import { auditRoleChange } from '@/features/admin/server/admin-role-audit'

/**
 * MCP server endpoint for Ship-Fast admin maintenance operations.
 *
 * Path: POST /api/admin/mcp
 *
 * Authentication: Clerk OAuth JWT (Bearer token). Only users with
 * `system_role: admin` in Clerk publicMetadata are accepted.
 *
 * A request with no credentials receives a 401 carrying the RFC 9728
 * `WWW-Authenticate: Bearer resource_metadata=...` challenge, which is how MCP
 * clients discover where to run the OAuth flow. A request that presents
 * credentials we reject — malformed token, bad signature, non-admin user —
 * receives a stealth 404 (generic "Not Found" body, no MCP content, no auth
 * error details), so a probe with a stolen token learns nothing.
 *
 * Implements the MCP Streamable HTTP transport with JSON responses
 * (no SSE streaming). The JSON-RPC 2.0 protocol is handled directly —
 * `initialize`, `tools/list`, and `tools/call` are the only methods
 * needed for stateless tool invocation.
 *
 * Exposed tools:
 *  - `wipe_generations` — deletes all non-deleted generation sessions + their
 *    dependency graph on a target Convex deployment (dev/staging/prod).
 *  - `purge_caches` — purges sectionContentCache, translationCache, and
 *    galleryPreviewImages on a target deployment.
 *  - `list_admins` / `grant_admin` / `revoke_admin` / `invite_admin` — read and
 *    change who holds the `admin` system role. The role lives in Clerk
 *    publicMetadata, so these act on Clerk rather than on a deployment. Every
 *    change is written to the Convex audit log with the verified caller as the
 *    actor.
 *
 * OAuth discovery metadata is served by `server/middleware/oauth-well-known.ts`
 * at `/.well-known/oauth-protected-resource` and
 * `/.well-known/oauth-authorization-server`.
 */

// ─── Deployment URL map ─────────────────────────────────────────────────────

const CONVEX_DEPLOYMENT_URLS: Record<string, string> = {
  dev: 'https://adventurous-mastiff-582.convex.cloud',
  staging: 'https://lovable-lark-258.convex.cloud',
  prod: 'https://enduring-rat-447.convex.cloud',
}

// ─── Auth responses ─────────────────────────────────────────────────────────

/**
 * Stealth 404 for a caller that presented credentials we rejected (invalid
 * token, or a valid token for a non-admin user). Deliberately indistinguishable
 * from a route that does not exist, so probing with a stolen or guessed token
 * reveals nothing.
 *
 * Built fresh per call — a module-level `Response` cannot be returned twice,
 * because its body stream is consumed on first use.
 */
function notFoundResponse(): Response {
  return new Response('Not Found', {
    status: 404,
    headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' },
  })
}

/**
 * Challenge for a caller that presented no credentials at all.
 *
 * MCP clients (Claude Code, Devin) bootstrap OAuth by making an unauthenticated
 * request and reading the `WWW-Authenticate` challenge, per RFC 9728 §5.1. A
 * stealth 404 here would be strictly more secretive but would also make the
 * endpoint unusable: no client could ever discover where to authenticate. The
 * challenge leaks only that an OAuth-protected resource exists at this path —
 * it exposes no tool names, no admin surface, and no user data. Anything past
 * this point still requires a verified admin token.
 */
function unauthorizedResponse(request: Request): Response {
  const origin = new URL(request.url).origin
  const metadataUrl = `${origin}/.well-known/oauth-protected-resource`
  return new Response(JSON.stringify({ error: 'unauthorized' }), {
    status: 401,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      'WWW-Authenticate': `Bearer resource_metadata="${metadataUrl}"`,
    },
  })
}

// ─── Bearer token extraction ────────────────────────────────────────────────

function getBearerToken(request: Request): string | undefined {
  const auth = request.headers.get('authorization') ?? ''
  const match = auth.match(/^Bearer\s+(.+)$/i)
  return match?.[1]?.trim() || undefined
}

// ─── JSON-RPC helpers ───────────────────────────────────────────────────────

/**
 * A JSON-RPC response must echo the request's `id`. A request that arrived
 * without one is a notification, for which the spec expects no response body at
 * all; this transport still answers, so `null` is echoed — that is the spec's
 * own placeholder for "id could not be determined".
 */
function jsonRpcResult(id: string | number | null, result: unknown): Response {
  return new Response(JSON.stringify({ jsonrpc: '2.0', id, result }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })
}

function jsonRpcError(
  id: string | number | null,
  code: number,
  message: string,
): Response {
  return new Response(
    JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  )
}

// ─── Tool definitions ───────────────────────────────────────────────────────

const DEPLOYMENT_SCHEMA = z.enum(['dev', 'staging', 'prod'])

const ROLE_TARGET_SCHEMA = z.object({
  userId: z.string().min(1).optional(),
  email: z.string().min(3).optional(),
})

const INVITE_SCHEMA = z.object({
  email: z.string().min(3),
  redirectUrl: z.string().url().optional(),
})

const TOOLS = [
  {
    name: 'wipe_generations',
    description:
      'Wipe all generation sessions and their dependency graph (clonePages, exportArtifacts, userImages, tasks, generationEvents, generatedModules, siteSpecs, previews, edits, exports, deployments, galleryPreviewImages, etc.) on the target Convex deployment. Bounded per call — repeat until remaining is 0. Soft-deletes by default; pass hard=true to fully remove session rows. DANGEROUS on prod.',
    inputSchema: {
      type: 'object',
      properties: {
        deployment: {
          type: 'string',
          enum: ['dev', 'staging', 'prod'],
          description: 'Target Convex deployment',
        },
        hard: {
          type: 'boolean',
          description:
            'Hard-delete session rows (default: false = soft-delete)',
        },
      },
      required: ['deployment'],
    },
  },
  {
    name: 'purge_caches',
    description:
      'Purge AI content caches (sectionContentCache, translationCache, galleryPreviewImages + their file storage) on the target Convex deployment. Bounded per call — repeat until all remaining counts are 0.',
    inputSchema: {
      type: 'object',
      properties: {
        deployment: {
          type: 'string',
          enum: ['dev', 'staging', 'prod'],
          description: 'Target Convex deployment',
        },
      },
      required: ['deployment'],
    },
  },
  {
    name: 'list_admins',
    description:
      'List every account that currently holds the `admin` system role, with user id, email, and last sign-in.',
    inputSchema: { type: 'object', properties: {}, required: [] },
  },
  {
    name: 'grant_admin',
    description:
      'Promote an EXISTING account to the `admin` system role. Identify the target by `userId`, or by `email` which must match exactly one account and be verified on it. Idempotent. DANGEROUS: admin bypasses ownership checks across the product.',
    inputSchema: {
      type: 'object',
      properties: {
        userId: { type: 'string', description: 'Clerk user id (preferred)' },
        email: { type: 'string', description: 'Exact, verified email address' },
      },
      required: [],
    },
  },
  {
    name: 'revoke_admin',
    description:
      "Remove the `admin` system role from an account. Refuses to revoke the caller's own role, and refuses to remove the last remaining admin. Idempotent.",
    inputSchema: {
      type: 'object',
      properties: {
        userId: { type: 'string', description: 'Clerk user id (preferred)' },
        email: { type: 'string', description: 'Exact, verified email address' },
      },
      required: [],
    },
  },
  {
    name: 'invite_admin',
    description:
      'Invite a NEW person to join as an admin. Sends a Clerk invitation carrying the admin role, which applies when the invite is accepted; no password is ever set by us. Refuses an address that already has an account — use grant_admin for those.',
    inputSchema: {
      type: 'object',
      properties: {
        email: { type: 'string', description: 'Email address to invite' },
        redirectUrl: {
          type: 'string',
          description: 'Where the invite link lands',
        },
      },
      required: ['email'],
    },
  },
]

// ─── Tool handlers ──────────────────────────────────────────────────────────

type AdminIdentity = {
  subject: string
  email: string | undefined
  isAdmin: boolean
}

type ToolResult = {
  content: { type: 'text'; text: string }[]
  isError?: boolean
}

function textResult(payload: unknown, isError = false): ToolResult {
  return {
    content: [
      {
        type: 'text',
        text:
          typeof payload === 'string'
            ? payload
            : JSON.stringify(payload, null, 2),
      },
    ],
    ...(isError ? { isError: true } : {}),
  }
}

async function handleToolCall(
  name: string,
  args: Record<string, unknown>,
  identity: AdminIdentity,
): Promise<ToolResult> {
  const secret = process.env.SHARE_BONUS_MUTATION_SECRET
  if (!secret) {
    return {
      content: [{ type: 'text', text: 'Server error: secret not configured' }],
      isError: true,
    }
  }

  if (name === 'wipe_generations') {
    const deployment = DEPLOYMENT_SCHEMA.safeParse(args.deployment)
    if (!deployment.success) {
      return {
        content: [
          { type: 'text', text: `Invalid deployment: ${args.deployment}` },
        ],
        isError: true,
      }
    }

    const convexUrl = CONVEX_DEPLOYMENT_URLS[deployment.data]
    const client = new ConvexHttpClient(convexUrl, { logger: false })
    const result = await client.mutation(api.admin.wipeGenerations, {
      secret,
      hard: args.hard === true,
    })

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              deployment: deployment.data,
              ...result,
              message:
                result.remaining > 0
                  ? `${result.wiped} sessions wiped this batch. Call again to continue (remaining > 0).`
                  : `${result.wiped} sessions wiped. All clean (remaining = 0).`,
            },
            null,
            2,
          ),
        },
      ],
    }
  }

  if (name === 'purge_caches') {
    const deployment = DEPLOYMENT_SCHEMA.safeParse(args.deployment)
    if (!deployment.success) {
      return {
        content: [
          { type: 'text', text: `Invalid deployment: ${args.deployment}` },
        ],
        isError: true,
      }
    }

    const convexUrl = CONVEX_DEPLOYMENT_URLS[deployment.data]
    const client = new ConvexHttpClient(convexUrl, { logger: false })
    const result = await client.mutation(api.admin.purgeCaches, { secret })

    const allClean =
      result.remaining.sectionContentCache === 0 &&
      result.remaining.translationCache === 0 &&
      result.remaining.galleryPreviewImages === 0

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            {
              deployment: deployment.data,
              ...result,
              message: allClean
                ? 'All caches purged. All clean (remaining = 0).'
                : 'Some caches still have rows. Call again to continue.',
            },
            null,
            2,
          ),
        },
      ],
    }
  }

  if (name === 'list_admins') {
    const result = await listAdmins()
    if (!result.ok) return textResult(result, true)
    return textResult({
      count: result.admins.length,
      truncated: result.truncated,
      admins: result.admins,
    })
  }

  if (name === 'grant_admin' || name === 'revoke_admin') {
    const target = ROLE_TARGET_SCHEMA.safeParse(args)
    if (!target.success) {
      return textResult('Provide a userId or an email.', true)
    }
    if (!target.data.userId && !target.data.email) {
      return textResult('Provide a userId or an email.', true)
    }

    const result =
      name === 'grant_admin'
        ? await grantAdmin(target.data)
        : await revokeAdmin(target.data, identity.subject)

    if (!result.ok) return textResult(result, true)

    const auditNote = result.changed
      ? await auditRoleChange(
          identity,
          name === 'grant_admin' ? 'admin_role.grant' : 'admin_role.revoke',
          result.user.userId,
          'api',
        )
      : undefined

    return textResult({
      ...result,
      ...(auditNote === undefined ? {} : { warning: auditNote }),
    })
  }

  if (name === 'invite_admin') {
    const parsed = INVITE_SCHEMA.safeParse(args)
    if (!parsed.success) return textResult('An email is required.', true)

    const result = await inviteAdmin(
      parsed.data.email,
      parsed.data.redirectUrl === undefined
        ? {}
        : { redirectUrl: parsed.data.redirectUrl },
    )
    if (!result.ok) return textResult(result, true)

    const auditNote = await auditRoleChange(
      identity,
      'admin_role.invite',
      result.email,
      'api',
    )
    return textResult({
      ...result,
      ...(auditNote === undefined ? {} : { warning: auditNote }),
    })
  }

  return textResult(`Unknown tool: ${name}`, true)
}

// ─── JSON-RPC request handler ───────────────────────────────────────────────

/**
 * JSON-RPC 2.0 envelope. `id` is absent on notifications, which is why it is
 * optional rather than nullable. `params` stays `unknown` — each method
 * narrows its own params below.
 */
const JSON_RPC_ENVELOPE_SCHEMA = z.object({
  jsonrpc: z.literal('2.0'),
  id: z.union([z.string(), z.number()]).optional(),
  method: z.string(),
  params: z.unknown().optional(),
})

const TOOL_CALL_PARAMS_SCHEMA = z.object({
  name: z.string().min(1),
  arguments: z.record(z.string(), z.unknown()).optional(),
})

async function handleJsonRpc(
  request: Request,
  identity: AdminIdentity,
): Promise<Response> {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return jsonRpcError(null, -32700, 'Parse error')
  }

  const parsed = JSON_RPC_ENVELOPE_SCHEMA.safeParse(body)
  if (!parsed.success) {
    // Salvage the id from a malformed envelope where we can, so the client can
    // still correlate the error with the request it sent.
    const salvagedId =
      body !== null && typeof body === 'object' && 'id' in body ? body.id : null
    const id =
      typeof salvagedId === 'string' || typeof salvagedId === 'number'
        ? salvagedId
        : null
    return jsonRpcError(id, -32600, 'Invalid Request')
  }

  const msg = parsed.data
  const id = msg.id ?? null

  // initialize
  if (msg.method === 'initialize') {
    return jsonRpcResult(id, {
      protocolVersion: '2025-06-18',
      capabilities: { tools: { listChanged: true } },
      serverInfo: { name: 'shipfast-admin', version: '1.0.0' },
    })
  }

  // notifications/initialized — no response needed (but we return 202)
  if (msg.method === 'notifications/initialized') {
    return new Response(null, { status: 202 })
  }

  // tools/list
  if (msg.method === 'tools/list') {
    return jsonRpcResult(id, { tools: TOOLS })
  }

  // tools/call
  if (msg.method === 'tools/call') {
    const params = TOOL_CALL_PARAMS_SCHEMA.safeParse(msg.params)
    if (!params.success) {
      return jsonRpcError(id, -32602, 'Missing tool name')
    }

    try {
      const result = await handleToolCall(
        params.data.name,
        params.data.arguments ?? {},
        identity,
      )
      return jsonRpcResult(id, result)
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown error'
      return jsonRpcResult(id, {
        content: [{ type: 'text', text: `Error: ${message}` }],
        isError: true,
      })
    }
  }

  return jsonRpcError(id, -32601, `Method not found: ${msg.method}`)
}

// ─── Route handler ──────────────────────────────────────────────────────────

async function handleMcpRequest(request: Request): Promise<Response> {
  // 1. Extract + verify Bearer token
  const token = getBearerToken(request)
  if (!token) return unauthorizedResponse(request)

  const identity = await verifyClerkJwtAndGetAdminIdentity(token)
  if (!identity || !identity.isAdmin) return notFoundResponse()

  // 2. Handle JSON-RPC request
  if (request.method === 'POST') {
    return handleJsonRpc(request, identity)
  }

  // GET/DELETE — not needed for stateless mode, return 405
  return new Response(null, { status: 405 })
}

export const Route = createFileRoute('/api/admin/mcp')({
  server: {
    handlers: {
      POST: async ({ request }) => handleMcpRequest(request),
      GET: async ({ request }) => handleMcpRequest(request),
      DELETE: async ({ request }) => handleMcpRequest(request),
    },
  },
})
