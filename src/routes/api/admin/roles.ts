import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'

import { auditRoleChange } from '@/features/admin/server/admin-role-audit'
import {
  grantAdmin,
  inviteAdmin,
  listAdmins,
  revokeAdmin,
} from '@/features/admin/server/admin-roles'
import { verifyClerkJwtAndGetAdminIdentity } from '@/features/admin/server/clerk-jwt'

/**
 * Admin role management for the in-app admin panel.
 *
 * Path: POST /api/admin/roles
 *
 * The role lives in Clerk `publicMetadata`, so changing it needs
 * `CLERK_SECRET_KEY`. That secret must never reach a browser, which is why the
 * panel cannot talk to Clerk directly the way it talks to Convex — this route
 * exists to hold the secret on the server and do the write on the panel's
 * behalf.
 *
 * Authorization is the same contract as the MCP endpoint: a Clerk-signed
 * Bearer token whose `system_role` is `admin`, verified server-side by
 * `verifyClerkJwtAndGetAdminIdentity`. Anything else gets a stealth 404, so the
 * route is indistinguishable from one that does not exist. All the escalation
 * guards (no self-revoke, no removing the last admin, exact verified email
 * matching) live in `admin-roles.ts` and apply identically here and over MCP.
 */

const REQUEST_SCHEMA = z.discriminatedUnion('action', [
  z.object({ action: z.literal('list') }),
  z.object({
    action: z.literal('grant'),
    userId: z.string().min(1).optional(),
    email: z.string().min(3).optional(),
  }),
  z.object({
    action: z.literal('revoke'),
    userId: z.string().min(1).optional(),
    email: z.string().min(3).optional(),
  }),
  z.object({
    action: z.literal('invite'),
    email: z.string().min(3),
    redirectUrl: z.string().url().optional(),
  }),
])

function notFoundResponse(): Response {
  return new Response('Not Found', {
    status: 404,
    headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' },
  })
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    },
  })
}

function getBearerToken(request: Request): string | undefined {
  const match = (request.headers.get('authorization') ?? '').match(
    /^Bearer\s+(.+)$/i,
  )
  return match?.[1]?.trim() || undefined
}

export const Route = createFileRoute('/api/admin/roles')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const token = getBearerToken(request)
        if (!token) return notFoundResponse()

        const identity = await verifyClerkJwtAndGetAdminIdentity(token)
        if (!identity || !identity.isAdmin) return notFoundResponse()

        let body: unknown
        try {
          body = await request.json()
        } catch {
          return json({ ok: false, message: 'Invalid JSON body.' }, 400)
        }

        const parsed = REQUEST_SCHEMA.safeParse(body)
        if (!parsed.success) {
          return json({ ok: false, message: 'Unrecognised request.' }, 400)
        }
        const input = parsed.data

        if (input.action === 'list') {
          return json(await listAdmins())
        }

        if (input.action === 'invite') {
          const result = await inviteAdmin(
            input.email,
            input.redirectUrl === undefined
              ? {}
              : { redirectUrl: input.redirectUrl },
          )
          if (!result.ok) return json(result)
          const warning = await auditRoleChange(
            identity,
            'admin_role.invite',
            result.email,
            'app',
          )
          return json({
            ...result,
            ...(warning === undefined ? {} : { warning }),
          })
        }

        if (!input.userId && !input.email) {
          return json(
            {
              ok: false,
              code: 'USER_NOT_FOUND',
              message: 'Provide a userId or an email.',
            },
            400,
          )
        }

        const target = {
          ...(input.userId === undefined ? {} : { userId: input.userId }),
          ...(input.email === undefined ? {} : { email: input.email }),
        }

        const result =
          input.action === 'grant'
            ? await grantAdmin(target)
            : await revokeAdmin(target, identity.subject)

        if (!result.ok) return json(result)

        const warning = result.changed
          ? await auditRoleChange(
              identity,
              input.action === 'grant'
                ? 'admin_role.grant'
                : 'admin_role.revoke',
              result.user.userId,
              'app',
            )
          : undefined

        return json({
          ...result,
          ...(warning === undefined ? {} : { warning }),
        })
      },
    },
  },
})
