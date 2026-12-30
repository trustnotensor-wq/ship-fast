import { timingSafeEqual } from '@/lib/timingSafeEqual'

import { WHOP_DEFAULT_API_BASE_URL } from './whop-checkout'

/**
 * Whop → Ship Fast Pro bridge: signature check and event mapping.
 *
 * Field names follow docs/marketing/whop-diwali-2026/plan/whop-api-facts.md
 * (Whop API version 2026-10-29-8; the webhook must be pinned to it). Fields
 * marked NOT VERIFIED there are read defensively: when they are absent the
 * event is ignored, never granted.
 */

type JsonRecord = Record<string, unknown>

/**
 * Reads WHOP_WEBHOOK_SECRET, WHOP_COMPANY_ID, WHOP_PRO_PRODUCT_ID,
 * WHOP_PRO_PLAN_ID, and (for the membership refetch) WHOP_API_KEY and
 * WHOP_API_BASE_URL.
 */
export type WhopWebhookEnv = Readonly<Record<string, string | undefined>>

/** Standard Webhooks replay window: reject timestamps more than 5 min off. */
export const WHOP_SIGNATURE_TOLERANCE_SECONDS = 300

export type WhopSignatureInput = {
  rawBody: string
  webhookId: string
  webhookTimestamp: string
  webhookSignature: string
  secret: string
  nowSeconds?: number
}

export type WhopSignatureResult =
  | { valid: true }
  | { valid: false; reason: 'missing_headers' | 'stale_timestamp' | 'mismatch' }

function base64FromBytes(bytes: ArrayBuffer): string {
  let binary = ''
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte)
  return btoa(binary)
}

async function hmacSha256Base64(
  secret: string,
  payload: string,
): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  return base64FromBytes(
    await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload)),
  )
}

/**
 * Standard Webhooks signature, as Whop sends it: HMAC-SHA256 over
 * `{webhook-id}.{webhook-timestamp}.{raw body}`, base64, in a
 * `webhook-signature` header of space-separated `v1,<base64>` entries (more
 * than one during a secret rotation).
 *
 * The HMAC key is the `ws_…` secret exactly as Whop issued it, prefix
 * included (Whop docs: "don't strip the prefix"; the SDK passes
 * `btoa(secret)` to the Standard Webhooks verifier, which decodes it back to
 * these same bytes). Not yet checked against a live Whop delivery.
 */
export async function verifyWhopSignature(
  input: WhopSignatureInput,
): Promise<WhopSignatureResult> {
  const webhookId = input.webhookId.trim()
  const timestampText = input.webhookTimestamp.trim()
  if (!webhookId || !timestampText || !input.webhookSignature.trim()) {
    return { valid: false, reason: 'missing_headers' }
  }

  if (!/^\d+$/.test(timestampText)) {
    return { valid: false, reason: 'stale_timestamp' }
  }
  const timestamp = Number.parseInt(timestampText, 10)
  const nowSeconds = input.nowSeconds ?? Math.floor(Date.now() / 1000)
  if (
    !Number.isSafeInteger(timestamp) ||
    Math.abs(nowSeconds - timestamp) > WHOP_SIGNATURE_TOLERANCE_SECONDS
  ) {
    return { valid: false, reason: 'stale_timestamp' }
  }

  const expected = await hmacSha256Base64(
    input.secret,
    `${webhookId}.${timestampText}.${input.rawBody}`,
  )
  const candidates = input.webhookSignature
    .split(' ')
    .map((entry) => entry.trim())
    .filter((entry) => entry.startsWith('v1,'))
    .map((entry) => entry.slice('v1,'.length))
  // Compare against every candidate with no early return, so the number of
  // signatures offered does not change how long the check takes.
  const matched = candidates.reduce(
    (found, candidate) => timingSafeEqual(expected, candidate) || found,
    false,
  )
  return matched ? { valid: true } : { valid: false, reason: 'mismatch' }
}

/**
 * Access changes come only from membership events, which carry (or are
 * refetched for) the membership's current period end. Payment events carry no
 * period end and can arrive after `membership.deactivated`, so they never
 * grant, re-grant, or revoke anything (see WHOP_LOG_ONLY_EVENTS).
 */
