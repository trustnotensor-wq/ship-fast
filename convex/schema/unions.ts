import { v } from 'convex/values'

export const generationStatus = v.union(
  v.literal('created'),
  v.literal('queued'),
  v.literal('validating'),
  v.literal('streaming'),
  v.literal('homepage_ready'),
  v.literal('site_spec_ready'),
  v.literal('preview_ready'),
  v.literal('failed'),
)

export const taskStatus = v.union(
  v.literal('pending'),
  v.literal('running'),
  v.literal('succeeded'),
  v.literal('failed'),
)

export const aiEditReservationStatus = v.union(
  v.literal('active'),
  v.literal('settled'),
)

export const exportTarget = v.union(
  v.literal('html'),
  v.literal('react'),
  v.literal('next'),
  v.literal('lakebed'),
  v.literal('convex'),
)

export const exportArtifactStatus = v.union(
  v.literal('queued'),
  v.literal('building'),
  v.literal('ready'),
  v.literal('failed'),
)

export const provider = v.union(
  v.literal('stripe'),
  v.literal('razorpay'),
  v.literal('github'),
  v.literal('whop'),
)

export const acquisitionSource = v.union(
  v.literal('native_referral'),
  v.literal('dub_partner'),
  v.literal('whop_affiliate'),
)

export const dubOutboxStatus = v.union(
  v.literal('pending'),
  v.literal('processing'),
  v.literal('completed'),
  v.literal('dead_letter'),
)

export const deadLetterStatus = v.union(
  v.literal('open'),
  v.literal('resolved'),
)

export const deadLetterClassification = v.union(
  v.literal('transient_exhausted'),
  v.literal('permanent'),
  v.literal('malformed'),
  v.literal('cancelled'),
  v.literal('quota'),
  v.literal('unknown'),
)

export const deadLetterResolution = v.union(
  v.literal('replayed'),
  v.literal('discarded'),
  v.literal('fixed'),
)

export const accountDeletionOutboxStatus = v.union(
  v.literal('pending'),
  v.literal('completed'),
  v.literal('failed'),
)

export const dubOutboxBase = {
  userId: v.string(),
  idempotencyKey: v.string(),
  status: dubOutboxStatus,
  attemptCount: v.number(),
  nextAttemptAt: v.number(),
  leaseExpiresAt: v.optional(v.number()),
  lastError: v.optional(v.string()),
  completedAt: v.optional(v.number()),
  invoiceId: v.optional(v.string()),
  createdAt: v.number(),
  updatedAt: v.number(),
}

export const integrationStatus = v.union(
  v.literal('not_configured'),
  v.literal('idle'),
  v.literal('provisioning'),
  v.literal('ready'),
  v.literal('failed'),
)

export const commerceTenantStatus = v.union(
  v.literal('not_enabled'),
  v.literal('provisioning'),
  v.literal('syncing_products'),
  v.literal('ready'),
  v.literal('degraded'),
  v.literal('failed'),
)

export const commerceTenantSyncStatus = v.union(
  v.literal('idle'),
  v.literal('pulling_updates'),
  v.literal('ready'),
  v.literal('failed'),
)

// Every new flag is 'semantic'. 'deterministic' stays in the union because
// rows written by the retired rule engine are still stored, and narrowing this
// would invalidate them.
export const moderationDecisionSource = v.union(
  v.literal('deterministic'),
  v.literal('semantic'),
)

export const moderationCategory = v.union(
  v.literal('sexual_minors'),
  v.literal('explicit_sexual_content'),
  v.literal('non_consensual_exploitative'),
  v.literal('hate_extremism'),
  v.literal('graphic_violence'),
  v.literal('self_harm'),
  v.literal('fraud_malware'),
  v.literal('illegal_dangerous_activity'),
  v.literal('prompt_injection'),
  v.literal('code_injection'),
  v.literal('other_policy_violation'),
)

export const moderationSurface = v.union(
  v.literal('session_create'),
  v.literal('design_reference_notes'),
  v.literal('clone_brief'),
  v.literal('clone_regeneration'),
  v.literal('section_edit'),
  v.literal('rewrite_instruction'),
  v.literal('rewrite_text'),
  v.literal('translation_source'),
  v.literal('custom_language'),
)

export const moderationField = v.union(
  v.literal('prompt'),
  v.literal('designReferenceNotes'),
  v.literal('designReferenceUrls'),
  v.literal('cloneUrl'),
  v.literal('cloneBrief'),
  v.literal('cloneRegeneration'),
  v.literal('sectionEdit'),
  v.literal('rewriteInstruction'),
  v.literal('rewriteText'),
  v.literal('translationSource'),
  v.literal('customLanguage'),
)

// One isolated Medusa stack per paid Clerk customer. Lifecycle:
// provisioning -> ready -> degraded -> suspending -> suspended -> resuming -> ready
// with failed/deleting/deleted as terminal states reachable from any point.
export const commerceInstanceStatus = v.union(
  v.literal('provisioning'),
  v.literal('ready'),
  v.literal('degraded'),
  v.literal('suspending'),
  v.literal('suspended'),
  v.literal('resuming'),
  v.literal('failed'),
  v.literal('deleting'),
  v.literal('deleted'),
)

export const commerceStoreSyncStatus = v.union(
  v.literal('idle'),
  v.literal('pulling_updates'),
  v.literal('ready'),
  v.literal('failed'),
)

export const commerceInstanceOperationKind = v.union(
  v.literal('provision_instance'),
  v.literal('create_store'),
  v.literal('suspend'),
  v.literal('resume'),
  v.literal('upgrade'),
  v.literal('delete'),
)

export const commerceInstanceOperationState = v.union(
  v.literal('started'),
  v.literal('succeeded'),
  v.literal('failed'),
  v.literal('unknown'),
)
