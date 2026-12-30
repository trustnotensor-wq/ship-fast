/**
 * Price-drift check: every live payment-provider plan must match the price
 * book (`convex/lib/billing/pro_price_book.ts`), the single source of truth
 * for what Pro costs and what the referral reward is worth.
 *
 *   infisical run --env=staging -- bun scripts/verify/verify-price-book.ts
 *   infisical run --env=prod    -- bun scripts/verify/verify-price-book.ts
 *
 * Read-only (GET requests only). Exits 1 on any mismatch or missing plan.
 */
import {
  PRO_PRICE_BOOK,
  PRO_REFERRAL_MONTHLY_PRICE,
  rupeesToPaise,
} from '../../convex/lib/billing/pro_price_book'

type Check = { name: string; ok: boolean; detail: string }
const checks: Check[] = []
const record = (name: string, ok: boolean, detail: string) =>
  checks.push({ name, ok, detail })

const env = process.env
const whopBase = (
  env.WHOP_API_BASE_URL || 'https://api.whop.com/api/v1'
).replace(/\/+$/, '')

async function getJson(url: string, headers: Record<string, string>) {
  const response = await fetch(url, {
    headers,
    signal: AbortSignal.timeout(8_000),
  })
  const data = (await response.json().catch(() => ({}))) as Record<
    string,
    unknown
  >
  return { ok: response.ok, status: response.status, data }
}

async function checkWhopPlan(
  label: string,
  planId: string | undefined,
  price: number,
) {
  if (!planId) return record(label, false, 'plan id not configured')
  if (!env.WHOP_API_KEY) return record(label, false, 'WHOP_API_KEY missing')
  const { ok, status, data } = await getJson(`${whopBase}/plans/${planId}`, {
    Authorization: `Bearer ${env.WHOP_API_KEY}`,
  })
  if (!ok) return record(label, false, `GET plan → ${status}`)
  const problems: string[] = []
  if (Number(data.renewal_price) !== price)
    problems.push(`renewal_price ${data.renewal_price} ≠ ${price}`)
  if (Number(data.initial_price ?? 0) !== 0)
    problems.push(
      `initial_price ${data.initial_price} ≠ 0 (a setup fee on top)`,
    )
  if (String(data.currency).toLowerCase() !== PRO_PRICE_BOOK.currency)
    problems.push(`currency ${data.currency} ≠ ${PRO_PRICE_BOOK.currency}`)
  if (Number(data.billing_period) !== PRO_PRICE_BOOK.billingPeriodDays)
    problems.push(
      `billing_period ${data.billing_period} ≠ ${PRO_PRICE_BOOK.billingPeriodDays}`,
    )
  record(label, problems.length === 0, problems.join('; ') || `${planId} ok`)
}

async function checkRazorpayPlan(
  label: string,
  planId: string | undefined,
  price: number,
) {
  if (!planId) return record(label, false, 'plan id not configured')
  if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET)
    return record(label, false, 'RAZORPAY keys missing')
  const auth = Buffer.from(
    `${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`,
  ).toString('base64')
  const { ok, status, data } = await getJson(
    `https://api.razorpay.com/v1/plans/${planId}`,
    { Authorization: `Basic ${auth}` },
  )
  if (!ok) return record(label, false, `GET plan → ${status}`)
  const item = (data.item ?? {}) as Record<string, unknown>
  const problems: string[] = []
  if (Number(item.amount) !== rupeesToPaise(price))
    problems.push(`amount ${item.amount} paise ≠ ${rupeesToPaise(price)}`)
  if (String(item.currency).toLowerCase() !== PRO_PRICE_BOOK.currency)
    problems.push(`currency ${item.currency} ≠ ${PRO_PRICE_BOOK.currency}`)
  if (data.period !== 'monthly' || Number(data.interval) !== 1)
    problems.push(`period ${data.period}/${data.interval} ≠ monthly/1`)
  record(label, problems.length === 0, problems.join('; ') || `${planId} ok`)
}

await checkWhopPlan(
  'Whop Pro plan',
  env.WHOP_PRO_PLAN_ID,
  PRO_PRICE_BOOK.monthlyPrice,
)
await checkWhopPlan(
  'Whop referral plan',
  env.WHOP_PRO_REFERRAL_PLAN_ID,
  PRO_REFERRAL_MONTHLY_PRICE,
)
await checkRazorpayPlan(
  'Razorpay Pro plan',
  env.RAZORPAY_PRO_PLAN_ID,
  PRO_PRICE_BOOK.monthlyPrice,
)
await checkRazorpayPlan(
  'Razorpay referral plan',
  env.RAZORPAY_PRO_REFERRAL_PLAN_ID,
  PRO_REFERRAL_MONTHLY_PRICE,
)

for (const check of checks) {
  console.log(`${check.ok ? '✅' : '❌'} ${check.name}: ${check.detail}`)
}
const failed = checks.filter((check) => !check.ok).length
console.log(
  failed === 0
    ? 'Price book matches every provider plan.'
    : `${failed} provider plan(s) drift from the price book.`,
)
process.exit(failed === 0 ? 0 : 1)
