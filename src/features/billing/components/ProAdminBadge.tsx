type ProAdminBadgeProps = {
  isAdmin: boolean
  hasPro: boolean
  /**
   * Extra classes appended to the badge root. Lets callers nudge placement
   * (e.g. when anchoring to a smaller avatar) without redefining the look.
   */
  className?: string
}

const adminBadgeClass =
  'pointer-events-none absolute -bottom-1 -right-2 z-10 rounded-full border border-purple-950/20 bg-purple-400 px-1.5 py-0.5 text-[9px] font-black leading-none tracking-[0.08em] text-slate-950 shadow-[0_8px_18px_rgba(192,132,252,0.32)]'

const proBadgeClass =
  'pointer-events-none absolute -bottom-1 -right-2 z-10 rounded-full border border-cyan-950/20 bg-cyan-300 px-1.5 py-0.5 text-[9px] font-black leading-none tracking-[0.08em] text-slate-950 shadow-[0_8px_18px_rgba(103,232,249,0.28)]'

/**
 * Shared ADMIN/PRO status pill anchored to the bottom-right of an avatar.
 * Mirrors the badge originally rendered on the homepage Clerk user button so
 * the dashboard siderail account menu shows the exact same indicator.
 *
 * Admin takes precedence over Pro when both are true. Renders nothing when
 * the user is neither admin nor pro.
 */
export function ProAdminBadge({
  isAdmin,
  hasPro,
  className,
}: ProAdminBadgeProps) {
  if (isAdmin) {
    return (
      <span
        aria-label="Admin access"
        className={`${adminBadgeClass}${className ? ` ${className}` : ''}`}
      >
        ADMIN
      </span>
    )
  }
  if (hasPro) {
    return (
      <span
        aria-label="Pro plan active"
        className={`${proBadgeClass}${className ? ` ${className}` : ''}`}
      >
        PRO
      </span>
    )
  }
  return null
}
