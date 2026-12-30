import { useQuery } from 'convex/react'

import { api } from '../../../../convex/_generated/api'

const formatBuildDuration = (durationMs: number | undefined) => {
  if (durationMs === undefined || !Number.isFinite(durationMs)) return null
  return `${Math.max(0, durationMs / 1000).toFixed(1)}s`
}

/**
 * Floating "Built with Ship Fast" badge overlay for the dashboard / gallery
 * live preview. Mirrors the HTML export badge (`injectShipFastBadge`) so the
 * branding is visually identical across deployed sites, exports, and the
 * in-app preview surface.
 *
 * Entitlement uses the same read-only subscription check as deployments
 * (`resolveDeploymentBadgeEntitlement` via `getSessionBadgeEntitlement`):
 * the badge shows when the session owner has no active subscription and the
 * paywall is not disabled. Renders nothing while loading or when not
 * entitled, so paid users see a clean preview.
 */
export function ShipFastPreviewBadge({
  sessionId,
}: {
  sessionId: string | undefined
}) {
  // Session id or deployment slug: the query resolves either (a published
  // subdomain's frame mounts with its slug before the session id is known).
  const entitlement = useQuery(
    api.sessions.getSessionBadgeEntitlement,
    sessionId ? { sessionId } : 'skip',
  )

  if (!sessionId || !entitlement || !entitlement.includeBadge) return null

  const buildDuration = formatBuildDuration(entitlement.buildDurationMs)

  return (
    <a
      data-ship-fast-export-badge="1"
      href="https://ship-fast.ai"
      target="_blank"
      rel="noopener noreferrer"
      style={{
        position: 'absolute',
        right: '16px',
        bottom: '16px',
        zIndex: 2147483000,
        display: 'inline-flex',
        alignItems: 'center',
        gap: '6px',
        padding: '8px 10px',
        borderRadius: '999px',
        background: 'rgba(8,10,18,.86)',
        color: '#fff',
        font: "600 12px/1.1 Inter,system-ui,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif",
        textDecoration: 'none',
        boxShadow: '0 10px 30px rgba(0,0,0,.22)',
        backdropFilter: 'blur(10px)',
        WebkitBackdropFilter: 'blur(10px)',
      }}
    >
      <span
        style={{
          display: 'inline-grid',
          width: '16px',
          height: '16px',
          placeItems: 'center',
          borderRadius: '50%',
          background: '#fff',
          color: '#0b0d12',
        }}
      >
        <img
          src="/favicon-32x32.png"
          alt=""
          width="16"
          height="16"
          aria-hidden="true"
          style={{ width: '16px', height: '16px', objectFit: 'contain' }}
        />
      </span>
      <span>
        Built with Ship Fast{buildDuration ? ` · ${buildDuration}` : ''}
      </span>
    </a>
  )
}
