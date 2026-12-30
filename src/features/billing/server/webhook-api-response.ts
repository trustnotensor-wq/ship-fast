import { ConvexHttpClient } from 'convex/browser'

import { api } from '../../../../convex/_generated/api'
import { createRuntimeConvexHttpClient } from '@/shared/convex/http-client'
import { timingSafeEqual } from '@/lib/timingSafeEqual'
import {
  applyReferralDiscountForUser,
  REFERRAL_REBATE_NOTE_KIND,
} from '@/features/referrals/server/referral-discount'
import { createLogger } from '@/lib/logger'
import {
  cancelWhopMembership,
  decideWhopWebhook,
  fetchWhopMembershipSnapshot,
  verifyWhopSignature,
  type WhopBillingMutation,
} from './whop-webhook'
import {
  SLACK_COLORS,
  sendSharedNotification,
  paymentDoneEvent,
  type SharedNotificationEvent,
} from '../../../../convex/lib/slack_notifications_shared'

type WebhookConvexClient = Pick<ConvexHttpClient, 'mutation' | 'query'>
type ApplyReferralDiscount = (
  env: NodeJS.ProcessEnv,
  userId: string,
) => Promise<{ applied: boolean; reason: string }>
type CardProvider = 'stripe' | 'razorpay'
type Provider = CardProvider | 'whop'
type BillingWebhookEnv = NodeJS.ProcessEnv
type JsonRecord = Record<string, unknown>
type BillingStatus =
  | 'active'
  | 'trialing'
  | 'authenticated'
  | 'past_due'
  | 'cancelled'
  | 'pending'
type PartnerMutation = {
  idempotencyKey: string
  partnerEvent:
    | {
        amount: number
        currency: string
        invoiceId: string
        kind: 'sale'
        providerPaymentId: string
        providerSubscriptionId: string
      }
    | {
        amount: number
        currency: string
        invoiceId: string
        kind: 'refund'
        providerPaymentId: string
        remainingAmount: number
        refundId: string
      }
  provider: 'razorpay' | 'stripe'
}

const MAX_WEBHOOK_BODY_BYTES = 1_048_576

const logger = createLogger('api.billing.webhook')

/**
 * A non-2xx response on the webhook endpoint means a real payment event was
 * lost or deferred (the provider will retry for a while, then give up).
 * These paths used to return silently — no log, no alert — so a missing
 * BILLING_WEBHOOK_MUTATION_SECRET or a failing Convex mutation was invisible
 * until a customer complained. Alert to Slack via the existing shared
 * notifier (same payload shape as every other notification) and log at
 * error level. Signature-verification 400s from garbage requests are NOT
 * alerted. No secrets or raw payloads are ever included.
 */
const webhookProcessingFailureEvent = (args: {
  provider: Provider
  eventType?: string
  statusCode: number
  reason: string
}): SharedNotificationEvent => ({
  emoji: '🚨',
  title: 'Billing Webhook Processing Failed',
  color: SLACK_COLORS.BLOCKER_RED,
  fields: [
    { label: 'Provider', value: `\`${args.provider}\`` },
    ...(args.eventType
      ? [{ label: 'Event', value: `\`${args.eventType}\`` }]
      : []),
    { label: 'Status', value: `\`${args.statusCode}\`` },
    { label: 'Reason', value: args.reason },
    {
      label: 'Impact',
      value:
        'A payment event was not applied. The provider retries with backoff — investigate before retries are exhausted.',
    },
  ],
  footer: 'Ship Fast • Billing Webhook',
})

/**
 * Per-process throttle so a burst of failing deliveries (or scanner traffic
 * hitting an unconfigured endpoint) produces one Slack alert per failure
 * kind per window instead of one per request. Error logs are never throttled.
 */
const WEBHOOK_ALERT_THROTTLE_MS = 15 * 60_000
const lastWebhookAlertAt = new Map<string, number>()

export function alertWebhookFailure(
  args: {
    provider: Provider
    eventType?: string
    statusCode: number
    reason: string
    error?: unknown
  },
  env: BillingWebhookEnv,
): void {
  logger.error('billing webhook processing failed', {
    provider: args.provider,
    eventType: args.eventType,
    statusCode: args.statusCode,
    reason: args.reason,
    ...(args.error instanceof Error ? { error: args.error } : {}),
  })

  const throttleKey = `${args.provider}:${args.statusCode}:${args.reason}`
  const now = Date.now()
  const lastAt = lastWebhookAlertAt.get(throttleKey)
  if (lastAt !== undefined && now - lastAt < WEBHOOK_ALERT_THROTTLE_MS) return
  lastWebhookAlertAt.set(throttleKey, now)

  void sendSharedNotification(
    webhookProcessingFailureEvent({
      provider: args.provider,
      eventType: args.eventType,
      statusCode: args.statusCode,
      reason: args.reason,
    }),
    env,
  ).catch(() => {})
}

function json(body: unknown, init?: ResponseInit) {
  return new Response(JSON.stringify(body), {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...init?.headers,
    },
  })
}

function toHex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('')
}

async function hmacSha256(secret: string, payload: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  return toHex(
    await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload)),
  )
}

async function verifyStripeSignature(
  rawBody: string,
  signatureHeader: string,
  secret: string,
): Promise<boolean> {
  // A Stripe-Signature header carries ONE `t` and one `v1` per active signing
  // secret: during a secret rotation both the old and new endpoint secrets sign
  // the payload, producing `t=...,v1=<old>,v1=<new>`. `Object.fromEntries` keeps
  // only the last, so every event signed by the other secret was rejected for
  // the whole rotation window. Collect all v1 schemes and accept any match.
  let timestampPart = ''
  const signatures: string[] = []
  for (const part of signatureHeader.split(',')) {
    const separator = part.indexOf('=')
    if (separator < 0) continue
    const key = part.slice(0, separator).trim()
    const value = part.slice(separator + 1).trim()
    if (!key || !value) continue
    if (key === 't' && !timestampPart) timestampPart = value
    else if (key === 'v1') signatures.push(value)
  }
  if (!timestampPart || signatures.length === 0) return false

  // Replay attack protection: reject timestamps older than 5 minutes
  const timestamp = Number.parseInt(timestampPart, 10)
  if (!Number.isFinite(timestamp)) return false
  const TOLERANCE_SECONDS = 300
  const nowSeconds = Math.floor(Date.now() / 1000)
  if (Math.abs(nowSeconds - timestamp) > TOLERANCE_SECONDS) return false

  const expected = await hmacSha256(secret, `${timestampPart}.${rawBody}`)
  // Compare against every candidate — no early return, so the number of
  // signatures offered does not change how long the check takes.
  return signatures.reduce(
    (matched, signature) => timingSafeEqual(expected, signature) || matched,
    false,
  )
}

