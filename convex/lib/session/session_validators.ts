import { v } from 'convex/values'

const moodboard = v.object({
  tone: v.optional(
    v.union(
      v.literal('calm-minimal'),
      v.literal('editorial'),
      v.literal('playful'),
      v.literal('bold'),
      v.literal('premium'),
    ),
  ),
  colorTreatment: v.optional(
    v.union(
      v.literal('neutral'),
      v.literal('warm'),
      v.literal('cool'),
      v.literal('muted'),
      v.literal('high-contrast'),
    ),
  ),
  typography: v.optional(
    v.union(
      v.literal('clean-sans'),
      v.literal('editorial-serif'),
      v.literal('expressive-display'),
      v.literal('technical-mono'),
      v.literal('mixed'),
    ),
  ),
  density: v.optional(
    v.union(v.literal('compact'), v.literal('balanced'), v.literal('airy')),
  ),
  imagery: v.optional(
    v.union(
      v.literal('photographic'),
      v.literal('illustrated'),
      v.literal('abstract-textural'),
      v.literal('product-interface'),
      v.literal('none'),
    ),
  ),
  direction: v.optional(v.string()),
})

export const exportTarget = v.union(
  v.literal('html'),
  v.literal('react'),
  v.literal('next'),
  v.literal('lakebed'),
  v.literal('convex'),
)

export const engineTaskStatus = v.union(
  v.literal('PENDING'),
  v.literal('IN_PROGRESS'),
  v.literal('DONE'),
  v.literal('FAILED'),
)

export const taskStatus = v.union(
  v.literal('pending'),
  v.literal('running'),
  v.literal('succeeded'),
  v.literal('failed'),
)

export const engineTask = v.object({
  id: v.string(),
  label: v.string(),
  status: engineTaskStatus,
  filename: v.optional(v.string()),
  files: v.optional(v.array(v.string())),
})

export const editType = v.union(
  v.literal('text'),
  v.literal('ai_rewrite'),
  v.literal('style'),
  v.literal('image'),
  v.literal('delete'),
)

export const medusaProduct = v.object({
  id: v.string(),
  title: v.string(),
  handle: v.string(),
  price: v.number(),
  description: v.optional(v.string()),
})

export const sessionIdArgs = {
  sessionId: v.id('sessions'),
}

export const lookupArgs = {
  lookup: v.string(),
}

export const sessionReadinessArgs = {
  lookup: v.optional(v.string()),
  sessionId: v.optional(v.string()),
}

export const clonePageLookupArgs = {
  lookup: v.string(),
  pathname: v.optional(v.string()),
}

export const generationViewArgs = {
  sessionId: v.optional(v.id('sessions')),
  lookup: v.optional(v.string()),
}

export const eventStreamArgs = {
  sessionId: v.optional(v.id('sessions')),
  lookup: v.optional(v.string()),
  since: v.optional(v.number()),
  limit: v.optional(v.number()),
  anonymousOwnerSecret: v.optional(v.string()),
}

export const recentPromptEditsArgs = {
  sessionId: v.id('sessions'),
  anonymousOwnerSecret: v.optional(v.string()),
  limit: v.optional(v.number()),
}

export const deleteMineArgs = {
  anonymousClientId: v.optional(v.string()),
  sessionId: v.optional(v.id('sessions')),
}

export const createGenerationSessionArgs = {
  prompt: v.string(),
  preferredLanguage: v.string(),
  preferredExportTarget: exportTarget,
  workspace: v.string(),
  anonymousOwnerSecret: v.optional(v.string()),
  anonymousClientId: v.optional(v.string()),
  clientIpHash: v.optional(v.string()),
  serverSecret: v.optional(v.string()),
  designReferenceUrls: v.optional(v.array(v.string())),
  designReferenceNotes: v.optional(v.string()),
  designReferenceUrl: v.optional(v.string()),
  moodboardExtractionStatus: v.optional(
    v.union(v.literal('ready'), v.literal('unavailable')),
  ),
  moodboard: v.optional(moodboard),
  cloneUrl: v.optional(v.string()),
  engineVersion: v.optional(v.string()),
  isDraft: v.optional(v.boolean()),
  /**
   * Optional visibility override (PRODUCT-SPEC.md item #5: Public/private
   * session toggle). When omitted, visibility is derived from subscription
   * status (pro = private, free = public). When `true`, the session is
   * private — the server rejects this for non-pro, non-admin callers. When
   * `false`, the session is public regardless of plan.
   */
  makePrivate: v.optional(v.boolean()),
  /** First-touch UTM attribution (e.g. social /go/<platform> links). */
  acquisitionUtm: v.optional(
    v.object({
      source: v.string(),
      medium: v.optional(v.string()),
      campaign: v.optional(v.string()),
    }),
  ),
}

