import { defineTable } from 'convex/server'
import { v } from 'convex/values'

export const adminTables = {
  // Provenance + idempotency key for showcase sessions copied in from another
  // deployment (convex/showcaseTransfer.ts). One row per source session: a
  // re-run refreshes the same target session instead of duplicating it, and
  // `storageIds` lists every blob the import uploaded so a refresh or removal
  // deletes exactly those.
  showcaseImports: defineTable({
    sourceDeployment: v.string(),
    sourceSessionId: v.string(),
    targetSessionId: v.id('sessions'),
    storageIds: v.array(v.id('_storage')),
    importedAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_source', ['sourceDeployment', 'sourceSessionId'])
    .index('by_targetSessionId', ['targetSessionId']),

  // Singleton operational switches. `maintenance` is intentionally public to
  // read: clients need the state before rendering any product surface. Writes
  // are admin-only in convex/maintenance.ts.
  appSettings: defineTable({
    key: v.string(),
    enabled: v.boolean(),
    updatedAt: v.number(),
  }).index('by_key', ['key']),

  // Per-user (or per-IP for anonymous) dismissal of UI banners/promos.
  // `bannerKey` identifies which surface was dismissed (e.g.
  // 'share-bonus-panel'). For authenticated users `userId` is set; for
  // anonymous users `clientIpHash` is set. Either one is enough to look up
  // whether a banner should stay hidden.
  dismissedBanners: defineTable({
    bannerKey: v.string(),
    userId: v.optional(v.string()),
    clientIpHash: v.optional(v.string()),
    dismissedAt: v.number(),
  })
    .index('by_bannerKey_userId', ['bannerKey', 'userId'])
    .index('by_bannerKey_clientIpHash', ['bannerKey', 'clientIpHash']),

  /**
   * Fraud cases awaiting a human decision.
   *
   * A signal is evidence, not a verdict — every one of them fires on legitimate
   * customers — so a case records what was observed and who decided what, and
   * nothing here bans or revokes on its own. It stores counts and categories
   * only: a reviewer needs to know that six accounts share a network, not which
   * network.
   */
  fraudReviews: defineTable({
    subjectUserId: v.string(),
    signalsJson: v.string(),
    weight: v.number(),
    status: v.union(
      v.literal('open'),
      v.literal('assigned'),
      v.literal('resolved'),
    ),
    openedAt: v.number(),
    assignedTo: v.optional(v.string()),
    assignedAt: v.optional(v.number()),
    decision: v.optional(
      v.union(
        v.literal('cleared'),
        v.literal('restricted'),
        v.literal('escalated'),
      ),
    ),
    reason: v.optional(v.string()),
    decidedBy: v.optional(v.string()),
    decidedAt: v.optional(v.number()),
    updatedAt: v.number(),
  })
    .index('by_status_openedAt', ['status', 'openedAt'])
    .index('by_subjectUserId', ['subjectUserId']),

  /**
   * Every privileged access a super-admin makes to a resource they do not own.
   *
   * `actorSubject` is the Clerk-signed subject, never an email or a URL — the
   * link a Slack message carries confers no authority by itself, it only tells
   * us which resource the operator opened and under which notification.
   * `correlationId` is the opaque, non-secret notification ID minted when the
   * Slack message was built, so an audit row can be tied back to the alert that
   * prompted it.
   */
  adminAuditEvents: defineTable({
    actorSubject: v.string(),
    actorEmail: v.optional(v.string()),
    actorRole: v.string(),
    action: v.string(),
    resourceType: v.string(),
    resourceId: v.string(),
    source: v.union(
      v.literal('slack'),
      v.literal('app'),
      v.literal('api'),
      v.literal('unknown'),
    ),
    correlationId: v.optional(v.string()),
    createdAt: v.number(),
  })
    .index('by_createdAt', ['createdAt'])
    .index('by_actorSubject_createdAt', ['actorSubject', 'createdAt'])
    .index('by_resource_createdAt', ['resourceType', 'resourceId', 'createdAt'])
    .index('by_correlationId', ['correlationId']),

  /**
   * Runtime IP blocklist. Populated by the `blockIp` mutation (called from
   * the `scripts/block-ip.mjs` CLI / LLM tool) and read by the Nitro
   * `ip-block` middleware on every request. Blocking takes effect without a
   * redeploy because the middleware reads this table at runtime from Convex.
   */
  blockedIps: defineTable({
    ip: v.string(),
    reason: v.string(),
    blockedAt: v.number(),
    blockedBy: v.string(),
  }).index('by_ip', ['ip']),

  // Single-row version marker for the blocklist, bumped by blockIp/unblockIp.
  // The ip-block middleware polls this one ~50B doc on its refresh tick and
  // only re-reads the blockedIps table when the version changed — previously
  // it collected the whole table every BLOCKLIST_REFRESH_MS per server.
  blockedIpsMeta: defineTable({
    key: v.string(),
    version: v.number(),
    updatedAt: v.number(),
  }).index('by_key', ['key']),

  /**
   * Durable marker for the signup notification. `claimAnonymousSessionsByIp`
   * inserts a row here atomically with session claiming so concurrent claims
   * for the same user conflict/retry instead of both notifying, and so users
   * with no anonymous sessions still get notified once.
   */
  userRegistrationNotifications: defineTable({
    userId: v.string(),
    createdAt: v.number(),
  }).index('by_userId', ['userId']),

  /**
   * Generic key-value data store for generated apps.
   * Each generated app can store arbitrary JSON data keyed by (sessionId, key).
   * This enables generated HTML apps to persist data (todos, inventory,
   * notes, etc.) via the /api/convex-proxy route.
   */
  generatedAppData: defineTable({
    sessionId: v.string(),
    namespace: v.string(),
    key: v.string(),
    value: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_session_namespace_key', ['sessionId', 'namespace', 'key'])
    .index('by_session_namespace', ['sessionId', 'namespace']),

  /**
   * Proof events for the Value-First Conversion Journey.
   *
   * Each row records one successful, idempotent value event (Proof 1 generation
   * or Proof 2 refinement). Failed work consumes no proof action — the actionId
   * is stable so retries within the same action do not double-count.
   *
   * The owner identity is the union of userId (when signed in) and
   * anonymousClientIdHash (when anonymous), mirroring the session ownership
   * model. When an anonymous user claims their sessions, their proof events
   * are transferred by matching on anonymousClientIdHash.
   */
  proofEvents: defineTable({
    actionId: v.string(),
    actionClass: v.union(v.literal('proof-1'), v.literal('proof-2')),
    sessionId: v.id('sessions'),
    userId: v.optional(v.string()),
    anonymousClientIdHash: v.optional(v.string()),
    clientIpHash: v.optional(v.string()),
    succeeded: v.boolean(),
    createdAt: v.number(),
  })
    .index('by_actionId', ['actionId'])
    .index('by_userId_createdAt', ['userId', 'createdAt'])
    .index('by_anonymousClientIdHash_createdAt', [
      'anonymousClientIdHash',
      'createdAt',
    ])
    .index('by_clientIpHash_createdAt', ['clientIpHash', 'createdAt'])
    .index('by_sessionId', ['sessionId']),

  /**
   * Funnel events for the Value-First Conversion Journey.
   *
   * Every journey transition emits an event. Server-confirmed events
   * (generation completion, claim, checkout, payment, refund, cancellation)
   * are authoritative; client events cover impressions and interactions.
   *
   * No raw prompts, secrets, or unnecessary personal data are stored.
   */
  conversionFunnelEvents: defineTable({
    journeyVersion: v.number(),
    eventStage: v.union(
      v.literal('landing'),
      v.literal('prompt_submitted'),
      v.literal('proof_1_complete'),
      v.literal('preview_interaction'),
      v.literal('proof_2_submitted'),
      v.literal('proof_2_complete'),
      v.literal('value_receipt_impression'),
      v.literal('claim_start'),
      v.literal('account_complete'),
      v.literal('checkout_start'),
      v.literal('paid_entitlement'),
      v.literal('first_launch_action'),
      v.literal('site_published'),
      v.literal('subscription_retained_30d'),
      v.literal('subscription_retained_60d'),
    ),
    experimentArm: v.optional(v.string()),
    userId: v.optional(v.string()),
    anonymousClientIdHash: v.optional(v.string()),
    clientIpHash: v.optional(v.string()),
    sessionId: v.optional(v.id('sessions')),
    siteKind: v.optional(v.string()),
    acquisitionSource: v.optional(v.string()),
    evidenceClass: v.union(v.literal('server'), v.literal('client')),
    createdAt: v.number(),
  })
    .index('by_userId_createdAt', ['userId', 'createdAt'])
    .index('by_anonymousClientIdHash_createdAt', [
      'anonymousClientIdHash',
      'createdAt',
    ])
    .index('by_clientIpHash_createdAt', ['clientIpHash', 'createdAt'])
    .index('by_eventStage_createdAt', ['eventStage', 'createdAt'])
    .index('by_sessionId', ['sessionId']),

  featureFlags: defineTable({
    key: v.string(),
    value: v.any(),
    updatedAt: v.number(),
    // Free-text provenance so a surprising production value is traceable.
    updatedBy: v.optional(v.string()),
    note: v.optional(v.string()),
  }).index('by_key', ['key']),

  // Version history for feature flags. Every setFlag mutation writes the
  // previous value here before upserting the new one, so any flag —
  // especially the generation prompt — has a full audit trail and can be
  // reverted to any prior version.
  featureFlagHistory: defineTable({
    key: v.string(),
    value: v.any(),
    updatedAt: v.number(),
    updatedBy: v.optional(v.string()),
    note: v.optional(v.string()),
  })
    .index('by_key_updatedAt', ['key', 'updatedAt'])
    .index('by_updatedAt', ['updatedAt']),
}
