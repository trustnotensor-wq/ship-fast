/**
 * Presentation rules for the 30-day editing grace window.
 *
 * The server decides whether editing is permitted; this only decides what the
 * customer is told about it. Kept separate from the component so the copy and
 * the escalation thresholds can be tested without rendering anything.
 */

export type EditingGraceDescription = {
  state: 'none' | 'in_grace' | 'expired' | 'pending'
  expiresAt?: number
  remainingDays?: number
  editable: boolean
}

export type EditingEntitlement = {
  allowed: boolean
  code: string
  message?: string
  grace?: EditingGraceDescription
}

export type GraceNotice = {
  /**
   * `warning` never blocks anything — editing still works. `blocked` is shown
   * only once the window has actually closed. `processing` is shown while a
   * payment is being settled — editing is not yet available, but the
   * subscription is not lapsed.
   */
  tone: 'warning' | 'urgent' | 'blocked' | 'processing'
  title: string
  body: string
  actionLabel: string
}

/** Below this many days left, the notice escalates from calm to urgent. */
export const URGENT_THRESHOLD_DAYS = 7

const plural = (count: number, noun: string) =>
  `${count} ${noun}${count === 1 ? '' : 's'}`

/**
 * Returns the notice to render, or `null` when there is nothing to say.
 *
 * `null` for an active subscriber is the common case and matters: a paying
 * customer must never see a billing warning, and neither must a customer who
 * has just paid again while a stale cancelled row still exists.
 */
export const describeGraceNotice = (
  entitlement: EditingEntitlement | null | undefined,
): GraceNotice | null => {
  const grace = entitlement?.grace
  if (grace === undefined) return null
  if (grace.state === 'none') return null

  if (grace.state === 'pending') {
    return {
      tone: 'processing',
      title: 'Payment is being processed',
      body: 'Your subscription will activate once the payment settles. This usually takes a few minutes.',
      actionLabel: 'Refresh',
    }
  }

  if (grace.state === 'expired' || !grace.editable) {
    return {
      tone: 'blocked',
      title: 'Editing is paused',
      // The reassurance is the point: people assume lapsed billing means their
      // site went down.
      body: 'Your published sites are still live and will stay online. Renew Pro to start editing again.',
      actionLabel: 'Renew Pro',
    }
  }

  const days = grace.remainingDays ?? 0
  const urgent = days <= URGENT_THRESHOLD_DAYS

  return {
    tone: urgent ? 'urgent' : 'warning',
    title: urgent
      ? `Editing ends in ${plural(days, 'day')}`
      : `Pro ended — editing stays on for ${plural(days, 'day')}`,
    body: 'Your published sites stay online either way. Renew to keep editing them.',
    actionLabel: 'Renew Pro',
  }
}

/** Whether an edit control should be disabled. Absent entitlement never blocks. */
export const isEditingBlocked = (
  entitlement: EditingEntitlement | null | undefined,
): boolean => {
  if (entitlement === null || entitlement === undefined) return false
  return (
    entitlement.allowed === false && entitlement.code === 'payment_required'
  )
}
