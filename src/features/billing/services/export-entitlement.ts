import { activeSubscriptionStatuses } from '../../../../convex/lib/billing/billing_generation_quota'
import { resolveExportPaywall } from '../../../../convex/lib/export/export_entitlement_decision'

export type SubscriptionStatus =
  | 'active'
  | 'trialing'
  | 'authenticated'
  | 'past_due'
  | 'cancelled'
  | null
  | undefined

export type ExportEntitlementInput = {
  userId?: string | null
  subscriptionStatus?: SubscriptionStatus
  creditsRemaining?: number | null
  historicalSubscriptionActive?: boolean
  paywallDisabled?: boolean
}

export type ExportEntitlementDecision = {
  canDownload: boolean
  requiresPayment: boolean
  includeBadge: boolean
  consumeCredit: boolean
  reason:
    | 'paywall_disabled'
    | 'anonymous'
    | 'subscription'
    | 'historical_subscription'
    | 'credits'
    | 'payment_required'
}

export function hasExportSubscriptionAccess(
  status: SubscriptionStatus,
): boolean {
  return activeSubscriptionStatuses.has(String(status))
}

export function resolveExportEntitlement(
  input: ExportEntitlementInput,
): ExportEntitlementDecision {
  const decision = resolveExportPaywall(input)
  return {
    canDownload: decision.allowed,
    requiresPayment: decision.requiresPayment,
    includeBadge: decision.includeBadge,
    consumeCredit: decision.consumeCredit,
    reason: decision.reason,
  }
}
