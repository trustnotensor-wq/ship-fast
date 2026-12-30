import { defineTable } from 'convex/server'
import { v } from 'convex/values'
import {
  accountDeletionOutboxStatus,
  acquisitionSource,
  deadLetterClassification,
  deadLetterResolution,
  deadLetterStatus,
  dubOutboxBase,
  provider,
} from './unions.ts'

export const billingTables = {
  customerCredits: defineTable({
    userId: v.string(),
    remaining: v.number(),
    updatedAt: v.number(),
  }).index('by_userId', ['userId']),

  aiEditBudgets: defineTable({
    period: v.string(),
    spentUsd: v.number(),
    reservedUsd: v.number(),
    updatedAt: v.number(),
  }).index('by_period', ['period']),

  aiEditReservations: defineTable({
    sessionId: v.id('sessions'),
    principal: v.string(),
    period: v.string(),
    amountUsd: v.number(),
    status: v.union(v.literal('active'), v.literal('settled')),
    actualCostUsd: v.optional(v.number()),
    createdAt: v.number(),
    settledAt: v.optional(v.number()),
    // Recorded at settlement. A failed refinement does not use up a free
    // site's one AI refinement (`countRefinementsUsedOnSite`).
    succeeded: v.optional(v.boolean()),
  })
    .index('by_period_principal_status', ['period', 'principal', 'status'])
    .index('by_sessionId', ['sessionId']),

  creditLedger: defineTable({
    userId: v.string(),
    sessionId: v.optional(v.id('sessions')),
    amount: v.number(),
    balanceAfter: v.number(),
    reason: v.string(),
    createdAt: v.number(),
  })
    .index('by_userId', ['userId'])
    .index('by_userId_createdAt', ['userId', 'createdAt']),

  subscriptions: defineTable({
    userId: v.string(),
    provider,
    status: v.union(
      v.literal('active'),
      v.literal('trialing'),
      v.literal('authenticated'),
      v.literal('past_due'),
      v.literal('cancelled'),
      v.literal('pending'),
    ),
    planId: v.string(),
    providerSubscriptionId: v.optional(v.string()),
    providerCheckoutId: v.optional(v.string()),
    // Referral reward audit trail: when a referrer's lifetime discount has
    // been applied to this subscription at the payment provider.
    referralDiscountPercent: v.optional(v.number()),
    referralDiscountAppliedAt: v.optional(v.number()),
    referralDiscountProviderId: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
    canceledAt: v.optional(v.number()),
    // Paid-through timestamp (ms) normalized from Stripe current_period_end /
    // Razorpay current_end. Commerce entitlement is `now < currentPeriodEnd`,
    // independent of `status`, so a scheduled cancellation keeps access until
    // the period the customer already paid for actually ends.
    currentPeriodEnd: v.optional(v.number()),
    cancelAtPeriodEnd: v.optional(v.boolean()),
  })
    .index('by_userId', ['userId'])
    .index('by_userId_status', ['userId', 'status'])
    .index('by_providerSubscriptionId', ['providerSubscriptionId'])
    .index('by_provider_and_providerSubscriptionId', [
      'provider',
      'providerSubscriptionId',
    ]),

  webhookEvents: defineTable({
    provider,
    idempotencyKey: v.string(),
    processedAt: v.number(),
  }).index('by_provider_idempotencyKey', ['provider', 'idempotencyKey']),

  // ── Referral / sponsorship program ──────────────────────────────────────
  acquisitionAttributions: defineTable({
    userId: v.string(),
    source: acquisitionSource,
    sourceKey: v.string(),
    claimedAt: v.number(),
  }).index('by_userId', ['userId']),

  dubEventOutbox: defineTable(
    v.union(
      v.object({
        ...dubOutboxBase,
        kind: v.literal('lead'),
        clickId: v.string(),
        customerName: v.optional(v.string()),
        customerEmail: v.optional(v.string()),
        customerAvatar: v.optional(v.string()),
      }),
      v.object({
        ...dubOutboxBase,
        kind: v.literal('sale'),
        invoiceId: v.string(),
        amount: v.number(),
        currency: v.string(),
        provider: v.union(v.literal('razorpay'), v.literal('stripe')),
        providerSubscriptionId: v.string(),
        providerPaymentId: v.optional(v.string()),
        paymentProcessor: v.literal('custom'),
      }),
      v.object({
        ...dubOutboxBase,
        kind: v.literal('refund'),
        invoiceId: v.string(),
        refundId: v.string(),
        amount: v.number(),
        remainingAmount: v.number(),
        currency: v.string(),
        provider: v.union(v.literal('razorpay'), v.literal('stripe')),
        providerPaymentId: v.optional(v.string()),
      }),
    ),
  )
    .index('by_idempotencyKey', ['idempotencyKey'])
    .index('by_status_and_nextAttemptAt', ['status', 'nextAttemptAt'])
    .index('by_kind_and_invoiceId', ['kind', 'invoiceId'])
    .index('by_userId', ['userId']),

  // Terminal failures from retried internal work. Payloads remain serialized so
  // producers can evolve independently without widening this shared table —
  // but they are stored **redacted**: an entry outlives the failure by weeks
  // and is read by operators, so it keeps identifiers and drops the customer's
  // content. `payloadFingerprint` digests the original, which is what makes a
  // poison message recognisable without retaining the message.
  deadLetterQueue: defineTable({
    source: v.string(),
    dedupeKey: v.string(),
    payloadJson: v.string(),
    attemptCount: v.number(),
    error: v.string(),
    failedAt: v.number(),
    status: deadLetterStatus,
    resolvedAt: v.optional(v.number()),
    updatedAt: v.number(),
    // Optional so rows written before this existed remain valid.
    classification: v.optional(deadLetterClassification),
    operation: v.optional(v.string()),
    correlationId: v.optional(v.string()),
    payloadFingerprint: v.optional(v.string()),
    replayCount: v.optional(v.number()),
    lastReplayedAt: v.optional(v.number()),
    resolution: v.optional(deadLetterResolution),
    resolvedBy: v.optional(v.string()),
  })
    .index('by_source_and_dedupeKey', ['source', 'dedupeKey'])
    .index('by_status_and_failedAt', ['status', 'failedAt'])
    .index('by_status_and_fingerprint', ['status', 'payloadFingerprint']),

  // External processors consume these deletion requests after the local
  // account transaction commits. Keeping an outbox makes erasure requests
  // durable and retryable without performing destructive network calls from a
  // user-facing mutation (or from development/test environments).
  accountDeletionOutbox: defineTable({
    kind: v.union(
      v.literal('medusa_tenant'),
      v.literal('lakebed_deployment'),
      v.literal('github_repository'),
    ),
    resourceId: v.string(),
    dedupeKey: v.string(),
    userTombstone: v.string(),
    status: accountDeletionOutboxStatus,
    attemptCount: v.number(),
    lastError: v.optional(v.string()),
    completedAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_dedupeKey', ['dedupeKey'])
    .index('by_status_and_createdAt', ['status', 'createdAt']),

  // Each user owns one stable referral code. Sharing /?ref=CODE attributes new
  // signups to the owner. When LinkForty is enabled, the code also exists as a
  // short link on links.ship-fast.ai/CODE → ship-fast.ai/?ref=CODE, and
  // linkfortyLinkId / linkfortyShortUrl are populated by a scheduled action.
  referralCodes: defineTable({
    userId: v.string(),
    code: v.string(),
    createdAt: v.number(),
    linkfortyLinkId: v.optional(v.string()),
    linkfortyShortUrl: v.optional(v.string()),
  })
    .index('by_userId', ['userId'])
    .index('by_code', ['code']),

  // One row per referred user. status transitions:
  //   pending      → signed up via a ref link, not yet a paying customer
  //   qualified    → referred user paid
  //   disqualified → legacy: referred user used a disposable email (Clerk now
  //                  blocks disposable emails at sign-up, so this status is no
  //                  longer set for new referrals; kept for backward compat)
  referrals: defineTable({
    referrerUserId: v.string(),
    referredUserId: v.string(),
    code: v.string(),
    referredEmail: v.optional(v.string()),
    emailDisposable: v.optional(v.boolean()),
    emailSource: v.optional(v.string()),
    status: v.union(
      v.literal('pending'),
      v.literal('qualified'),
      v.literal('disqualified'),
    ),
    paidAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_referrer', ['referrerUserId'])
    .index('by_referrer_status', ['referrerUserId', 'status'])
    .index('by_referred', ['referredUserId']),

  // The unlocked reward state for a referrer. Once `unlocked` flips true (2
  // qualified referrals) it is PERMANENT — referred-user churn never revokes it.
  // The discount only stops applying if the referrer cancels their own sub.
  referralRewards: defineTable({
    userId: v.string(),
    unlocked: v.boolean(),
    unlockedAt: v.optional(v.number()),
    qualifiedCount: v.number(),
    discountPercent: v.number(),
    // Set once we have attached the provider coupon to the referrer's live sub.
    discountAppliedAt: v.optional(v.number()),
    discountProvider: v.optional(provider),
    discountProviderId: v.optional(v.string()),
    discountSubscriptionId: v.optional(v.string()),
    updatedAt: v.number(),
  }).index('by_userId', ['userId']),

  // LinkForty click events — delivered via webhook from the self-hosted
  // LinkForty instance when a referral short link (links.ship-fast.ai/CODE)
  // is clicked. One row per click, keyed by the LinkForty click event ID for
  // idempotency. Bot clicks are stored with isBot=true so analytics can
  // filter them. The shortCode joins to referralCodes.code for dashboard
  // analytics.
  linkfortyClickEvents: defineTable({
    clickId: v.string(),
    shortCode: v.string(),
    linkId: v.string(),
    clickedAt: v.number(),
    deviceType: v.optional(v.string()),
    platform: v.optional(v.string()),
    countryCode: v.optional(v.string()),
    countryName: v.optional(v.string()),
    city: v.optional(v.string()),
    isBot: v.boolean(),
    botReason: v.optional(v.string()),
    utmSource: v.optional(v.string()),
    utmMedium: v.optional(v.string()),
    utmCampaign: v.optional(v.string()),
    referrer: v.optional(v.string()),
  })
    .index('by_clickId', ['clickId'])
    .index('by_shortCode', ['shortCode'])
    .index('by_shortCode_clickedAt', ['shortCode', 'clickedAt']),

  shareBonuses: defineTable({
    clientIpHash: v.string(),
    date: v.string(),
    createdAt: v.number(),
    // Which social platform the user shared on (whatsapp, facebook, x,
    // telegram, linkedin, native). Optional for backward compat with rows
    // created before this field existed.
    platform: v.optional(v.string()),
  }).index('by_clientIpHash_date', ['clientIpHash', 'date']),
}
