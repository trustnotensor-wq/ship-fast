import { defineTable } from 'convex/server'
import { v } from 'convex/values'
import { exportTarget } from './unions.ts'

export const githubTables = {
  githubConnections: defineTable({
    clerkTokenIdentifier: v.optional(v.string()),
    clerkUserId: v.optional(v.string()),
    anonymousClientIdHash: v.optional(v.string()),
    githubUserId: v.number(),
    githubLogin: v.string(),
    accessToken: v.string(),
    scopes: v.array(v.string()),
    connectedAt: v.number(),
    updatedAt: v.number(),
  })
    .index('by_clerkTokenIdentifier', ['clerkTokenIdentifier'])
    .index('by_anonymousClientIdHash', ['anonymousClientIdHash'])
    .index('by_githubUserId', ['githubUserId']),

  githubOAuthStates: defineTable({
    state: v.string(),
    clerkTokenIdentifier: v.optional(v.string()),
    clerkUserId: v.optional(v.string()),
    anonymousClientIdHash: v.optional(v.string()),
    sessionId: v.optional(v.string()),
    target: v.optional(exportTarget),
    returnTo: v.string(),
    createdAt: v.number(),
    expiresAt: v.number(),
  })
    .index('by_state', ['state'])
    .index('by_clerkTokenIdentifier', ['clerkTokenIdentifier'])
    .index('by_anonymousClientIdHash', ['anonymousClientIdHash']),

  deployments: defineTable({
    sessionId: v.id('sessions'),
    slug: v.string(),
    url: v.string(),
    status: v.union(
      v.literal('ready'),
      v.literal('failed'),
      v.literal('updating'),
    ),
    provider: v.optional(v.union(v.literal('ship-fast'), v.literal('lakebed'))),
    previewVersion: v.optional(v.number()),
    locale: v.optional(v.string()),
    pendingPreviewVersion: v.optional(v.number()),
    lakebedDeployId: v.optional(v.string()),
    lakebedClaimUrl: v.optional(v.string()),
    lakebedArtifactHash: v.optional(v.string()),
    lakebedClientBundleHash: v.optional(v.string()),
    lakebedClientBundleBytes: v.optional(v.number()),
    lakebedRequestBodyBytes: v.optional(v.number()),
    lakebedServerBundleBytes: v.optional(v.number()),
    lakebedSourceFileCount: v.optional(v.number()),
    lakebedExpiresAt: v.optional(v.string()),
    lakebedInspectPolicy: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
    errorMessage: v.optional(v.string()),
  })
    .index('by_sessionId', ['sessionId'])
    .index('by_slug', ['slug']),
}