async function verifyRazorpaySignature(
  rawBody: string,
  signatureHeader: string,
  secret: string,
): Promise<boolean> {
  const expected = await hmacSha256(secret, rawBody)
  return timingSafeEqual(expected, signatureHeader)
}

function normalizeStripeStatus(status: unknown): BillingStatus {
  if (status === 'active') return 'active'
  if (status === 'trialing') return 'trialing'
  if (status === 'past_due') return 'past_due'
  if (status === 'canceled' || status === 'cancelled') return 'cancelled'
  // Deny-by-default: unknown statuses must NOT grant active access.
  return 'cancelled'
}

function normalizeRazorpayStatus(status: unknown): BillingStatus {
  if (status === 'active') return 'active'
  if (status === 'authenticated') return 'authenticated'
  if (status === 'trialing') return 'trialing'
  if (status === 'past_due') return 'past_due'
  if (status === 'cancelled' || status === 'canceled') return 'cancelled'
  // `created` is the pre-activation state — first charge hasn't settled.
  // Map to `pending` so the UI shows "payment is being processed" rather
  // than falsely marking the subscription as cancelled.
  if (status === 'created') return 'pending'
  // Razorpay `pending` means an auto-charge failed and is being retried —
  // semantically equivalent to Stripe's `past_due`, not our `pending`
  // (which means "payment is being processed, not yet activated").
  if (status === 'pending') return 'past_due'
  // Deny-by-default: unknown statuses (halted, etc.) must NOT grant active
  // access. Map to cancelled so the user loses entitlement until a
  // recognized active status arrives.
  return 'cancelled'
}

function toMillisFromUnixSeconds(value: unknown): number | undefined {
  const seconds = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(seconds) && seconds > 0
    ? Math.round(seconds * 1000)
    : undefined
}

function creditsForPack(packId: string): number {
  return packId === '10_credits' ? 10 : packId === '3_credits' ? 3 : 0
}

/**
 * Event names we act on. Anything else is acknowledged and ignored.
 *
 * Without this, `stripePayloadToMutation` / `razorpayPayloadToMutation` read
 * only `data.object` and never looked at the event type, so a
 * `customer.subscription.deleted` or `subscription.halted` payload was
 * processed exactly like a successful one.
 */
const STRIPE_HANDLED_EVENTS = new Set([
  'checkout.session.completed',
  'checkout.session.async_payment_succeeded',
  'customer.subscription.created',
  'customer.subscription.updated',
  'customer.subscription.deleted',
  'customer.subscription.paused',
  'customer.subscription.resumed',
  'invoice.paid',
  'invoice.payment_succeeded',
  'invoice.payment_failed',
])

const RAZORPAY_HANDLED_EVENTS = new Set([
  'order.paid',
  'payment.captured',
  'subscription.activated',
  'subscription.authenticated',
  'subscription.charged',
  'subscription.completed',
  'subscription.cancelled',
  'subscription.halted',
  'subscription.paused',
  'subscription.pending',
  'subscription.resumed',
  'subscription.updated',
])

/**
 * Events that revoke access rather than grant it. A refund or a won dispute
 * must claw back the entitlement that the original payment granted.
 */
const STRIPE_REVOCATION_EVENTS = new Set([
  'charge.refunded',
  'charge.dispute.created',
  'charge.dispute.closed',
  'customer.subscription.deleted',
  'invoice.payment_failed',
])

const RAZORPAY_REVOCATION_EVENTS = new Set([
  'payment.failed',
  'refund.processed',
  'refund.created',
  'subscription.halted',
  'subscription.cancelled',
])

function stripeEventName(event: unknown): string {
  const record = asRecord(event)
  return typeof record?.type === 'string' ? record.type : ''
}

/** Copy the X-Razorpay-Event-Id header onto the event when the body has no id. */
export function withRazorpayEventId(event: unknown, request: Request): unknown {
  const record = asRecord(event)
  if (!record || (typeof record.id === 'string' && record.id)) return event
  const headerId = request.headers.get('x-razorpay-event-id')?.trim()
  return headerId ? { ...record, id: headerId } : event
}

function razorpayEventName(event: unknown): string {
  const record = asRecord(event)
  return typeof record?.event === 'string' ? record.event : ''
}

/**
 * Expected paid amount for a credit pack, in the provider's minor unit.
 * Returns null when the deployment has not configured a price for the pack —
 * in that case we cannot validate and must not grant credits.
 */
function expectedPackAmount(
  provider: CardProvider,
  packId: string,
  env: BillingWebhookEnv,
): number | null {
  const key =
    provider === 'razorpay'
      ? packId === '10_credits'
        ? 'RAZORPAY_CREDITS_10_PAISE'
        : packId === '3_credits'
          ? 'RAZORPAY_CREDITS_3_PAISE'
          : ''
      : packId === '10_credits'
        ? 'STRIPE_CREDITS_10_AMOUNT'
        : packId === '3_credits'
          ? 'STRIPE_CREDITS_3_AMOUNT'
          : ''
  if (!key) return null
  const configured = Number.parseInt(env[key] ?? '', 10)
  return Number.isSafeInteger(configured) && configured > 0 ? configured : null
}

/**
 * The currency each provider's pack prices are denominated in.
 *
 * Without this the amount check is meaningless: `RAZORPAY_CREDITS_10_PAISE`
 * is ₹299 expressed as 29900 paise, and a payment of 29900 in *any* other
 * currency clears the same threshold. Comparing a number against a number
 * denominated in something else is not validation.
 */
const PACK_CURRENCY: Record<CardProvider, string> = {
  razorpay: 'INR',
  stripe: 'USD',
}

/**
 * Grant credits only when the payment actually matches the pack: the right
 * product, at the configured price, in the currency that price is quoted in.
 * Otherwise a caller who can influence the checkout amount — or a replayed
 * low-value payment carrying `packId` metadata — buys 10 credits for the price
 * of nothing.
 */
function creditsForVerifiedPack(
  provider: CardProvider,
  packId: string,
  amountPaid: unknown,
  env: BillingWebhookEnv,
  currency?: unknown,
): number {
  const credits = creditsForPack(packId)
  if (credits === 0) return 0
  const expected = expectedPackAmount(provider, packId, env)
  if (expected === null) return 0

  // An absent currency is not treated as a match. We cannot confirm the
  // denomination, so we cannot confirm the price.
  const paidCurrency =
    typeof currency === 'string' ? currency.trim().toUpperCase() : ''
  if (paidCurrency !== PACK_CURRENCY[provider]) return 0

  const paid = positiveInteger(amountPaid)
  return paid !== null && paid >= expected ? credits : 0
}

