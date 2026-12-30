import { ConvexHttpClient } from 'convex/browser'

import { api } from '../../../../convex/_generated/api'
import { createLogger } from '@/lib/logger'

/**
 * Writes one admin role change to the Convex audit log.
 *
 * Shared by the MCP route and `/api/admin/roles` so the two ways of changing a
 * role cannot record it differently — or, worse, so one of them cannot quietly
 * stop recording it at all.
 *
 * Best-effort on purpose. The Clerk write has already happened by the time this
 * runs, so throwing here would report a failure for a change that did take
 * effect. The caller surfaces the returned note in its response instead, which
 * makes an audit gap visible rather than silent.
 */
export type AdminRoleAuditActor = {
  subject: string
  email: string | undefined
}

export async function auditRoleChange(
  actor: AdminRoleAuditActor,
  action: string,
  targetId: string,
  source: 'app' | 'api',
): Promise<string | undefined> {
  const secret = process.env.SHARE_BONUS_MUTATION_SECRET
  const convexUrl = process.env.CONVEX_URL
  if (!secret || !convexUrl) return 'audit skipped: server not configured'

  try {
    const client = new ConvexHttpClient(convexUrl, { logger: false })
    await client.mutation(api.admin.recordRoleChange, {
      secret,
      actorSubject: actor.subject,
      ...(actor.email === undefined ? {} : { actorEmail: actor.email }),
      action,
      targetId,
      source,
    })
    return undefined
  } catch (error) {
    // The returned note is shown to the admin in the roles card, so it must
    // not carry the Convex transport envelope (`[CONVEXQO(recordRoleChange)]
    // [Request ID: ...] Server Error`) into the UI. The full error is logged
    // here instead — an audit gap still needs to be diagnosable.
    createLogger('admin-role-audit').error('admin_role_audit_write_failed', {
      action,
      targetId,
      source,
      errorName: error instanceof Error ? error.name : typeof error,
      errorMessage: error instanceof Error ? error.message : String(error),
      errorStack: error instanceof Error ? error.stack : undefined,
    })
    return 'audit write failed'
  }
}