export const ownedSessionArgs = {
  sessionId: v.id('sessions'),
  anonymousOwnerSecret: v.optional(v.string()),
}

export const persistSubpageArgs = {
  sessionId: v.id('sessions'),
  anonymousOwnerSecret: v.optional(v.string()),
  moduleKey: v.string(),
  source: v.string(),
}

export const getSubpageArgs = {
  sessionId: v.optional(v.id('sessions')),
  lookup: v.optional(v.string()),
  moduleKey: v.string(),
}

export const claimAnonymousArgs = {
  sessionId: v.id('sessions'),
  anonymousOwnerSecret: v.string(),
}

export const claimAnonymousByClientIdArgs = {
  anonymousClientId: v.string(),
  secret: v.optional(v.string()),
}

export const claimAnonymousByIpArgs = {
  clientIpHash: v.string(),
  anonymousClientId: v.optional(v.string()),
  secret: v.optional(v.string()),
}

export const publishPreviewArgs = {
  ...ownedSessionArgs,
  requestedSlug: v.optional(v.string()),
}

export const lakebedDeploymentSuccessArgs = {
  sessionId: v.id('sessions'),
  requestedSlug: v.optional(v.string()),
  previewVersion: v.number(),
  url: v.string(),
  deployId: v.string(),
  claimUrl: v.optional(v.string()),
  artifactHash: v.string(),
  clientBundleHash: v.string(),
  clientBundleBytes: v.number(),
  requestBodyBytes: v.number(),
  serverBundleBytes: v.number(),
  sourceFileCount: v.number(),
  expiresAt: v.optional(v.string()),
  inspectPolicy: v.optional(v.string()),
}

export const lakebedDeploymentFailureArgs = {
  sessionId: v.id('sessions'),
  requestedSlug: v.optional(v.string()),
  errorMessage: v.string(),
}

export const exportRecordArgs = {
  sessionId: v.id('sessions'),
  target: exportTarget,
}

export const ownedExportArgs = {
  ...ownedSessionArgs,
  target: exportTarget,
}

export const ownedExportLookupArgs = {
  lookup: v.string(),
  target: exportTarget,
  anonymousOwnerSecret: v.optional(v.string()),
}

export const githubExportRepositoryLookupArgs = {
  ...ownedExportLookupArgs,
  repoUrl: v.string(),
}

export const publishPreviewLookupArgs = {
  lookup: v.string(),
  anonymousOwnerSecret: v.optional(v.string()),
  requestedSlug: v.optional(v.string()),
}

export const exportArtifactBuildArgs = {
  sessionId: v.id('sessions'),
  target: exportTarget,
  previewVersion: v.number(),
  locale: v.optional(v.string()),
  autoDeployPublic: v.optional(v.boolean()),
  generatorRevision: v.optional(v.string()),
}

export const exportArtifactProgressArgs = {
  sessionId: v.id('sessions'),
  target: exportTarget,
  previewVersion: v.number(),
  locale: v.optional(v.string()),
  stageKey: v.string(),
  willDeploy: v.boolean(),
}

export const exportArtifactStalledArgs = {
  sessionId: v.id('sessions'),
  target: exportTarget,
  previewVersion: v.number(),
  buildStartedAt: v.number(),
}

export const editedSessionExportRebuildArgs = {
  sessionId: v.id('sessions'),
  previewVersion: v.number(),
  saved: v.optional(v.boolean()),
}

export const exportArtifactReadyArgs = {
  ...exportArtifactBuildArgs,
  storageId: v.id('_storage'),
  filesStorageId: v.optional(v.id('_storage')),
  filename: v.string(),
  contentType: v.string(),
  fileCount: v.number(),
  byteLength: v.number(),
  hash: v.string(),
}

export const exportArtifactFailureArgs = {
  ...exportArtifactBuildArgs,
  errorMessage: v.string(),
}