function asRecord(value: unknown): JsonRecord | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as JsonRecord)
    : null
}

async function readWebhookBody(request: Request): Promise<string | null> {
  const contentLength = Number(request.headers.get('content-length'))
  if (
    Number.isFinite(contentLength) &&
    contentLength > MAX_WEBHOOK_BODY_BYTES
  ) {
    return null
  }

  const reader = request.body?.getReader()
  if (!reader) return ''

  const decoder = new TextDecoder()
  let byteLength = 0
  let body = ''

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break

      byteLength += value.byteLength
      if (byteLength > MAX_WEBHOOK_BODY_BYTES) {
        await reader.cancel()
        return null
      }
      body += decoder.decode(value, { stream: true })
    }
    return body + decoder.decode()
  } finally {
    reader.releaseLock()
  }
}

function stripePayloadToMutation(event: unknown, env: BillingWebhookEnv) {
  const eventRecord = asRecord(event)
  const data = asRecord(eventRecord?.data)
  const object = asRecord(data?.object)
  if (!eventRecord || !object) return null
  if (!STRIPE_HANDLED_EVENTS.has(stripeEventName(event))) return null

  const metadata = asRecord(object.metadata) ?? {}
  const plan = asRecord(object.plan)
  const userId = metadata.userId ?? object.client_reference_id
  const mode =
    metadata.mode ?? (object.mode === 'subscription' ? 'subscription' : '')
  const packId = String(metadata.packId ?? '')

  if (!userId) return null
  if (mode === 'credit_pack') {
    const credits = creditsForVerifiedPack(
      'stripe',
      packId,
      object.amount_total ?? object.amount_paid ?? object.amount_received,
      env,
      object.currency,
    )
    return credits > 0
      ? {
          provider: 'stripe' as const,
          idempotencyKey: String(eventRecord.id || object.id),
          userId: String(userId),
          credits,
        }
      : null
  }

  const subscriptionId = String(object.subscription ?? object.id ?? '')
  return {
    provider: 'stripe' as const,
    idempotencyKey: String(eventRecord.id || object.id),
    userId: String(userId),
    subscription: {
      status: normalizeStripeStatus(object.status),
      planId: String(metadata.tier ?? plan?.id ?? 'pro'),
      providerSubscriptionId: subscriptionId || undefined,
      providerCheckoutId: String(object.id ?? '') || undefined,
      currentPeriodEnd: toMillisFromUnixSeconds(object.current_period_end),
      cancelAtPeriodEnd:
        typeof object.cancel_at_period_end === 'boolean'
          ? object.cancel_at_period_end
          : undefined,
    },
  }
}

function razorpayPayloadToMutation(event: unknown, env: BillingWebhookEnv) {
  const eventRecord = asRecord(event)
  const payload = asRecord(eventRecord?.payload)
  if (!eventRecord || !payload) return null
  if (!RAZORPAY_HANDLED_EVENTS.has(razorpayEventName(event))) return null

  // Razorpay webhooks include a unique event ID. Without it we cannot
  // deduplicate reliably — reject the payload rather than risk collisions.
  const eventId = String(eventRecord.id || '')
  if (!eventId) return null

  const subscriptionContainer = asRecord(payload.subscription)
  const subscription = asRecord(subscriptionContainer?.entity)
  if (subscription) {
    const notes = asRecord(subscription.notes) ?? {}
    const userId = notes.userId ?? notes.user_id
    if (!userId) return null
    return {
      provider: 'razorpay' as const,
      idempotencyKey: eventId,
      userId: String(userId),
      subscription: {
        status: normalizeRazorpayStatus(subscription.status),
        planId: String(subscription.plan_id ?? notes.tier ?? 'pro'),
        providerSubscriptionId: String(subscription.id),
        currentPeriodEnd: toMillisFromUnixSeconds(subscription.current_end),
        // Razorpay doesn't expose a cancel-at-cycle-end flag on the
        // subscription entity; a pending scheduled change is the closest
        // available signal that cancellation was requested but not yet final.
        cancelAtPeriodEnd:
          typeof subscription.has_scheduled_changes === 'boolean'
            ? subscription.has_scheduled_changes
            : undefined,
      },
    }
  }

  const orderContainer = asRecord(payload.order)
  const order = asRecord(orderContainer?.entity)
  const notes = asRecord(order?.notes) ?? {}
  const userId = notes.userId ?? notes.user_id
  const packId = String(notes.packId ?? notes.pack_id ?? '')
  const credits = creditsForVerifiedPack(
    'razorpay',
    packId,
    order?.amount_paid ?? order?.amount,
    env,
    order?.currency,
  )
  return userId && credits > 0
    ? {
        provider: 'razorpay' as const,
        idempotencyKey: eventId,
        userId: String(userId),
        credits,
      }
    : null
}

function positiveInteger(value: unknown): number | null {
  const amount = typeof value === 'number' ? value : Number(value)
  return Number.isSafeInteger(amount) && amount > 0 ? amount : null
}

function currencyCode(value: unknown): string | null {
  const currency = typeof value === 'string' ? value.trim().toLowerCase() : ''
  return /^[a-z]{3}$/.test(currency) ? currency : null
}

