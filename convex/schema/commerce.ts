import { defineTable } from 'convex/server'
import { v } from 'convex/values'
import {
  commerceInstanceOperationKind,
  commerceInstanceOperationState,
  commerceInstanceStatus,
  commerceStoreSyncStatus,
  commerceTenantStatus,
  commerceTenantSyncStatus,
  integrationStatus,
} from './unions.ts'

export const commerceTables = {
  commerceConfigs: defineTable({
    sessionId: v.id('sessions'),
    status: integrationStatus,
    backendUrl: v.optional(v.string()),
    adminUrl: v.optional(v.string()),
    storefrontUrl: v.optional(v.string()),
    productCount: v.optional(v.number()),
    configJson: v.optional(v.string()),
    errorMessage: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index('by_sessionId', ['sessionId']),

  commerceOperations: defineTable({
    scope: v.union(v.literal('sessions'), v.literal('deployments')),
    tenant: v.string(),
    cartId: v.string(),
    kind: v.union(v.literal('payment-session'), v.literal('complete')),
    idempotencyKeyHash: v.string(),
    requestHash: v.string(),
    state: v.union(
      v.literal('started'),
      v.literal('succeeded'),
      v.literal('failed'),
      v.literal('unknown'),
    ),
    attempt: v.number(),
    retryable: v.optional(v.boolean()),
    failureCode: v.optional(v.string()),
    resultJson: v.optional(v.string()),
    startedAt: v.number(),
    updatedAt: v.number(),
    leaseExpiresAt: v.number(),
    retryAfterAt: v.optional(v.number()),
    expiresAt: v.number(),
  })
    .index('by_scope_and_tenant_and_cartId_and_kind_and_idempotencyKeyHash', [
      'scope',
      'tenant',
      'cartId',
      'kind',
      'idempotencyKeyHash',
    ])
    .index('by_expiresAt', ['expiresAt']),

  commerceTenants: defineTable({
    deploymentId: v.id('deployments'),
    sessionId: v.id('sessions'),
    deploymentSlug: v.string(),
    provider: v.string(),
    providerTenantId: v.optional(v.string()),
    status: commerceTenantStatus,
    syncStatus: commerceTenantSyncStatus,
    backendUrl: v.string(),
    adminUrl: v.string(),
    storefrontUrl: v.string(),
    publishableKey: v.optional(v.string()),
    databaseRef: v.optional(v.string()),
    secretRef: v.optional(v.string()),
    webhookSecretHash: v.optional(v.string()),
    productCount: v.optional(v.number()),
    lastPullAt: v.optional(v.number()),
    lastWebhookAt: v.optional(v.number()),
    lastHealthCheckAt: v.optional(v.number()),
    errorMessage: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_deploymentId', ['deploymentId'])
    .index('by_deploymentSlug', ['deploymentSlug'])
    .index('by_sessionId', ['sessionId']),

  // Customer-isolated commerce model (one Medusa stack per paid Clerk
  // customer, replacing the deployment-bound commerceTenants above for new
  // provisioning). See specs/architecture/customer-isolated-medusa-dokploy-swarm.md.
  commerceInstances: defineTable({
    ownerUserId: v.string(), // Clerk tokenIdentifier
    status: commerceInstanceStatus,
    provider: v.string(),
    providerReference: v.optional(v.string()),
    backendUrl: v.optional(v.string()),
    adminUrl: v.optional(v.string()),
    secretRef: v.optional(v.string()),
    // Mirrors the owning subscription's currentPeriodEnd so scheduled
    // lifecycle jobs can decide when to suspend without re-joining billing.
    entitlementExpiry: v.optional(v.number()),
    suspendedAt: v.optional(v.number()),
    deletedAt: v.optional(v.number()),
    errorMessage: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_ownerUserId', ['ownerUserId'])
    .index('by_providerReference', ['providerReference'])
    .index('by_status_and_entitlementExpiry', ['status', 'entitlementExpiry']),

  commerceStores: defineTable({
    commerceInstanceId: v.id('commerceInstances'),
    sessionId: v.id('sessions'),
    deploymentId: v.optional(v.id('deployments')),
    status: commerceTenantStatus,
    syncStatus: commerceStoreSyncStatus,
    providerStoreId: v.optional(v.string()),
    salesChannelId: v.optional(v.string()),
    publishableKey: v.optional(v.string()),
    storefrontUrl: v.optional(v.string()),
    productCount: v.optional(v.number()),
    lastPullAt: v.optional(v.number()),
    lastWebhookAt: v.optional(v.number()),
    errorMessage: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_sessionId', ['sessionId'])
    .index('by_deploymentId', ['deploymentId'])
    .index('by_commerceInstanceId', ['commerceInstanceId'])
    .index('by_providerStoreId', ['providerStoreId']),

  commerceInstanceOperations: defineTable({
    commerceInstanceId: v.id('commerceInstances'),
    commerceStoreId: v.optional(v.id('commerceStores')),
    kind: commerceInstanceOperationKind,
    idempotencyKey: v.string(),
    requestHash: v.string(),
    state: commerceInstanceOperationState,
    attempt: v.number(),
    retryable: v.optional(v.boolean()),
    failureCode: v.optional(v.string()),
    resultJson: v.optional(v.string()),
    startedAt: v.number(),
    updatedAt: v.number(),
    leaseExpiresAt: v.number(),
    retryAfterAt: v.optional(v.number()),
    expiresAt: v.number(),
  })
    .index('by_commerceInstanceId_and_kind_and_idempotencyKey', [
      'commerceInstanceId',
      'kind',
      'idempotencyKey',
    ])
    .index('by_expiresAt', ['expiresAt']),
}