export const WHOP_GRANT_EVENTS = new Set(['membership.activated'])
export const WHOP_MEMBERSHIP_STATE_EVENTS = new Set([
  'membership.updated',
  'membership.cancel_at_period_end_changed',
])
export const WHOP_DEACTIVATION_EVENTS = new Set(['membership.deactivated'])
/**
 * A refund does NOT end the membership. Observed on the staging sandbox
 * (2026-11-04): a full refund of a ₹999 Pro payment sent only
 * `refund.created`; the membership stayed `active` (and would renew) and the
 * buyer kept Pro. So a succeeded full refund of a Pro payment cancels the
 * membership at Whop and revokes Pro here. A partial refund changes nothing
 * and is alerted for a human.
 */
export const WHOP_REFUND_EVENTS = new Set(['refund.created', 'refund.updated'])
/**
 * Logged only. A late `payment.succeeded` must not re-grant a deactivated
 * membership, a `payment.failed` is followed by the membership's own status
 * change, and disputes are decided by Whop (a lost dispute ends the membership
 * through the membership events).
 */
export const WHOP_LOG_ONLY_EVENTS = new Set([
  'payment.succeeded',
  'payment.failed',
  'dispute.created',
  'dispute.updated',
])

export type WhopSubscriptionStatus =
  | 'active'
  | 'trialing'
  | 'past_due'
  | 'cancelled'
  | 'pending'

export type WhopBillingMutation = {
  provider: 'whop'
  idempotencyKey: string
  userId: string
  subscription: {
    status: WhopSubscriptionStatus
    planId: string
    providerSubscriptionId: string
    currentPeriodEnd?: number
    cancelAtPeriodEnd?: boolean
  }
}

export type WhopWebhookDecision =
  | { kind: 'apply'; eventType: string; mutation: WhopBillingMutation }
  | {
      /**
       * A membership event without a period end: the handler must refetch the
       * membership (GET /memberships/{id}) and take its status and period end,
       * or leave entitlement unchanged.
       */
      kind: 'needs_membership_refetch'
      eventType: string
      membershipId: string
      mutation: WhopBillingMutation
    }
  | { kind: 'ignore'; eventType: string; reason: string }
  | {
      kind: 'manual_review'
      eventType: string
      reason: 'missing_shipfast_user_id'
      membershipId?: string
      whopUserId?: string
    }
  | {
      kind: 'log_only'
      eventType: string
      membershipId?: string
      paymentId?: string
    }
  | {
      /**
       * A succeeded full refund of a Pro payment: cancel the membership at
       * Whop (stops renewal) and apply `mutation` (status cancelled).
       */
      kind: 'refund_revoke'
      eventType: string
      refundId?: string
      paymentId?: string
      membershipId: string
      mutation: WhopBillingMutation
    }
  | {
      /** A succeeded partial refund: access unchanged, a human decides. */
      kind: 'partial_refund'
      eventType: string
      refundId?: string
      paymentId?: string
      membershipId?: string
      refundedAmount?: number
      paymentTotal?: number
    }

function asRecord(value: unknown): JsonRecord | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as JsonRecord)
    : null
}

function nonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

/**
 * Membership status → Ship Fast subscription status. Deny by default: any
 * status we do not recognise must not grant access.
 * `canceling` keeps access until the period ends (cancel_at_period_end).
 */
export function normalizeWhopMembershipStatus(
  status: string,
): WhopSubscriptionStatus {
  switch (status) {
    case 'active':
    case 'canceling':
      return 'active'
    case 'trialing':
      return 'trialing'
    case 'past_due':
    case 'unresolved':
      return 'past_due'
    case 'drafted':
      return 'pending'
    default:
      return 'cancelled'
  }
}

/**
 * Period end as milliseconds. The current Membership shape names it
 * `current_period_end`; older pins call it `renewal_period_end`. Its encoding
 * (unix seconds or ISO-8601) is not pinned down in the facts, so both are
 * accepted. Anything unparseable is dropped rather than guessed.
 */