function razorpayPartnerPayloadToMutation(
  event: unknown,
): PartnerMutation | null {
  const eventRecord = asRecord(event)
  const payload = asRecord(eventRecord?.payload)
  const eventName =
    typeof eventRecord?.event === 'string' ? eventRecord.event : ''
  if (!payload) return null

  if (eventName === 'invoice.paid') {
    const invoice = asRecord(asRecord(payload.invoice)?.entity)
    const payment = asRecord(asRecord(payload.payment)?.entity)
    const invoiceId = String(invoice?.id ?? '')
    const subscriptionId = String(invoice?.subscription_id ?? '')
    const invoicePaymentId = String(invoice?.payment_id ?? '')
    const paymentId = String(payment?.id ?? invoicePaymentId)
    if (!invoiceId || !subscriptionId || !paymentId) return null
    if (invoicePaymentId && invoicePaymentId !== paymentId) return null
    if (payment?.invoice_id && String(payment.invoice_id) !== invoiceId) {
      return null
    }

    const invoiceAmount = positiveInteger(invoice?.amount_paid)
    const invoiceCurrency = currencyCode(invoice?.currency)
    const paymentAmount = positiveInteger(payment?.amount)
    const paymentCurrency = currencyCode(payment?.currency)
    const amount =
      invoiceAmount !== null && invoiceCurrency !== null
        ? invoiceAmount
        : paymentAmount
    const currency =
      invoiceAmount !== null && invoiceCurrency !== null
        ? invoiceCurrency
        : paymentCurrency
    if (amount === null || currency === null) return null

    return {
      idempotencyKey: `invoice.paid:${invoiceId}`,
      partnerEvent: {
        amount,
        currency,
        invoiceId,
        kind: 'sale',
        providerPaymentId: paymentId,
        providerSubscriptionId: subscriptionId,
      },
      provider: 'razorpay',
    }
  }

  if (eventName === 'refund.processed') {
    const payment = asRecord(asRecord(payload.payment)?.entity)
    const refund = asRecord(asRecord(payload.refund)?.entity)
    const paymentId = String(payment?.id ?? '')
    const refundPaymentId = String(refund?.payment_id ?? '')
    const invoiceId = String(payment?.invoice_id ?? '')
    const refundId = String(refund?.id ?? '')
    const amount = positiveInteger(refund?.amount)
    const paymentAmount = positiveInteger(payment?.amount)
    const amountRefunded = positiveInteger(payment?.amount_refunded)
    const currency =
      currencyCode(refund?.currency) ?? currencyCode(payment?.currency)
    if (
      !paymentId ||
      !refundPaymentId ||
      paymentId !== refundPaymentId ||
      !invoiceId ||
      !refundId ||
      amount === null ||
      paymentAmount === null ||
      amountRefunded === null ||
      amountRefunded > paymentAmount ||
      currency === null
    ) {
      return null
    }

    return {
      idempotencyKey: `refund.processed:${refundId}`,
      partnerEvent: {
        amount,
        currency,
        invoiceId,
        kind: 'refund',
        providerPaymentId: paymentId,
        remainingAmount: paymentAmount - amountRefunded,
        refundId,
      },
      provider: 'razorpay',
    }
  }

  return null
}

// Stripe equivalent of razorpayPartnerPayloadToMutation: a paid subscription
// invoice becomes a Dub "sale" so partner-referred Stripe customers earn
// commissions too. Attribution to a partner happens in the Convex mutation
// (via the subscription → user → dub_partner acquisition lookup).
function stripePartnerPayloadToMutation(
  event: unknown,
): PartnerMutation | null {
  const eventRecord = asRecord(event)
  const eventName =
    typeof eventRecord?.type === 'string' ? eventRecord.type : ''
  if (
    eventName !== 'invoice.paid' &&
    eventName !== 'invoice.payment_succeeded'
  ) {
    return null
  }
  const object = asRecord(asRecord(eventRecord?.data)?.object)
  if (!object) return null

  const invoiceId = String(object.id ?? '')
  const subscriptionId = String(object.subscription ?? '')
  const paymentId = String(object.payment_intent ?? object.charge ?? '')
  const amount = positiveInteger(object.amount_paid)
  const currency = currencyCode(object.currency)
  if (!invoiceId || !subscriptionId || amount === null || currency === null) {
    return null
  }

  return {
    idempotencyKey: `invoice.paid:${invoiceId}`,
    partnerEvent: {
      amount,
      currency,
      invoiceId,
      kind: 'sale',
      providerPaymentId: paymentId,
      providerSubscriptionId: subscriptionId,
    },
    provider: 'stripe',
  }
}

type RevocationMutation = {
  provider: CardProvider
  idempotencyKey: string
  providerSubscriptionId?: string
  userId?: string
  creditsToRevoke?: number
  reason: string
}

/**
 * Map a refund / dispute / failed-renewal event onto a `revokeBillingAccess`
 * call. Returns null for every other event.
 */
function revocationPayload(
  event: unknown,
  provider: CardProvider,
): RevocationMutation | null {
  const eventRecord = asRecord(event)
  if (!eventRecord) return null

  if (provider === 'stripe') {
    const eventName = stripeEventName(event)
    if (!STRIPE_REVOCATION_EVENTS.has(eventName)) return null
    // A closed dispute only revokes when the customer won it.
    if (eventName === 'charge.dispute.closed') {
      const disputeStatus = asRecord(asRecord(eventRecord.data)?.object)?.status
      if (disputeStatus !== 'lost') return null
    }
    const object = asRecord(asRecord(eventRecord.data)?.object)
    if (!object) return null
    const metadata = asRecord(object.metadata) ?? {}
    const eventId = String(eventRecord.id ?? '')
    if (!eventId) return null
    const packId = String(metadata.packId ?? '')
    return {
      provider,
      idempotencyKey: `revoke:${eventId}`,
      providerSubscriptionId:
        String(object.subscription ?? object.id ?? '') || undefined,
      userId:
        String(metadata.userId ?? object.client_reference_id ?? '') ||
        undefined,
      creditsToRevoke: creditsForPack(packId) || undefined,
      reason: eventName,
    }
  }

  const eventName = razorpayEventName(event)
  if (!RAZORPAY_REVOCATION_EVENTS.has(eventName)) return null
  const eventId = String(eventRecord.id ?? '')
  if (!eventId) return null
  const payload = asRecord(eventRecord.payload)
  const subscription = asRecord(asRecord(payload?.subscription)?.entity)
  const payment = asRecord(asRecord(payload?.payment)?.entity)
  const order = asRecord(asRecord(payload?.order)?.entity)
  const notes =
    asRecord(subscription?.notes) ??
    asRecord(order?.notes) ??
    asRecord(payment?.notes) ??
    {}
  const packId = String(notes.packId ?? notes.pack_id ?? '')
  return {
    provider,
    idempotencyKey: `revoke:${eventId}`,
    providerSubscriptionId: String(subscription?.id ?? '') || undefined,
    userId: String(notes.userId ?? notes.user_id ?? '') || undefined,
    creditsToRevoke: creditsForPack(packId) || undefined,
    reason: eventName,
  }
}

const RAZORPAY_REFUND_EVENTS = new Set(['refund.created', 'refund.processed'])

