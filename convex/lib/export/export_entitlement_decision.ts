import { activeSubscriptionStatuses } from '../billing/billing_generation_quota'

/**
 * Shared export-paywall precedence chain, consumed by both the Convex
 * entitlement check (`./export_entitlement.ts`, which performs the DB reads
 * and side effects) and the app-side service
 * (`src/features/billing/services/export-entitlement.ts`).
 *
 * Order is load-bearing: paywall-disabled/admin → anonymous → subscription →
 * historical subscription → credits → payment required. Kept pure so the two
 * runtimes cannot drift apart again.
 */

export type ExportPaywallReason =
  | 'paywall_disabled'
  | 'anonymous'
  | 'subscription'
  | 'historical_subscription'
  | 'credits'
  | 'payment_required'

export type ExportPaywallInput = {
  userId?: string | null
  subscriptionStatus?: string | null
  creditsRemaining?: number | null
  historicalSubscriptionActive?: boolean
  paywallDisabled?: boolean
  /** Admin bypass — resolves to the same `paywall_disabled` outcome. */
  adminBypass?: boolean
}

export type ExportPaywallDecision = {
  /** The export may proceed. */
  allowed: boolean
  requiresPayment: boolean
  /** Show the "Made with Ship Fast" badge — only while payment is required. */
  includeBadge: boolean
  /** Caller must decrement one download credit before serving the export. */
  consumeCredit: boolean
  reason: ExportPaywallReason
}

export const normalizeCreditCount = (
  credits: number | null | undefined,
): number =>
  Number.isFinite(credits) ? Math.max(0, Math.floor(Number(credits))) : 0

export const hasActiveExportSubscription = (
  status: string | null | undefined,
): boolean => activeSubscriptionStatuses.has(String(status))

export const resolveExportPaywall = (
  input: ExportPaywallInput,
): ExportPaywallDecision => {
  if (input.paywallDisabled === true || input.adminBypass === true) {
    return {
      allowed: true,
      requiresPayment: false,
      includeBadge: false,
      consumeCredit: false,
      reason: 'paywall_disabled',
    }
  }

  if (!input.userId) {
    return {
      allowed: false,
      requiresPayment: true,
      includeBadge: true,
      consumeCredit: false,
      reason: 'anonymous',
    }
  }

  if (hasActiveExportSubscription(input.subscriptionStatus)) {
    return {
      allowed: true,
      requiresPayment: false,
      includeBadge: false,
      consumeCredit: false,
      reason: 'subscription',
    }
  }

  if (input.historicalSubscriptionActive === true) {
    return {
      allowed: true,
      requiresPayment: false,
      includeBadge: false,
      consumeCredit: false,
      reason: 'historical_subscription',
    }
  }

  if (normalizeCreditCount(input.creditsRemaining) > 0) {
    return {
      allowed: true,
      requiresPayment: false,
      includeBadge: false,
      consumeCredit: true,
      reason: 'credits',
    }
  }

  return {
    allowed: false,
    requiresPayment: true,
    includeBadge: true,
    consumeCredit: false,
    reason: 'payment_required',
  }
}