export function whopPeriodEndMillis(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return Math.round(value < 1e12 ? value * 1000 : value)
  }
  if (typeof value === 'string' && value.trim()) {
    const text = value.trim()
    if (/^\d+(\.\d+)?$/.test(text)) return whopPeriodEndMillis(Number(text))
    const parsed = Date.parse(text)
    return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined
  }
  return undefined
}

function belongsToProProduct(data: JsonRecord, env: WhopWebhookEnv): boolean {
  const productId =
    nonEmptyString(data.product_id) ??
    nonEmptyString(asRecord(data.product)?.id)
  const expectedProduct = nonEmptyString(env.WHOP_PRO_PRODUCT_ID)
  if (productId !== undefined) return productId === expectedProduct

  // No product on the payload: fall back to the Pro plan (variant) id.
  const variantId =
    nonEmptyString(data.variant_id) ??
    nonEmptyString(data.plan_id) ??
    nonEmptyString(asRecord(data.plan)?.id)
  const expectedPlan = nonEmptyString(env.WHOP_PRO_PLAN_ID)
  return (
    variantId !== undefined &&
    expectedPlan !== undefined &&
    variantId === expectedPlan
  )
}

/**
 * Turn a signature-verified Whop event into what the server should do.
 * `webhookId` (the `webhook-id` header, `msg_…`) is the idempotency key.
 */
export function decideWhopWebhook(
  event: unknown,
  webhookId: string,
  env: WhopWebhookEnv,
): WhopWebhookDecision {
  const envelope = asRecord(event)
  const eventType = nonEmptyString(envelope?.type) ?? ''
  const data = asRecord(envelope?.data)
  if (!envelope || !data) {
    return { kind: 'ignore', eventType, reason: 'malformed_envelope' }
  }

  const handled =
    WHOP_GRANT_EVENTS.has(eventType) ||
    WHOP_MEMBERSHIP_STATE_EVENTS.has(eventType) ||
    WHOP_DEACTIVATION_EVENTS.has(eventType) ||
    WHOP_REFUND_EVENTS.has(eventType) ||
    WHOP_LOG_ONLY_EVENTS.has(eventType)
  if (!handled) return { kind: 'ignore', eventType, reason: 'unhandled_event' }

  // Pins from 2026-08-14 carry `account_id`; older pins carry `company_id`.
  const accountId =
    nonEmptyString(envelope.account_id) ?? nonEmptyString(envelope.company_id)
  if (accountId === undefined || accountId !== env.WHOP_COMPANY_ID?.trim()) {
    return { kind: 'ignore', eventType, reason: 'other_company' }
  }

  if (WHOP_LOG_ONLY_EVENTS.has(eventType)) {
    return {
      kind: 'log_only',
      eventType,
      membershipId: nonEmptyString(data.membership_id),
      paymentId:
        nonEmptyString(data.payment_id) ??
        nonEmptyString(asRecord(data.payment)?.id),
    }
  }

  if (WHOP_REFUND_EVENTS.has(eventType)) {
    return decideWhopRefund(eventType, data, webhookId, env)
  }

  if (!belongsToProProduct(data, env)) {
    return { kind: 'ignore', eventType, reason: 'other_product' }
  }

  const membershipId = nonEmptyString(data.id)
  if (membershipId === undefined) {
    return { kind: 'ignore', eventType, reason: 'missing_membership_id' }
  }

  const metadata = asRecord(data.metadata)
  const userId = nonEmptyString(metadata?.shipfastUserId)
  if (userId === undefined) {
    return {
      kind: 'manual_review',
      eventType,
      reason: 'missing_shipfast_user_id',
      membershipId,
      whopUserId: nonEmptyString(data.user_id),
    }
  }

  let status: WhopSubscriptionStatus
  if (WHOP_GRANT_EVENTS.has(eventType)) {
    status = 'active'
  } else if (WHOP_DEACTIVATION_EVENTS.has(eventType)) {
    status = 'cancelled'
  } else {
    const rawStatus = nonEmptyString(data.status)
    if (rawStatus === undefined) {
      return { kind: 'ignore', eventType, reason: 'missing_status' }
    }
    status = normalizeWhopMembershipStatus(rawStatus)
  }

  const subscription: WhopBillingMutation['subscription'] = {
    status,
    planId:
      nonEmptyString(data.variant_id) ??
      nonEmptyString(env.WHOP_PRO_PLAN_ID) ??
      'pro',
    providerSubscriptionId: membershipId,
  }
  const currentPeriodEnd = whopPeriodEndMillis(
    data.current_period_end ?? data.renewal_period_end,
  )
  if (currentPeriodEnd !== undefined) {
    subscription.currentPeriodEnd = currentPeriodEnd
  }
  if (typeof data.cancel_at_period_end === 'boolean') {
    subscription.cancelAtPeriodEnd = data.cancel_at_period_end
  }

  const mutation: WhopBillingMutation = {
    provider: 'whop',
    idempotencyKey: webhookId,
    userId,
    subscription,
  }
  // Deactivation never needs a period end: removing access is always safe.
  // Anything that can keep or grant access must know when that access ends.
  if (
    currentPeriodEnd === undefined &&
    !WHOP_DEACTIVATION_EVENTS.has(eventType)
  ) {
    return {
      kind: 'needs_membership_refetch',
      eventType,
      membershipId,
      mutation,
    }
  }
  return { kind: 'apply', eventType, mutation }
}

function finiteNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : undefined
  }
  return undefined
}

/**
 * `refund.created` / `refund.updated`. Shape observed on the staging sandbox
 * (api_version_date 2026-10-29-8): `data` is the Refund — `id` (rf_…),
 * `amount`, `status`, `currency` — and `data.payment` is the refunded Payment
 * with `id`, `total`, `membership.id`, `metadata.shipfastUserId`,
 * `product.id` and `plan.id`.
 */
function decideWhopRefund(
  eventType: string,
  data: JsonRecord,
  webhookId: string,
  env: WhopWebhookEnv,
): WhopWebhookDecision {
  const payment = asRecord(data.payment)
  const refundId = nonEmptyString(data.id)
  const paymentId =
    nonEmptyString(payment?.id) ?? nonEmptyString(data.payment_id)
  const membershipId =
    nonEmptyString(asRecord(payment?.membership)?.id) ??
    nonEmptyString(payment?.membership_id) ??
    nonEmptyString(data.membership_id)

  if (nonEmptyString(data.status) !== 'succeeded') {
    return { kind: 'log_only', eventType, membershipId, paymentId }
  }
  if (payment === null || !belongsToProProduct(payment, env)) {
    return { kind: 'ignore', eventType, reason: 'other_product' }
  }
  if (membershipId === undefined) {
    return { kind: 'ignore', eventType, reason: 'missing_membership_id' }
  }

  const refundedAmount = finiteNumber(data.amount)
  const paymentTotal = finiteNumber(payment.total)
  const fullRefund =
    refundedAmount !== undefined &&
    paymentTotal !== undefined &&
    refundedAmount >= paymentTotal - 0.005
  if (!fullRefund) {
    return {
      kind: 'partial_refund',
      eventType,
      refundId,
      paymentId,
      membershipId,
      refundedAmount,
      paymentTotal,
    }
  }

  const userId = nonEmptyString(asRecord(payment.metadata)?.shipfastUserId)
  if (userId === undefined) {
    // Bought outside the in-app checkout, so it was never granted here; only
    // the Whop side (renewal) needs stopping.
    return {
      kind: 'manual_review',
      eventType,
      reason: 'missing_shipfast_user_id',
      membershipId,
      whopUserId: nonEmptyString(asRecord(payment.user)?.id),
    }
  }

  return {
    kind: 'refund_revoke',
    eventType,
    refundId,
    paymentId,
    membershipId,
    mutation: {
      provider: 'whop',
      idempotencyKey: webhookId,
      userId,
      subscription: {
        status: 'cancelled',
        planId:
          nonEmptyString(asRecord(payment.plan)?.id) ??
          nonEmptyString(payment.variant_id) ??
          nonEmptyString(env.WHOP_PRO_PLAN_ID) ??
          'pro',
        providerSubscriptionId: membershipId,
      },
    },
  }
}