export const sessionEditFields = {
  editType,
  targetLabel: v.optional(v.string()),
  beforeText: v.optional(v.string()),
  afterText: v.optional(v.string()),
  afterHtml: v.optional(v.string()),
  instruction: v.optional(v.string()),
  occurrenceIndex: v.optional(v.number()),
}

export const createEditArgs = {
  ...ownedSessionArgs,
  ...sessionEditFields,
}

export const forkSessionArgs = {
  sourceSessionId: v.id('sessions'),
  anonymousOwnerSecret: v.optional(v.string()),
  edit: v.optional(v.object(sessionEditFields)),
}

export const restorePreviewVersionArgs = {
  ...ownedSessionArgs,
  expectedCurrentVersion: v.optional(v.number()),
  version: v.number(),
}

export const setThemeOverrideArgs = {
  ...ownedSessionArgs,
  themeOverride: v.optional(v.union(v.string(), v.null())),
  themeMode: v.optional(
    v.union(v.literal('light'), v.literal('dark'), v.null()),
  ),
}

export const setPreferredLanguageArgs = {
  ...ownedSessionArgs,
  preferredLanguage: v.string(),
}

export const setSarvamConsumptionArgs = {
  sessionId: v.id('sessions'),
  charsProcessed: v.number(),
  requestCount: v.number(),
  costInr: v.number(),
}

export const brandLogoSelection = v.object({
  name: v.string(),
  domain: v.union(v.string(), v.null()),
  brandId: v.union(v.string(), v.null()),
  icon: v.union(v.string(), v.null()),
  logo: v.union(v.string(), v.null()),
})

export const setBrandLogoArgs = {
  ...ownedSessionArgs,
  brandLogo: v.union(brandLogoSelection, v.null()),
}

export const setSessionVisibilityArgs = {
  ...ownedSessionArgs,
  isPrivate: v.boolean(),
}

export const setSessionArchivedArgs = {
  ...ownedSessionArgs,
  isArchived: v.boolean(),
}

export const upsertGenerationTaskArgs = {
  sessionId: v.id('sessions'),
  task: engineTask,
  order: v.number(),
}

export const upsertGeneratedModuleArgs = {
  sessionId: v.id('sessions'),
  moduleKey: v.string(),
  source: v.string(),
  status: v.optional(taskStatus),
}

export const applyCloneBriefArgs = {
  ...ownedSessionArgs,
  cloneBrief: v.string(),
  themeOverride: v.optional(v.any()),
}

export const writeClonePageArgs = {
  ...ownedSessionArgs,
  pathname: v.string(),
  title: v.optional(v.string()),
  // Provide html (inline, small docs) OR storageId (file storage, large docs).
  html: v.optional(v.string()),
  storageId: v.optional(v.id('_storage')),
  isHome: v.boolean(),
  failed: v.boolean(),
  order: v.number(),
  byteLength: v.number(),
  truncated: v.optional(v.boolean()),
}

export const addGenerationEventArgs = {
  sessionId: v.id('sessions'),
  eventType: v.string(),
  message: v.optional(v.string()),
  previewVersion: v.optional(v.number()),
}

export const completeGenerationArgs = {
  sessionId: v.id('sessions'),
  anonymousOwnerSecret: v.optional(v.string()),
  siteSpecJson: v.optional(v.string()),
  generatedSource: v.optional(v.string()),
  compositionSpecJson: v.optional(v.string()),
  // Subpage routes the homepage links that are still being generated.
  pendingSiteRoutes: v.optional(v.array(v.string())),
  tasks: v.array(engineTask),
  elapsed: v.optional(v.number()),
  cost: v.optional(v.number()),
  provider: v.optional(v.string()),
  usage: v.optional(
    v.object({
      model: v.string(),
      inputTokens: v.number(),
      outputTokens: v.number(),
      totalTokens: v.number(),
      cachedInputTokens: v.optional(v.number()),
      reasoningTokens: v.optional(v.number()),
      providerCost: v.optional(v.number()),
      estimatedCost: v.optional(v.number()),
    }),
  ),
}

export const failGenerationArgs = {
  sessionId: v.id('sessions'),
  anonymousOwnerSecret: v.optional(v.string()),
  message: v.string(),
  elapsed: v.optional(v.number()),
}

