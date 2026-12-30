import { defineApp } from 'convex/server'
import { v } from 'convex/values'
import debouncer from '@ikhrustalev/convex-debouncer/convex.config.js'

const app = defineApp({
  env: {
    BILLING_WEBHOOK_MUTATION_SECRET: v.optional(v.string()),
    CONTENT_MODERATION_FINGERPRINT_SECRET: v.optional(v.string()),
    CONTENT_MODERATION_MUTATION_SECRET: v.optional(v.string()),
    // Server-only write gates. Every one of these must be declared here or it
    // resolves to `undefined` on the deployment and the mutation it guards
    // fails closed — for SHARE_BONUS_MUTATION_SECRET that means *all*
    // anonymous generation stops (CLIENT_IP_REQUIRED).
    GALLERY_PREVIEW_MUTATION_SECRET: v.optional(v.string()),
    LINKFORTY_WEBHOOK_MUTATION_SECRET: v.optional(v.string()),
    SHARE_BONUS_MUTATION_SECRET: v.optional(v.string()),
    DUB_API_KEY: v.optional(v.string()),
    DUB_PARTNERS_ENABLED: v.optional(v.string()),
    DUB_PARTNER_GROUP_ID: v.optional(v.string()),
    // Base URL of the Dub API. Unset → Dub SaaS (api.dub.co); set to the
    // self-hosted instance (e.g. https://api.ship-fast.ai) to deliver there.
    DUB_API_URL: v.optional(v.string()),
    // Dev-only: enables the devResetAnonQuota mutation used by the "Reset
    // journey" button. MUST only be set to "true" on the dev Convex
    // deployment — never prod or staging.
    DEV_QUOTA_RESET_ENABLED: v.optional(v.string()),
    // Borrowed Metricool chain (convex/metricoolAuth.ts). Set both on dev
    // only, pointing at staging: dev then asks staging's single writer for
    // access tokens and never needs its own OAuth consent. Unset → this
    // deployment owns its own chain (staging, prod).
    METRICOOL_UPSTREAM_CONVEX_URL: v.optional(v.string()),
    METRICOOL_UPSTREAM_SECRET: v.optional(v.string()),
  },
})

app.use(debouncer)

export default app