async function razorpayApi(
  env: BillingWebhookEnv,
  method: 'GET' | 'POST',
  path: string,
  body?: unknown,
): Promise<{ ok: boolean; status: number; data: JsonRecord }> {
  const auth = Buffer.from(
    `${env.RAZORPAY_KEY_ID ?? ''}:${env.RAZORPAY_KEY_SECRET ?? ''}`,
  ).toString('base64')
  const response = await fetch(`https://api.razorpay.com/v1${path}`, {
    method,
    headers: {
      Authorization: `Basic ${auth}`,
      'Content-Type': 'application/json',
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(6_000),
  })
  const data = ((await response.json().catch(() => ({}))) ?? {}) as JsonRecord
  return { ok: response.ok, status: response.status, data }
}

/**
 * A Razorpay refund on a SUBSCRIPTION payment. Its payment carries no user id
 * (only the subscription's notes do; verified on the test account), so the
 * generic revocation found nothing and a fully refunded buyer kept Pro and
 * kept being charged. Now:
 * - our own referral rebate (notes.kind = referral_rebate): nothing to do;
 * - a partial refund: alert a human, Pro unchanged;
 * - a full refund: cancel the subscription at Razorpay now (its invoice names
 *   it), then revoke Pro here.
 * Returns null for a payment that is not a subscription payment (a credit
 * pack), which keeps the existing revocation path.
 */
async function handleRazorpaySubscriptionRefund(
  event: unknown,
  eventType: string,
  env: BillingWebhookEnv,
  client: WebhookConvexClient,
  mutationSecret: string,
): Promise<Response | null> {
  const eventRecord = asRecord(event)
  const payload = asRecord(eventRecord?.payload)
  const refund = asRecord(asRecord(payload?.refund)?.entity)
  const payment = asRecord(asRecord(payload?.payment)?.entity)
  if (asRecord(refund?.notes)?.kind === REFERRAL_REBATE_NOTE_KIND)
    return json({ received: true, ignored: true, reason: 'referral_rebate' })
  const invoiceId = String(payment?.invoice_id ?? '')
  if (!invoiceId) return null

  const paymentId = String(payment?.id ?? refund?.payment_id ?? '')
  const amount = Number(payment?.amount ?? 0)
  const refunded = Number(payment?.amount_refunded ?? refund?.amount ?? 0)
  if (!(amount > 0) || refunded < amount) {
    alertWebhookFailure(
      {
        provider: 'razorpay',
        eventType,
        statusCode: 200,
        reason: `Partial Razorpay refund on subscription payment ${paymentId} (${refunded} of ${amount} paise). Pro left unchanged: decide manually.`,
      },
      env,
    )
    return json({ received: true, logged: true, reason: 'partial_refund' })
  }

  const fail = (statusCode: number, reason: string) => {
    alertWebhookFailure(
      { provider: 'razorpay', eventType, statusCode, reason },
      env,
    )
    return statusCode >= 500
      ? json({ error: 'Razorpay refund not applied.' }, { status: statusCode })
      : json({ received: true, logged: true, reason: 'refund_manual' })
  }

  let subscriptionId = ''
  try {
    const invoice = await razorpayApi(
      env,
      'GET',
      `/invoices/${encodeURIComponent(invoiceId)}`,
    )
    if (!invoice.ok)
      return fail(
        invoice.status >= 500 ? 503 : 200,
        `Full refund of ${paymentId}: invoice ${invoiceId} unreadable (${invoice.status}). Cancel the subscription in Razorpay by hand.`,
      )
    subscriptionId = String(invoice.data.subscription_id ?? '')
    if (!subscriptionId)
      return fail(
        200,
        `Full refund of ${paymentId}: invoice ${invoiceId} names no subscription. Check it in Razorpay.`,
      )
    const cancel = await razorpayApi(
      env,
      'POST',
      `/subscriptions/${encodeURIComponent(subscriptionId)}/cancel`,
      { cancel_at_cycle_end: 0 },
    )
    if (!cancel.ok) {
      const current = await razorpayApi(
        env,
        'GET',
        `/subscriptions/${encodeURIComponent(subscriptionId)}`,
      )
      const status = String(current.data.status ?? '')
      if (!['cancelled', 'completed', 'expired'].includes(status))
        return fail(
          cancel.status >= 500 ? 503 : 200,
          `Full refund of ${paymentId}: Razorpay refused to cancel ${subscriptionId} (${cancel.status}). Cancel it by hand; Pro is unchanged until then.`,
        )
    }
  } catch (error) {
    return fail(
      503,
      `Full refund of ${paymentId}: Razorpay unreachable (${error instanceof Error ? error.message : 'error'}).`,
    )
  }

  try {
    await client.mutation(api.billing.revokeBillingAccess, {
      secret: mutationSecret,
      provider: 'razorpay',
      idempotencyKey: `revoke:${String(eventRecord?.id ?? paymentId)}`,
      providerSubscriptionId: subscriptionId,
      reason: eventType,
    })
  } catch (error) {
    alertWebhookFailure(
      {
        provider: 'razorpay',
        eventType,
        statusCode: 502,
        reason: 'Convex revokeBillingAccess mutation failed.',
        error,
      },
      env,
    )
    return json({ error: 'Webhook processing failed.' }, { status: 502 })
  }
  logger.info('razorpay full refund: subscription cancelled and revoked', {
    paymentId,
    subscriptionId,
  })
  return json({ received: true, revoked: true })
}

export async function createWebhookApiResponse(
  request: Request,
  provider: Provider,
  env: BillingWebhookEnv = process.env,
  clientOverride?: WebhookConvexClient,
  applyDiscount: ApplyReferralDiscount = applyReferralDiscountForUser,
): Promise<Response> {
  const rawBody = await readWebhookBody(request)
  if (rawBody === null) {
    return json({ error: 'Webhook payload is too large.' }, { status: 413 })
  }
  if (provider === 'whop') {
    return await createWhopWebhookResponse(
      request,
      rawBody,
      env,
      clientOverride,
      applyDiscount,
    )
  }
  const providerSecret =
    provider === 'stripe'
      ? env.STRIPE_WEBHOOK_SECRET
      : env.RAZORPAY_WEBHOOK_SECRET
  const mutationSecret = env.BILLING_WEBHOOK_MUTATION_SECRET
  if (!providerSecret || !mutationSecret) {
    const missingKeys = [
      ...(providerSecret
        ? []
        : [
            provider === 'stripe'
              ? 'STRIPE_WEBHOOK_SECRET'
              : 'RAZORPAY_WEBHOOK_SECRET',
          ]),
      ...(mutationSecret ? [] : ['BILLING_WEBHOOK_MUTATION_SECRET']),
    ]
    alertWebhookFailure(
      {
        provider,
        statusCode: 503,
        reason: `Webhook endpoint is not configured — missing ${missingKeys.join(', ')}.`,
      },
      env,
    )
    return json(
      { error: `${provider} webhook is not configured.` },
      { status: 503 },
    )
  }

  const signature =
    provider === 'stripe'
      ? (request.headers.get('stripe-signature') ?? '')
      : (request.headers.get('x-razorpay-signature') ?? '')
  const valid =
    provider === 'stripe'
      ? await verifyStripeSignature(rawBody, signature, providerSecret)
      : await verifyRazorpaySignature(rawBody, signature, providerSecret)
  if (!valid) {
    // Non-secret request details tell a real provider delivery (event id
    // header, provider user agent) from smoke probes and scanners.
    logger.warn('invalid webhook signature', {
      provider,
      path: new URL(request.url).pathname,
      hasSignature: signature.length > 0,
      eventId:
        provider === 'razorpay'
          ? request.headers.get('x-razorpay-event-id')
          : null,
      userAgent: (request.headers.get('user-agent') ?? '').slice(0, 120),
    })
    return json({ error: 'Invalid webhook signature.' }, { status: 400 })
  }

  let event: unknown
  try {
    event = JSON.parse(rawBody)
  } catch {
    logger.warn('invalid webhook body (unparseable JSON)', { provider })
    return json({ error: 'Invalid webhook body.' }, { status: 400 })
  }
  // Razorpay's body has no event id: it comes in the X-Razorpay-Event-Id
  // header. Every parser below dedupes on `event.id` and drops an event
  // without one, so without this every real Razorpay event was ignored
  // (seen on staging 2026-11-06: subscription.activated "ignored").
  if (provider === 'razorpay') event = withRazorpayEventId(event, request)
  // Signature-verified event type, for alert context on failure paths.
  const eventType =
    provider === 'stripe' ? stripeEventName(event) : razorpayEventName(event)
  logger.info('webhook received', { provider, eventType })
  const partnerMutationPayload =
    env.DUB_PARTNERS_ENABLED?.trim().toLowerCase() === 'true'
      ? provider === 'razorpay'
        ? razorpayPartnerPayloadToMutation(event)
        : stripePartnerPayloadToMutation(event)
      : null

  const client = clientOverride ?? createRuntimeConvexHttpClient()

  if (partnerMutationPayload !== null) {
    try {
      await client.mutation(api.partners.applyPartnerBillingWebhook, {
        secret: mutationSecret,
        ...partnerMutationPayload,
      })
    } catch (error) {
      alertWebhookFailure(
        {
          provider,
          eventType,
          statusCode: 502,
          reason: 'Convex applyPartnerBillingWebhook mutation failed.',
          error,
        },
        env,
      )
      return json({ error: 'Webhook processing failed.' }, { status: 502 })
    }
    // Deliberately NOT returning here. Partner attribution and the customer's
    // own entitlement are independent concerns; short-circuiting meant that
    // with DUB_PARTNERS_ENABLED=true an `invoice.paid` never reached
    // applyBillingWebhook, so paying customers silently kept no subscription.
  }

  if (provider === 'razorpay' && RAZORPAY_REFUND_EVENTS.has(eventType)) {
    const handled = await handleRazorpaySubscriptionRefund(
      event,
      eventType,
      env,
      client,
      mutationSecret,
    )
    if (handled !== null) return handled
  }

  const revocation = revocationPayload(event, provider)
  if (revocation !== null) {
    logger.info('processing revocation', {
      provider,
      eventType,
      reason: revocation.reason,
      providerSubscriptionId: revocation.providerSubscriptionId,
    })
    try {
      await client.mutation(api.billing.revokeBillingAccess, {
        secret: mutationSecret,
        ...revocation,
      })
    } catch (error) {
      logger.error('revocation mutation failed', {
        provider,
        eventType,
        reason: revocation.reason,
        error: error instanceof Error ? error.message : String(error),
      })
      alertWebhookFailure(
        {
          provider,
          eventType,
          statusCode: 502,
          reason: 'Convex revokeBillingAccess mutation failed.',
          error,
        },
        env,
      )
      return json({ error: 'Webhook processing failed.' }, { status: 502 })
    }
    logger.info('revocation complete', { provider, eventType })
    return json({ received: true, revoked: true })
  }

  const mutationPayload =
    provider === 'stripe'
      ? stripePayloadToMutation(event, env)
      : razorpayPayloadToMutation(event, env)
  if (mutationPayload === null) {
    logger.info('webhook event ignored (no mutation payload)', {
      provider,
      eventType,
    })
    return json({ received: true, ignored: true })
  }

  logger.info('processing billing webhook', {
    provider,
    eventType,
    userId: mutationPayload.userId,
    hasSubscription: 'subscription' in mutationPayload,
    credits: 'credits' in mutationPayload ? mutationPayload.credits : undefined,
  })

  return await applyBillingMutationAndNotify({
    client,
    env,
    applyDiscount,
    eventType,
    mutationPayload,
    mutationSecret,
    notifyPayment:
      provider === 'stripe' || RAZORPAY_PAYMENT_EVENTS.has(eventType),
  })
}

type BillingMutationPayload =
  | NonNullable<ReturnType<typeof stripePayloadToMutation>>
  | NonNullable<ReturnType<typeof razorpayPayloadToMutation>>
  | WhopBillingMutation

/** Razorpay events that are an actual charge (one Slack message per payment). */
const RAZORPAY_PAYMENT_EVENTS = new Set(['subscription.charged', 'order.paid'])

/**
 * The existing "Payment Completed" Slack message, with the payer's name and
 * email from their most recent session so it is actionable. Best-effort.
 */
async function notifyPaymentDone(
  client: WebhookConvexClient,
  env: BillingWebhookEnv,
  mutationSecret: string,
  payment: {
    provider: Provider
    userId: string
    type: 'subscription' | 'credit_pack'
    planId?: string
    credits?: number
    amount?: number
    currency?: string
  },
): Promise<void> {
  let payerName: string | undefined
  let payerEmail: string | undefined
  try {
    const userInfo = await client.query(
      api.sessions.getUserInfoByUserIdPublic,
      { userId: payment.userId, secret: mutationSecret },
    )
    payerName = userInfo?.userName
    payerEmail = userInfo?.userEmail
  } catch {
    // Send the notification without name/email if the lookup fails.
  }
  void sendSharedNotification(
    paymentDoneEvent({
      ...payment,
      userName: payerName,
      userEmail: payerEmail,
    }),
    env,
  ).catch(() => {})
}

/**
 * A Whop `payment.succeeded` for the Pro product, as the Slack payment
 * message needs it. Amount in minor units (paise) including tax.
 */
function whopProPayment(
  event: unknown,
  env: BillingWebhookEnv,
): {
  userId: string
  planId: string
  amount?: number
  currency?: string
} | null {
  const data = asRecord(asRecord(event)?.data)
  if (!data) return null
  const planId = String(data.variant_id ?? asRecord(data.plan)?.id ?? '')
  const proPlans = [env.WHOP_PRO_PLAN_ID, env.WHOP_PRO_REFERRAL_PLAN_ID]
    .map((id) => id?.trim())
    .filter(Boolean)
  if (!planId || !proPlans.includes(planId)) return null
  const userId = String(asRecord(data.metadata)?.shipfastUserId ?? '').trim()
  if (!userId) return null
  const total = asRecord(data.total)
  const amount = Number(total?.amount ?? data.total)
  const currency = String(total?.currency ?? data.currency ?? '')
  return {
    userId,
    planId,
    ...(Number.isFinite(amount) && amount > 0
      ? { amount: Math.round(amount * 100) }
      : {}),
    ...(currency ? { currency } : {}),
  }
}

/**
 * Shared tail of every provider: apply the entitlement through
 * `applyBillingWebhook` (one path for all providers), reconcile the referral
 * discount, and send the existing payment Slack notification.
 */
async function applyBillingMutationAndNotify(args: {
  client: WebhookConvexClient
  env: BillingWebhookEnv
  applyDiscount: ApplyReferralDiscount
  eventType: string
  mutationPayload: BillingMutationPayload
  mutationSecret: string
  /**
   * Post the "Payment Completed" Slack message. Only events that ARE a
   * payment do: a Whop membership update, a cancellation or a refund is not,
   * and Razorpay sends authenticated + activated + charged for one payment.
   */
  notifyPayment: boolean
}): Promise<Response> {
  const { client, env, applyDiscount, eventType, mutationPayload } = args
  const { mutationSecret } = args
  const provider = mutationPayload.provider
  let result: {
    duplicate?: boolean
    stale?: boolean
    referralUnlock?: { referrerUserId: string } | null
  }
  try {
    result = (await client.mutation(api.billing.applyBillingWebhook, {
      secret: mutationSecret,
      ...mutationPayload,
    })) as {
      duplicate?: boolean
      stale?: boolean
      referralUnlock?: { referrerUserId: string } | null
    }
  } catch (error) {
    logger.error('applyBillingWebhook mutation failed', {
      provider,
      eventType,
      userId: mutationPayload.userId,
      error: error instanceof Error ? error.message : String(error),
    })
    alertWebhookFailure(
      {
        provider,
        eventType,
        statusCode: 502,
        reason: 'Convex applyBillingWebhook mutation failed.',
        error,
      },
      env,
    )
    return json({ error: 'Webhook processing failed.' }, { status: 502 })
  }

  logger.info('billing webhook processed', {
    provider,
    eventType,
    userId: mutationPayload.userId,
    referralUnlock: result?.referralUnlock !== undefined,
  })

  // A redelivered Whop event (same webhook-id) changed nothing, so it must not
  // trigger a second discount reconcile or payment notification. Razorpay and
  // Stripe keep their existing behaviour.
  if (provider === 'whop' && result?.duplicate === true) {
    return json({ received: true, duplicate: true })
  }
  // A Whop reactivation for a period already deactivated was recorded but not
  // applied (isStaleWhopReactivation): no payment happened, so the same rule.
  if (provider === 'whop' && result?.stale === true) {
    return json({ received: true, stale: true })
  }

  // Apply the lifetime referral discount to anyone whose eligibility may have
  // changed: the referrer who just hit the threshold, and the payer themselves
  // (they may be an already-unlocked referrer who just (re)subscribed). Both are
  // best-effort and never block the webhook response.
  const usersToReconcile = new Set<string>([mutationPayload.userId])
  if (result?.referralUnlock?.referrerUserId) {
    usersToReconcile.add(result.referralUnlock.referrerUserId)
  }
  await Promise.all(
    [...usersToReconcile].map((userId) =>
      applyDiscount(env, userId).catch(() => ({
        applied: false,
        reason: 'unhandled',
      })),
    ),
  )

  if (!args.notifyPayment) return json({ received: true })

  // Best-effort Slack notification — never blocks the webhook response.
  const subscriptionPayload =
    'subscription' in mutationPayload ? mutationPayload.subscription : null
  const creditsPayload =
    'credits' in mutationPayload ? mutationPayload.credits : undefined
  const paymentType: 'subscription' | 'credit_pack' = subscriptionPayload
    ? 'subscription'
    : 'credit_pack'

  await notifyPaymentDone(client, env, args.mutationSecret, {
    provider: mutationPayload.provider,
    userId: mutationPayload.userId,
    type: paymentType,
    planId: subscriptionPayload?.planId,
    credits: creditsPayload,
  })

  return json({ received: true })
}

/**
 * Whop branch (Standard Webhooks). Entitlement goes through the same
 * `applyBillingWebhook` mutation as Razorpay and Stripe, with `webhook-id` as
 * the idempotency key in `webhookEvents`.
 *
 * Every verified event that is not applied is still acknowledged with 2xx:
 * Whop retries non-2xx for ~71 h and then disables the endpoint, so a
 * permanent "no" must not look like a failure.
 */
async function createWhopWebhookResponse(
  request: Request,
  rawBody: string,
  env: BillingWebhookEnv,
  clientOverride: WebhookConvexClient | undefined,
  applyDiscount: ApplyReferralDiscount,
): Promise<Response> {
  const provider = 'whop' as const
  const webhookSecret = env.WHOP_WEBHOOK_SECRET?.trim()
  const mutationSecret = env.BILLING_WEBHOOK_MUTATION_SECRET
  const missingKeys = [
    ...(webhookSecret ? [] : ['WHOP_WEBHOOK_SECRET']),
    ...(env.WHOP_COMPANY_ID?.trim() ? [] : ['WHOP_COMPANY_ID']),
    ...(env.WHOP_PRO_PRODUCT_ID?.trim() ? [] : ['WHOP_PRO_PRODUCT_ID']),
    ...(mutationSecret ? [] : ['BILLING_WEBHOOK_MUTATION_SECRET']),
  ]
  if (!webhookSecret || !mutationSecret || missingKeys.length > 0) {
    alertWebhookFailure(
      {
        provider,
        statusCode: 503,
        reason: `Webhook endpoint is not configured — missing ${missingKeys.join(', ')}.`,
      },
      env,
    )
    return json({ error: 'whop webhook is not configured.' }, { status: 503 })
  }

  const webhookId = (request.headers.get('webhook-id') ?? '').trim()
  const signature = await verifyWhopSignature({
    rawBody,
    webhookId,
    webhookTimestamp: request.headers.get('webhook-timestamp') ?? '',
    webhookSignature: request.headers.get('webhook-signature') ?? '',
    secret: webhookSecret,
  })
  if (!signature.valid) {
    logger.warn('invalid webhook signature', {
      provider,
      reason: signature.reason,
    })
    return json({ error: 'Invalid webhook signature.' }, { status: 400 })
  }

  let event: unknown
  try {
    event = JSON.parse(rawBody)
  } catch {
    logger.warn('invalid webhook body (unparseable JSON)', { provider })
    return json({ error: 'Invalid webhook body.' }, { status: 400 })
  }

  const decision = decideWhopWebhook(event, webhookId, env)
  const eventType = decision.eventType
  logger.info('webhook received', { provider, eventType, webhookId })

  if (decision.kind === 'ignore') {
    logger.info('webhook event ignored (no mutation payload)', {
      provider,
      eventType,
      reason: decision.reason,
    })
    return json({ received: true, ignored: true, reason: decision.reason })
  }

  if (decision.kind === 'log_only') {
    // Payments, disputes and not-yet-succeeded refunds never change
    // entitlement here: the membership events decide access.
    logger.warn(
      'whop payment, refund or dispute received; access follows membership',
      {
        provider,
        eventType,
        webhookId,
        membershipId: decision.membershipId,
        paymentId: decision.paymentId,
      },
    )
    if (eventType === 'payment.succeeded') {
      const payment = whopProPayment(event, env)
      if (payment !== null)
        await notifyPaymentDone(
          clientOverride ?? createRuntimeConvexHttpClient(),
          env,
          mutationSecret,
          { provider, type: 'subscription', ...payment },
        )
    }
    if (eventType.startsWith('dispute.')) {
      // Whop decides disputes, but a lost dispute has not been observed to
      // end the membership (a refund does not), so a human must act.
      const dispute = asRecord(asRecord(event)?.data)
      alertWebhookFailure(
        {
          provider,
          eventType,
          statusCode: 200,
          reason: `Whop dispute ${String(dispute?.id ?? '')} (status ${String(dispute?.status ?? 'unknown')}) on payment ${decision.paymentId ?? 'unknown'}, membership ${decision.membershipId ?? 'unknown'}. Respond in Whop's Resolution Center; if it is lost, cancel the membership in Whop, which removes Pro.`,
        },
        env,
      )
    }
    return json({ received: true, logged: true })
  }

  if (decision.kind === 'manual_review') {
    // A purchase that did not start from the in-app checkout (for example a
    // direct buy from the Whop Discover listing). Never granted.
    logger.error('whop membership without metadata.shipfastUserId', {
      provider,
      eventType,
      webhookId,
      reason: decision.reason,
      membershipId: decision.membershipId,
      whopUserId: decision.whopUserId,
      action: 'manual_review',
    })
    // A paying buyer with no Ship Fast account link (bought on whop.com, not
    // through the in-app checkout). Not retryable, so 2xx — but a human must
    // grant or refund it, so it is alerted, not only logged.
    alertWebhookFailure(
      {
        provider,
        eventType,
        statusCode: 200,
        reason: eventType.startsWith('refund.')
          ? `Whop refund on membership ${decision.membershipId ?? 'unknown'} with no metadata.shipfastUserId (bought outside the in-app checkout). Cancel its renewal on Whop manually.`
          : `Whop membership ${decision.membershipId ?? 'unknown'} has no metadata.shipfastUserId (bought outside the in-app checkout). Not granted: grant Pro manually or refund it.`,
      },
      env,
    )
    return json({ received: true, rejected: true, reason: decision.reason })
  }

  if (decision.kind === 'partial_refund') {
    alertWebhookFailure(
      {
        provider,
        eventType,
        statusCode: 200,
        reason: `Partial Whop refund ${decision.refundId ?? ''} (${decision.refundedAmount ?? '?'} of ${decision.paymentTotal ?? '?'}) on membership ${decision.membershipId ?? 'unknown'}. Pro left unchanged: decide manually.`,
      },
      env,
    )
    return json({ received: true, logged: true, reason: 'partial_refund' })
  }

  let mutation: WhopBillingMutation
  if (decision.kind === 'refund_revoke') {
    // Whop keeps a refunded membership active (and renewing), so end it there
    // first; only then revoke here. A failure is retried by Whop.
    const cancelled = await cancelWhopMembership(env, decision.membershipId)
    if (cancelled === 'refused') {
      // Permanent: acknowledge so Whop does not disable the endpoint, and
      // leave Pro as is (revoking while Whop keeps billing would be worse).
      alertWebhookFailure(
        {
          provider,
          eventType,
          statusCode: 200,
          reason: `Full refund ${decision.refundId ?? ''}: Whop refused to cancel membership ${decision.membershipId} (check the API key's member scopes). Cancel it in Whop by hand; that removes Pro.`,
        },
        env,
      )
      return json({ received: true, logged: true, reason: 'cancel_refused' })
    }
    if (cancelled === 'retry') {
      alertWebhookFailure(
        {
          provider,
          eventType,
          statusCode: 503,
          reason: `Full refund ${decision.refundId ?? ''}: could not cancel Whop membership ${decision.membershipId}. Pro not revoked and renewal not stopped yet.`,
        },
        env,
      )
      return json({ error: 'Whop membership cancel failed.' }, { status: 503 })
    }
    logger.info('whop full refund: membership cancelled', {
      provider,
      eventType,
      webhookId,
      membershipId: decision.membershipId,
      refundId: decision.refundId,
      paymentId: decision.paymentId,
    })
    mutation = decision.mutation
  } else {
    mutation = decision.mutation
    if (decision.kind === 'needs_membership_refetch') {
      // The event carried no period end; take the membership's current
      // status and period end from Whop. If Whop cannot be read, fail the
      // delivery so Whop retries — a 2xx here used to drop a paid activation.
      const snapshot = await fetchWhopMembershipSnapshot(
        env,
        decision.membershipId,
      )
      if (snapshot === null) {
        alertWebhookFailure(
          {
            provider,
            eventType,
            statusCode: 503,
            reason: `Membership ${decision.membershipId} event had no period end and GET /memberships failed; entitlement unchanged until Whop retries.`,
          },
          env,
        )
        return json(
          { error: 'Whop membership could not be read.' },
          { status: 503 },
        )
      }
      mutation = {
        ...mutation,
        subscription: { ...mutation.subscription, ...snapshot },
      }
    }
  }

  const client = clientOverride ?? createRuntimeConvexHttpClient()
  logger.info('processing billing webhook', {
    provider,
    eventType,
    userId: mutation.userId,
    hasSubscription: true,
    status: mutation.subscription.status,
  })
  return await applyBillingMutationAndNotify({
    client,
    env,
    applyDiscount,
    eventType,
    mutationPayload: mutation,
    mutationSecret,
    // Whop's payment message comes from `payment.succeeded` (log_only above).
    notifyPayment: false,
  })
}