export const upsertCommerceConfigArgs = {
  ...ownedSessionArgs,
  backendUrl: v.optional(v.string()),
  adminUrl: v.optional(v.string()),
  storefrontUrl: v.optional(v.string()),
  configJson: v.optional(v.string()),
  errorMessage: v.optional(v.string()),
  productCount: v.optional(v.number()),
}

export const publicGallerySessionsArgs = {
  limit: v.optional(v.number()),
  page: v.optional(v.number()),
  search: v.optional(v.string()),
  category: v.optional(v.string()),
}

export const publicGallerySessionArgs = {
  sessionId: v.string(),
}

export const ownedGallerySessionsArgs = {
  anonymousClientId: v.optional(v.string()),
  limit: v.optional(v.number()),
  page: v.optional(v.number()),
  search: v.optional(v.string()),
  category: v.optional(v.string()),
  includeArchived: v.optional(v.boolean()),
}

export const deploymentSlugArgs = {
  slug: v.string(),
}

export const commerceTenantDeploymentSlugArgs = {
  deploymentSlug: v.string(),
}

export const ownedCommerceTenantDeploymentSlugArgs = {
  deploymentSlug: v.string(),
  anonymousOwnerSecret: v.optional(v.string()),
}

export const webhookCommerceTenantDeploymentSlugArgs = {
  deploymentSlug: v.string(),
  webhookSecret: v.optional(v.string()),
}

export const provisionMedusaTenantArgs = {
  sessionId: v.id('sessions'),
  backendUrl: v.string(),
  adminUrl: v.string(),
  storefrontUrl: v.string(),
}

export const upsertCommerceTenantArgs = {
  deploymentSlug: v.string(),
  anonymousOwnerSecret: v.optional(v.string()),
  provider: v.string(),
  providerTenantId: v.optional(v.string()),
  backendUrl: v.string(),
  adminUrl: v.string(),
  storefrontUrl: v.string(),
  publishableKey: v.optional(v.string()),
  databaseRef: v.optional(v.string()),
  secretRef: v.optional(v.string()),
  webhookSecret: v.optional(v.string()),
  productCount: v.optional(v.number()),
}

export const recordCommerceTenantPullArgs = {
  deploymentSlug: v.string(),
  anonymousOwnerSecret: v.optional(v.string()),
  source: v.union(v.literal('manual'), v.literal('webhook')),
  webhookSecret: v.optional(v.string()),
  productCount: v.optional(v.number()),
  errorMessage: v.optional(v.string()),
}

export const syncMedusaProductsArgs = {
  sessionId: v.id('sessions'),
  products: v.array(medusaProduct),
}

export const recordUsageMetricArgs = {
  sessionId: v.id('sessions'),
  eventType: v.string(),
  elapsedMs: v.number(),
  cost: v.number(),
  provider: v.string(),
  userId: v.optional(v.string()),
  anonymousClientIdHash: v.optional(v.string()),
  model: v.optional(v.string()),
  inputTokens: v.optional(v.number()),
  outputTokens: v.optional(v.number()),
  totalTokens: v.optional(v.number()),
  cachedInputTokens: v.optional(v.number()),
  reasoningTokens: v.optional(v.number()),
  usageSource: v.optional(
    v.union(v.literal('provider'), v.literal('estimated')),
  ),
}

export const userUsageMetricsArgs = {
  userId: v.string(),
  since: v.optional(v.number()),
}

export const operationalNotificationArgs = {
  sessionId: v.id('sessions'),
  eventType: v.string(),
  message: v.optional(v.string()),
  elapsedMs: v.optional(v.number()),
  cost: v.optional(v.number()),
  provider: v.optional(v.string()),
  error: v.optional(v.string()),
  quotaHit: v.optional(v.boolean()),
  cacheHit: v.optional(v.boolean()),
  prompt: v.optional(v.string()),
  link: v.optional(v.string()),
  correlationId: v.optional(v.string()),
  eventId: v.optional(v.string()),
  attempt: v.optional(v.number()),
  attemptLimit: v.optional(v.number()),
  remainingAttempts: v.optional(v.number()),
  classification: v.optional(v.string()),
  model: v.optional(v.string()),
  phase: v.optional(v.string()),
  subject: v.optional(v.string()),
  retryDelayMs: v.optional(v.number()),
  // AI inline edit fields — instruction shown in Slack and before/after
  // preview images so operators can verify what the model was asked to do
  // and whether the result matches expectations.
  instruction: v.optional(v.string()),
  beforeImageUrl: v.optional(v.string()),
  afterImageUrl: v.optional(v.string()),
}

