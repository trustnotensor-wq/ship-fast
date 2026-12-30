/**
 * Daily provider-to-ledger reconciliation.
 *
 * Detects divergence between what the payment provider says happened and what
 * our ledger recorded. It **only reports**. Nothing here mutates a balance,
 * grants an entitlement, or cancels a subscription: an automated repair acting
 * on a mistaken comparison would turn a reporting bug into a money bug, and the
 * failure modes it is looking for are precisely the ones that make the
 * comparison untrustworthy.
 *
 * Pure over already-fetched records, so a dry run against fixtures exercises
 * exactly the code a scheduled run would.
 */

export type ProviderPayment = {
  /** Provider's own id. The join key; stable across both sides. */
  id: string
  /** Minor units (paise for INR). Compared exactly — never as a float. */
  amountMinor: number
  currency: string
  userId?: string
  /** Epoch ms of capture. */
  capturedAt: number
  status: 'captured' | 'refunded' | 'failed'
  subscriptionId?: string
}

export type LedgerEntry = {
  /** The provider event id this entry was written for. */
  providerEventId: string
  userId: string
  amountMinor: number
  currency: string
  recordedAt: number
  /** Present when the entry granted or revoked a subscription. */
  subscriptionId?: string
  reversed?: boolean
}

export type ReconciliationWindow = {
  /** Inclusive, epoch ms. */
  startMs: number
  /** Exclusive, epoch ms. */
  endMs: number
}

export const DISCREPANCY_KINDS = [
  'missing_in_ledger',
  'missing_at_provider',
  'duplicate_in_ledger',
  'amount_mismatch',
  'currency_mismatch',
  'user_mismatch',
  'stale_entitlement',
  'unreversed_refund',
  'out_of_order',
  'provider_unavailable',
] as const

export type DiscrepancyKind = (typeof DISCREPANCY_KINDS)[number]

export type Discrepancy = {
  kind: DiscrepancyKind
  /** Stable across runs for the same underlying divergence. */
  correlationId: string
  providerEventId?: string
  userId?: string
  detail: string
}

export type ReconciliationReport = {
  window: ReconciliationWindow
  /** Deterministic id for this window; a rerun produces the same one. */
  reportId: string
  comparedPayments: number
  comparedLedgerEntries: number
  discrepancies: Discrepancy[]
  ok: boolean
}

/**
 * A UTC calendar day. Deliberately not "the last 24 hours": two runs of the
 * same day must cover exactly the same records, or the report is not idempotent
 * and an operator cannot tell a new divergence from a shifted window.
 */
export const utcDayWindow = (dayIso: string): ReconciliationWindow => {
  const startMs = Date.parse(`${dayIso}T00:00:00.000Z`)
  if (Number.isNaN(startMs)) {
    throw new RangeError(`invalid reconciliation day: ${dayIso}`)
  }
  return { startMs, endMs: startMs + 24 * 60 * 60 * 1000 }
}

const inWindow = (at: number, window: ReconciliationWindow): boolean =>
  at >= window.startMs && at < window.endMs

/**
 * Correlation ids are derived, not random, so re-running a day produces the
 * same id for the same divergence and an operator can tell "still broken" from
 * "broken again".
 */
const correlate = (kind: DiscrepancyKind, key: string): string =>
  `rec_${kind}_${key}`

export type ReconcileInput = {
  window: ReconciliationWindow
  payments: ProviderPayment[]
  ledger: LedgerEntry[]
  /** Set when the provider could not be reached; suppresses false "missing" noise. */
  providerUnavailable?: boolean
  /** Subscription ids our side currently treats as entitling. */
  activeSubscriptionIds?: string[]
}