const WHOP_ENDED_MEMBERSHIP_STATUSES = new Set([
  'canceled',
  'expired',
  'completed',
])

/**
 * End a membership at Whop now (POST /memberships/{id}/cancel, immediate), so
 * a refunded buyer is not charged again at renewal. Proven on the staging
 * sandbox: Whop then sends `membership.deactivated`. A membership that is
 * already ended counts as done.
 *
 * - `cancelled`: ended now or already ended.
 * - `retry`: Whop unreachable or a server error; fail the delivery so Whop
 *   retries.
 * - `refused`: Whop said no for good (no key, 401/403 missing scope, 404,
 *   422). Retrying would keep failing for ~71 h and then Whop disables the
 *   whole endpoint, stopping every activation, so the caller alerts a human
 *   and acknowledges instead.
 */
export type WhopCancelOutcome = 'cancelled' | 'retry' | 'refused'

export async function cancelWhopMembership(
  env: WhopWebhookEnv,
  membershipId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<WhopCancelOutcome> {
  const apiKey = env.WHOP_API_KEY?.trim()
  if (!apiKey) return 'refused'
  const baseUrl = (
    env.WHOP_API_BASE_URL?.trim() || WHOP_DEFAULT_API_BASE_URL
  ).replace(/\/+$/, '')
  const url = `${baseUrl}/memberships/${encodeURIComponent(membershipId)}`
  const headers = {
    Authorization: `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
  }
  try {
    const response = await fetchImpl(`${url}/cancel`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ cancellation_mode: 'immediate' }),
      signal: AbortSignal.timeout(4_000),
    })
    if (response.ok) return 'cancelled'
    // Already ended (e.g. a second refund event) is a success, not a retry.
    const current = await fetchImpl(url, {
      headers,
      signal: AbortSignal.timeout(4_000),
    })
    if (current.ok) {
      const status = nonEmptyString(asRecord(await current.json())?.status)
      if (status !== undefined && WHOP_ENDED_MEMBERSHIP_STATUSES.has(status))
        return 'cancelled'
    }
    return WHOP_PERMANENT_CANCEL_STATUSES.has(response.status)
      ? 'refused'
      : 'retry'
  } catch {
    return 'retry'
  }
}

/** Whop answers that a retry cannot change. */
const WHOP_PERMANENT_CANCEL_STATUSES = new Set([400, 401, 403, 404, 422])

export type WhopMembershipSnapshot = {
  status: WhopSubscriptionStatus
  currentPeriodEnd: number
  cancelAtPeriodEnd?: boolean
}

/**
 * GET /memberships/{id} with WHOP_API_KEY: the membership's current status and
 * period end. Returns null when the key is missing, the call fails, or the
 * response has no usable status or period end; the caller then leaves
 * entitlement unchanged.
 */
export async function fetchWhopMembershipSnapshot(
  env: WhopWebhookEnv,
  membershipId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<WhopMembershipSnapshot | null> {
  const apiKey = env.WHOP_API_KEY?.trim()
  if (!apiKey) return null
  const baseUrl = (
    env.WHOP_API_BASE_URL?.trim() || WHOP_DEFAULT_API_BASE_URL
  ).replace(/\/+$/, '')
  let data: unknown
  try {
    const response = await fetchImpl(
      `${baseUrl}/memberships/${encodeURIComponent(membershipId)}`,
      { headers: { Authorization: `Bearer ${apiKey}` } },
    )
    if (!response.ok) return null
    data = await response.json()
  } catch {
    return null
  }
  const record = asRecord(data)
  if (record === null || nonEmptyString(record.id) !== membershipId) {
    return null
  }
  const rawStatus = nonEmptyString(record.status)
  const currentPeriodEnd = whopPeriodEndMillis(
    record.current_period_end ?? record.renewal_period_end,
  )
  if (rawStatus === undefined || currentPeriodEnd === undefined) return null
  return {
    status: normalizeWhopMembershipStatus(rawStatus),
    currentPeriodEnd,
    ...(typeof record.cancel_at_period_end === 'boolean'
      ? { cancelAtPeriodEnd: record.cancel_at_period_end }
      : {}),
  }
}