export const recordOperationalEventArgs = {
  ...operationalNotificationArgs,
  userId: v.optional(v.string()),
  anonymousClientIdHash: v.optional(v.string()),
}

export const recordInlineEditOperationalEventArgs = {
  ...operationalNotificationArgs,
  anonymousOwnerSecret: v.optional(v.string()),
}

export const reserveInlineEditBudgetArgs = {
  sessionId: v.id('sessions'),
  anonymousOwnerSecret: v.optional(v.string()),
  estimatedCostUsd: v.number(),
}

export const settleInlineEditBudgetArgs = {
  reservationId: v.id('aiEditReservations'),
  actualCostUsd: v.number(),
  anonymousOwnerSecret: v.optional(v.string()),
  // Whether the refinement produced a saved revision; a failed one is
  // discounted from the anonymous quota.
  succeeded: v.optional(v.boolean()),
}

export const generationRetryEventArgs = {
  sessionId: v.id('sessions'),
  anonymousOwnerSecret: v.optional(v.string()),
  serverSecret: v.optional(v.string()),
  eventId: v.string(),
  attempt: v.number(),
  attemptLimit: v.number(),
  remainingAttempts: v.number(),
  classification: v.union(
    v.literal('transient'),
    v.literal('permanent'),
    v.literal('malformed'),
    v.literal('cancelled'),
    v.literal('quota'),
  ),
  error: v.string(),
  modelId: v.string(),
  provider: v.optional(v.string()),
  retryDelayMs: v.number(),
  phase: v.string(),
  subject: v.optional(v.string()),
}

export const slackNotificationArgs = {
  message: v.string(),
  webhookUrl: v.optional(v.string()),
}

export const generationFailedNotificationArgs = {
  sessionId: v.id('sessions'),
  userId: v.optional(v.string()),
  userName: v.optional(v.string()),
  userEmail: v.optional(v.string()),
  ipHash: v.optional(v.string()),
  error: v.string(),
  elapsedMs: v.optional(v.number()),
  prompt: v.optional(v.string()),
  publicUrl: v.optional(v.string()),
  privateUrl: v.optional(v.string()),
}

export const thumbnailGenerationArgs = {
  sessionId: v.id('sessions'),
  cacheVersion: v.string(),
}

export const upsertAiModuleArgs = {
  sessionId: v.id('sessions'),
  moduleName: v.string(),
  parentModule: v.string(),
  compiledJs: v.string(),
  description: v.string(),
}

const sectionEditFields = {
  expectedPreviewVersion: v.optional(v.number()),
  replacementHtml: v.optional(v.string()),
  /** Anchor: the original selected section/element's outerHTML. Required to
   *  treat replacementHtml as a section-scoped splice instead of a full-page
   *  replacement — see ApplySectionEditInput. */
  beforeHtml: v.optional(v.string()),
  replacementGeneratedSource: v.optional(v.string()),
  /** Anchor for a section-scoped replacementGeneratedSource: the generated source
   *  variable name to splice into — see ApplySectionEditInput. */
  sectionVarName: v.optional(v.string()),
  aiModule: v.optional(
    v.object({
      moduleName: v.string(),
      parentModule: v.string(),
      compiledJs: v.string(),
      description: v.string(),
    }),
  ),
  instruction: v.string(),
}

export const applySectionEditArgs = {
  ...ownedSessionArgs,
  ...sectionEditFields,
}

export const sitePageEditArgs = {
  ...ownedSessionArgs,
  serverSecret: v.optional(v.string()),
  expectedPreviewVersion: v.number(),
  instruction: v.string(),
  targetLabel: v.optional(v.string()),
  pages: v.array(
    v.object({
      moduleKey: v.string(),
      baseSourceHash: v.string(),
      source: v.string(),
    }),
  ),
}

export const inlineEditBatchArgs = {
  ...ownedSessionArgs,
  serverSecret: v.optional(v.string()),
  expectedPreviewVersion: v.number(),
  validatedGeneratedSource: v.string(),
  commands: v.array(
    v.union(
      v.object({
        kind: v.literal('createEdit'),
        args: v.object(createEditArgs),
      }),
      v.object({
        kind: v.literal('applySectionEdit'),
        args: v.object(applySectionEditArgs),
      }),
    ),
  ),
}
