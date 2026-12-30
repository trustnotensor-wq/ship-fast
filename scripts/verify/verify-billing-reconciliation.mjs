#!/usr/bin/env node
/**
 * Reconciliation dry run.
 *
 * Runs the real comparison over a fixture day covering every discrepancy class,
 * so the report an operator would receive can be reviewed before anything is
 * scheduled against live data.
 *
 *   bun run verify:billing-reconciliation
 *   bun run verify:billing-reconciliation -- --fixture path/to/day.json
 *
 * It never contacts a payment provider and never writes anything. Enabling a
 * schedule is a separate, deliberate step.
 */
import { readFileSync } from 'node:fs'

import {
  DISCREPANCY_KINDS,
  formatReconciliationReport,
  reconcileBillingDay,
  utcDayWindow,
} from '../../src/features/billing/server/reconciliation.ts'

const argv = process.argv.slice(2)
const flagValue = (name) => {
  const index = argv.indexOf(`--${name}`)
  return index === -1 ? undefined : argv[index + 1]
}

const DAY = flagValue('day') ?? '2026-08-02'
const window = utcDayWindow(DAY)
const NOON = window.startMs + 12 * 60 * 60 * 1000

/**
 * A deliberately broken day. Every class the reconciler can emit appears here,
 * so the dry run proves each detector fires rather than proving a clean day
 * stays clean — which any no-op would also achieve.
 */
const fixtureDay = () => ({
  payments: [
    // clean
    {
      id: 'pay_ok',
      amountMinor: 99900,
      currency: 'INR',
      userId: 'user_ok',
      capturedAt: NOON,
      status: 'captured',
    },
    // never recorded
    {
      id: 'pay_missing',
      amountMinor: 99900,
      currency: 'INR',
      userId: 'user_a',
      capturedAt: NOON,
      status: 'captured',
    },
    // recorded twice
    {
      id: 'pay_dupe',
      amountMinor: 99900,
      currency: 'INR',
      userId: 'user_b',
      capturedAt: NOON,
      status: 'captured',
    },
    // wrong amount and currency
    {
      id: 'pay_amount',
      amountMinor: 99900,
      currency: 'INR',
      userId: 'user_c',
      capturedAt: NOON,
      status: 'captured',
    },
    // attributed to the wrong customer
    {
      id: 'pay_user',
      amountMinor: 99900,
      currency: 'INR',
      userId: 'user_d',
      capturedAt: NOON,
      status: 'captured',
    },
    // refunded but not reversed
    {
      id: 'pay_refund',
      amountMinor: 99900,
      currency: 'INR',
      userId: 'user_e',
      capturedAt: NOON,
      status: 'refunded',
    },
    // recorded before capture
    {
      id: 'pay_order',
      amountMinor: 99900,
      currency: 'INR',
      userId: 'user_f',
      capturedAt: NOON,
      status: 'captured',
    },
    // refunded, and the subscription is still active
    {
      id: 'pay_stale',
      amountMinor: 99900,
      currency: 'INR',
      userId: 'user_g',
      capturedAt: NOON,
      status: 'refunded',
      subscriptionId: 'sub_stale',
    },
    // failed: must not be reported as missing
    {
      id: 'pay_failed',
      amountMinor: 99900,
      currency: 'INR',
      userId: 'user_h',
      capturedAt: NOON,
      status: 'failed',
    },
  ],
  ledger: [
    {
      providerEventId: 'pay_ok',
      userId: 'user_ok',
      amountMinor: 99900,
      currency: 'INR',
      recordedAt: NOON + 1000,
    },
    {
      providerEventId: 'pay_dupe',
      userId: 'user_b',
      amountMinor: 99900,
      currency: 'INR',
      recordedAt: NOON + 1000,
    },
    {
      providerEventId: 'pay_dupe',
      userId: 'user_b',
      amountMinor: 99900,
      currency: 'INR',
      recordedAt: NOON + 2000,
    },
    {
      providerEventId: 'pay_amount',
      userId: 'user_c',
      amountMinor: 9990,
      currency: 'USD',
      recordedAt: NOON + 1000,
    },
    {
      providerEventId: 'pay_user',
      userId: 'user_wrong',
      amountMinor: 99900,
      currency: 'INR',
      recordedAt: NOON + 1000,
    },
    {
      providerEventId: 'pay_refund',
      userId: 'user_e',
      amountMinor: 99900,
      currency: 'INR',
      recordedAt: NOON + 1000,
      reversed: false,
    },
    {
      providerEventId: 'pay_order',
      userId: 'user_f',
      amountMinor: 99900,
      currency: 'INR',
      recordedAt: NOON - 5000,
    },
    {
      providerEventId: 'pay_stale',
      userId: 'user_g',
      amountMinor: 99900,
      currency: 'INR',
      recordedAt: NOON + 1000,
      reversed: true,
    },
    // ledger entry with no provider payment at all
    {
      providerEventId: 'pay_ghost',
      userId: 'user_i',
      amountMinor: 99900,
      currency: 'INR',
      recordedAt: NOON + 1000,
    },
  ],
  activeSubscriptionIds: ['sub_stale'],
})

const fixturePath = flagValue('fixture')
const day =
  fixturePath === undefined
    ? fixtureDay()
    : JSON.parse(readFileSync(fixturePath, 'utf8'))

const report = reconcileBillingDay({ window, ...day })
console.log(`\n${formatReconciliationReport(report)}\n`)

const produced = new Set(report.discrepancies.map((entry) => entry.kind))
const unexercised = DISCREPANCY_KINDS.filter(
  (kind) => kind !== 'provider_unavailable' && !produced.has(kind),
)

const outage = reconcileBillingDay({
  ...day,
  window,
  providerUnavailable: true,
})
const outageOnly =
  outage.discrepancies.length === 1 &&
  outage.discrepancies[0].kind === 'provider_unavailable'

console.log('── Detector coverage')
for (const kind of DISCREPANCY_KINDS) {
  const covered =
    kind === 'provider_unavailable' ? outageOnly : produced.has(kind)
  console.log(`  ${covered ? '✓' : '✗'} ${kind}`)
}

if (unexercised.length > 0 || !outageOnly) {
  console.log(
    '\n  ✗ some detectors did not fire on the fixture day; the dry run proves less than it appears to\n',
  )
  process.exit(1)
}

console.log(
  '\n  ✓ every detector fired, and a provider outage suppresses false "missing" reports',
)
console.log('  ✓ nothing was written and no provider was contacted\n')
