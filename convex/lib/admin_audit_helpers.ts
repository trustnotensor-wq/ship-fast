import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx } from '../_generated/server'
import {
  getUserEmail,
  getUserId,
  isUserAdmin,
} from './session/session_access_helpers'

export const ADMIN_AUDIT_SOURCES = ['slack', 'app', 'api', 'unknown'] as const

export type AdminAuditSource = (typeof ADMIN_AUDIT_SOURCES)[number]

/**
 * The notification correlation ID is a non-secret opaque handle. It is bounded
 * and restricted to URL-safe characters so a hostile query string cannot smuggle
 * arbitrary payloads (or another user's token) into the audit table.
 */
const CORRELATION_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/

export function normalizeCorrelationId(
  value: string | undefined | null,
): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return CORRELATION_ID_PATTERN.test(trimmed) ? trimmed : undefined
}

export function normalizeAdminAuditSource(
  value: string | undefined | null,
): AdminAuditSource {
  return (ADMIN_AUDIT_SOURCES as readonly string[]).includes(value ?? '')
    ? (value as AdminAuditSource)
    : 'unknown'
}

export type AdminActor = {
  actorSubject: string
  actorEmail?: string
  actorRole: 'admin'
}

/**
 * Resolves the acting admin from the *signed* Convex identity only. Returns
 * `null` for anybody else. Authority never comes from an email string supplied
 * by a caller, nor from the URL that was clicked.
 */
export async function resolveAdminActor(
  ctx: Parameters<typeof isUserAdmin>[0],
): Promise<AdminActor | null> {
  if (!(await isUserAdmin(ctx))) return null
  const actorSubject = await getUserId(ctx)
  if (actorSubject === undefined) return null
  const actorEmail = await getUserEmail(ctx)
  return {
    actorSubject,
    ...(actorEmail === undefined ? {} : { actorEmail }),
    actorRole: 'admin',
  }
}

export type RecordAdminAuditEventInput = {
  action: string
  resourceType: string
  resourceId: string
  source?: string
  correlationId?: string
  now?: number
}

/**
 * Writes one audit row when — and only when — the caller is a signed admin.
 * Non-admin callers produce no row: ordinary owners reading their own session
 * are not privileged access.
 */
export async function recordAdminAuditEvent(
  ctx: Pick<MutationCtx, 'auth' | 'db'>,
  input: RecordAdminAuditEventInput,
): Promise<Id<'adminAuditEvents'> | null> {
  const actor = await resolveAdminActor(ctx)
  if (actor === null) return null

  return ctx.db.insert('adminAuditEvents', {
    ...actor,
    action: input.action,
    resourceType: input.resourceType,
    resourceId: input.resourceId,
    source: normalizeAdminAuditSource(input.source),
    ...(normalizeCorrelationId(input.correlationId) === undefined
      ? {}
      : { correlationId: normalizeCorrelationId(input.correlationId) }),
    createdAt: input.now ?? Date.now(),
  })
}

/**
 * True when the admin is touching a resource that is not theirs. Admin access
 * to their own session is ordinary owner access and is not audited, which keeps
 * the audit table a record of *privileged* reach rather than of normal use.
 */
export async function isForeignResourceForActor(
  ctx: Parameters<typeof getUserId>[0],
  session: Pick<Doc<'sessions'>, 'userId'>,
): Promise<boolean> {
  const callerUserId = await getUserId(ctx)
  return session.userId === undefined || session.userId !== callerUserId
}
