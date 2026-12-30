import { useEffect, useRef } from 'react'

const CORRELATION_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/
const KNOWN_SOURCES = new Set(['slack', 'app', 'api'])

export type AdminAccessAuditArgs = {
  action: string
  resourceType: string
  resourceId: string
  source?: string
  correlationId?: string
}

type RecordAccess = (args: AdminAccessAuditArgs) => Promise<unknown>

/**
 * Reads the non-secret provenance markers a canonical Slack link carries:
 * `?src=slack&cid=<opaque>`. Neither value grants any authority — they only
 * describe *which notification* led the operator here, so an audit row can be
 * correlated back to the alert. Authority is decided server-side from the
 * Clerk-signed identity.
 */
export function parseAccessProvenance(search: string): {
  source?: string
  correlationId?: string
} {
  const params = new URLSearchParams(
    search.startsWith('?') ? search.slice(1) : search,
  )
  const rawSource = params.get('src')?.trim().toLowerCase()
  const rawCorrelationId = params.get('cid')?.trim()

  return {
    ...(rawSource !== undefined && KNOWN_SOURCES.has(rawSource)
      ? { source: rawSource }
      : {}),
    ...(rawCorrelationId !== undefined &&
    CORRELATION_ID_PATTERN.test(rawCorrelationId)
      ? { correlationId: rawCorrelationId }
      : {}),
  }
}

/**
 * Fires one audit attempt per (resource, action) mount.
 *
 * It is called unconditionally rather than gated on a client-side admin check:
 * the client is not the authority. The Convex mutation writes a row only when
 * the *signed* identity is an admin, so a non-admin visitor's call is a no-op
 * and cannot fabricate an entry.
 */
export function useAdminAccessAudit(
  recordAccess: RecordAccess | undefined,
  args: AdminAccessAuditArgs | null,
): void {
  const firedKeyRef = useRef<string | null>(null)

  useEffect(() => {
    if (recordAccess === undefined || args === null) return
    const key = `${args.action}:${args.resourceType}:${args.resourceId}`
    if (firedKeyRef.current === key) return
    firedKeyRef.current = key

    void Promise.resolve(recordAccess(args)).catch(() => {
      // Auditing is observational. A failure here must never break the page the
      // operator came to look at.
    })
  }, [
    recordAccess,
    args?.action,
    args?.resourceType,
    args?.resourceId,
    args?.source,
    args?.correlationId,
  ])
}