export const reconcileBillingDay = (
  input: ReconcileInput,
): ReconciliationReport => {
  const { window } = input
  const reportId = `rec_${new Date(window.startMs).toISOString().slice(0, 10)}`
  const discrepancies: Discrepancy[] = []

  // A failed provider fetch is reported as one explicit discrepancy rather than
  // as every payment suddenly "missing" — which is the shape that would tempt
  // somebody to write an auto-repair that deletes a day of ledger entries.
  if (input.providerUnavailable === true) {
    return {
      window,
      reportId,
      comparedPayments: 0,
      comparedLedgerEntries: 0,
      discrepancies: [
        {
          kind: 'provider_unavailable',
          correlationId: correlate('provider_unavailable', reportId),
          detail:
            'provider records could not be fetched; no comparison was performed',
        },
      ],
      ok: false,
    }
  }

  const payments = input.payments.filter((payment) =>
    inWindow(payment.capturedAt, window),
  )
  const ledger = input.ledger.filter((entry) =>
    inWindow(entry.recordedAt, window),
  )

  const ledgerByEvent = new Map<string, LedgerEntry[]>()
  for (const entry of ledger) {
    const existing = ledgerByEvent.get(entry.providerEventId) ?? []
    existing.push(entry)
    ledgerByEvent.set(entry.providerEventId, existing)
  }

  for (const payment of payments) {
    const entries = ledgerByEvent.get(payment.id) ?? []

    if (payment.status === 'failed') continue

    if (entries.length === 0) {
      discrepancies.push({
        kind: 'missing_in_ledger',
        correlationId: correlate('missing_in_ledger', payment.id),
        providerEventId: payment.id,
        userId: payment.userId,
        detail: `provider captured ${payment.amountMinor} ${payment.currency} with no ledger entry`,
      })
      continue
    }

    if (entries.length > 1) {
      discrepancies.push({
        kind: 'duplicate_in_ledger',
        correlationId: correlate('duplicate_in_ledger', payment.id),
        providerEventId: payment.id,
        userId: payment.userId,
        detail: `${entries.length} ledger entries for one provider payment`,
      })
    }

    const entry = entries[0]!

    if (entry.amountMinor !== payment.amountMinor) {
      discrepancies.push({
        kind: 'amount_mismatch',
        correlationId: correlate('amount_mismatch', payment.id),
        providerEventId: payment.id,
        userId: payment.userId,
        detail: `provider ${payment.amountMinor}, ledger ${entry.amountMinor}`,
      })
    }

    if (entry.currency !== payment.currency) {
      discrepancies.push({
        kind: 'currency_mismatch',
        correlationId: correlate('currency_mismatch', payment.id),
        providerEventId: payment.id,
        detail: `provider ${payment.currency}, ledger ${entry.currency}`,
      })
    }

    if (payment.userId !== undefined && entry.userId !== payment.userId) {
      discrepancies.push({
        kind: 'user_mismatch',
        correlationId: correlate('user_mismatch', payment.id),
        providerEventId: payment.id,
        detail: 'ledger entry is attributed to a different user',
      })
    }

    // A refund the provider recorded but our ledger never reversed leaves a
    // customer entitled to something they were paid back for.
    if (payment.status === 'refunded' && entry.reversed !== true) {
      discrepancies.push({
        kind: 'unreversed_refund',
        correlationId: correlate('unreversed_refund', payment.id),
        providerEventId: payment.id,
        userId: entry.userId,
        detail: 'provider refunded the payment; ledger entry is not reversed',
      })
    }

    // Recording a payment before the provider captured it means our clock, our
    // ordering, or our idempotency key is wrong — all worth knowing about.
    if (entry.recordedAt < payment.capturedAt) {
      discrepancies.push({
        kind: 'out_of_order',
        correlationId: correlate('out_of_order', payment.id),
        providerEventId: payment.id,
        detail: `ledger recorded ${payment.capturedAt - entry.recordedAt}ms before provider capture`,
      })
    }
  }

  const providerIds = new Set(payments.map((payment) => payment.id))
  for (const eventId of ledgerByEvent.keys()) {
    if (providerIds.has(eventId)) continue
    discrepancies.push({
      kind: 'missing_at_provider',
      correlationId: correlate('missing_at_provider', eventId),
      providerEventId: eventId,
      detail: 'ledger entry has no matching provider payment in this window',
    })
  }

  // An entitlement still active with no captured payment behind it anywhere in
  // the window's provider records.
  const paidSubscriptionIds = new Set(
    payments
      .filter((payment) => payment.status === 'captured')
      .map((payment) => payment.subscriptionId)
      .filter((id): id is string => id !== undefined),
  )
  const refundedSubscriptionIds = new Set(
    payments
      .filter((payment) => payment.status === 'refunded')
      .map((payment) => payment.subscriptionId)
      .filter((id): id is string => id !== undefined),
  )
  for (const subscriptionId of input.activeSubscriptionIds ?? []) {
    if (
      refundedSubscriptionIds.has(subscriptionId) &&
      !paidSubscriptionIds.has(subscriptionId)
    ) {
      discrepancies.push({
        kind: 'stale_entitlement',
        correlationId: correlate('stale_entitlement', subscriptionId),
        detail: `subscription ${subscriptionId} is active but its only payment in this window was refunded`,
      })
    }
  }

  return {
    window,
    reportId,
    comparedPayments: payments.length,
    comparedLedgerEntries: ledger.length,
    discrepancies,
    ok: discrepancies.length === 0,
  }
}

/**
 * Human-readable report.
 *
 * Prints ids, kinds and amounts only — never a card number, a provider token,
 * or an email. A reconciliation report tends to end up pasted into a chat
 * window, so what it is safe to print matters as much as what it detects.
 */
export const formatReconciliationReport = (
  report: ReconciliationReport,
): string => {
  const day = new Date(report.window.startMs).toISOString().slice(0, 10)
  const lines = [
    `Billing reconciliation — ${day} (UTC)`,
    `  report        ${report.reportId}`,
    `  payments      ${report.comparedPayments}`,
    `  ledger        ${report.comparedLedgerEntries}`,
    `  discrepancies ${report.discrepancies.length}`,
  ]
  for (const discrepancy of report.discrepancies) {
    lines.push(
      `  ✗ ${discrepancy.kind.padEnd(22)} ${discrepancy.correlationId}  ${discrepancy.detail}`,
    )
  }
  lines.push(
    report.ok
      ? '  ✓ provider and ledger agree'
      : '  ! review required — this report performs no repair',
  )
  return lines.join('\n')
}
