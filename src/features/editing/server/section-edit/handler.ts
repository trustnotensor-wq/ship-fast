import type { TokenUsage } from '@tanstack/ai'
import { ConvexHttpClient } from 'convex/browser'

import { api } from '../../../../../convex/_generated/api'
import type { Id } from '../../../../../convex/_generated/dataModel'
import { createRuntimeConvexHttpClient } from '@/shared/convex/http-client'
import { readOwnerSecretHeader } from '@/shared/http/owner-secret'
import type { InspectorSelection } from '@/features/editing/element-path'
import {
  enforceUserInputModeration,
  moderationErrorResponse,
} from '@/features/moderation/server/enforce-user-input-moderation'
import { createLogger } from '@/lib/logger'
import { admitModelCall, modelSpendBlockedResponse } from '@/lib/spend-cap'
import {
  generationDisabledResponse,
  isGenerationEnabledHttp,
} from '@/lib/generation-enabled'
import { truncate } from './prompts.ts'
import { runAndPersistSiteEdit } from '../site-edit/persist-site-edit.ts'
import { UnsafeInlineEditError } from './commands.ts'
import { isHtmlSession } from './session-kind.ts'
import type {
  EditMemoryEntry,
  EditUsage,
  ExecuteInlineEditPlan,
  GenerateText,
  GenerateTextRuntime,
  GenerateWithTools,
  GenerationViewSnapshot,
  InlineEditBudgetClient,
  InlineEditBudgetDecision,
  InlineEditEntitlementClient,
  InlineEditEntitlementCode,
  InlineEditEntitlementResult,
  JsonBody,
  SectionEditClient,
  SiteEditContext,
} from './types.ts'
import { MAX_TSX_SOURCE_CHARS, SECTION_EDIT_TIMEOUT_MS } from './types.ts'

const sectionEditLogger = createLogger('section-edit')

function asSessionId(sessionId: string): Id<'sessions'> {
  return sessionId as Id<'sessions'>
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

async function loadGenerateTextRuntime(): Promise<GenerateTextRuntime> {
  const [generationRuntime, modelCostRuntime, uiModelRuntime] =
    await Promise.all([
      import('@ship-fast/engine/generate.js'),
      import('@ship-fast/engine/llm/utils.js'),
      import('@ship-fast/engine/ui-model.js'),
    ])
  return {
    generateText: generationRuntime.generateText,
    generateWithTools: generationRuntime.generateWithTools,
    calculateKnownModelCost: modelCostRuntime.calculateKnownModelCost,
    aiEditModel: uiModelRuntime.AI_EDIT_MODEL,
    resolveUiGenerationModel: uiModelRuntime.resolveUiGenerationModel,
  }
}

function getString(body: JsonBody, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = body[key]
    if (typeof value === 'string') return value
  }
  return undefined
}

const loadRecentPromptEdits = async (
  client: SectionEditClient,
  sessionId: string,
  anonymousOwnerSecret: string | undefined,
  bearerToken: string | null,
): Promise<EditMemoryEntry[]> => {
  try {
    const httpClient = client as ConvexHttpClient
    if (bearerToken) httpClient.setAuth?.(bearerToken)
    const edits = (await httpClient.query(api.sessions.getRecentPromptEdits, {
      sessionId: asSessionId(sessionId),
      anonymousOwnerSecret,
      limit: 6,
    })) as EditMemoryEntry[]
    return Array.isArray(edits) ? edits : []
  } catch (error) {
    sectionEditLogger.warn('failed to load recent prompt edit memory', {
      sessionId,
      error: error instanceof Error ? error.message : String(error),
    })
    return []
  }
}

// Owner secrets travel only in the canonical header. See
// `src/shared/http/owner-secret.ts` for why body/query/alias transports are
// refused.
const getOwnerSecret = (request: Request): string | undefined =>
  readOwnerSecretHeader(request)

function getBearerToken(request: Request): string | null {
  const auth = request.headers.get('authorization') ?? ''
  const match = auth.match(/^Bearer\s+(.+)$/i)
  return match?.[1]?.trim() || null
}

/**
 * Default entitlement client: calls the Convex `checkInlineEditEntitlementQuery`
 * with the caller's Clerk token (setAuth) so ownership + Pro status are verified
 * server-side against signed auth identity — no forgeable client claim.
 */
function createDefaultInlineEditEntitlementClient(
  client: SectionEditClient,
): InlineEditEntitlementClient {
  return async ({ sessionId, anonymousOwnerSecret, bearerToken }) => {
    const httpClient = client as ConvexHttpClient
    if (bearerToken) httpClient.setAuth?.(bearerToken)
    return await httpClient.query(
      api.sessions.checkInlineEditEntitlementQuery,
      {
        sessionId: sessionId as never,
        anonymousOwnerSecret,
      },
    )
  }
}

async function readJsonBody(request: Request): Promise<JsonBody> {
  const text = await request.text()
  return JSON.parse(text) as JsonBody
}

const parseSiteEditContext = (value: unknown): SiteEditContext | undefined => {
  if (!value || typeof value !== 'object') return undefined
  const record = value as Record<string, unknown>
  const viewport = record.viewport
  if (!viewport || typeof viewport !== 'object') return undefined
  const viewportRecord = viewport as Record<string, unknown>
  if (
    typeof record.activeRoute !== 'string' ||
    typeof record.basePreviewVersion !== 'number' ||
    (record.scope !== 'selection' && record.scope !== 'site') ||
    typeof record.viewportHtml !== 'string' ||
    typeof viewportRecord.width !== 'number' ||
    typeof viewportRecord.height !== 'number'
  ) {
    return undefined
  }
  return {
    activeRoute: record.activeRoute,
    basePreviewVersion: record.basePreviewVersion,
    scope: record.scope,
    viewportHtml: truncate(record.viewportHtml, MAX_TSX_SOURCE_CHARS),
    viewport: {
      width: viewportRecord.width,
      height: viewportRecord.height,
    },
  }
}

export async function createSectionEditResponse(
  sessionId: string,
  request: Request,
  options: {
    client?: SectionEditClient
    executeInlineEditPlan?: ExecuteInlineEditPlan
    generate?: GenerateText
    generateWithTools?: GenerateWithTools
    entitlementClient?: InlineEditEntitlementClient
    moderate?: typeof enforceUserInputModeration
    budgetClient?: InlineEditBudgetClient
  } = {},
): Promise<Response> {
  let body: JsonBody
  try {
    body = await readJsonBody(request)
  } catch {
    return json({ error: 'Invalid JSON.' }, { status: 400 })
  }

  const rawInstruction = getString(body, ['instruction', 'prompt'])
  const instruction = rawInstruction?.trim()
  if (!instruction) {
    return json({ error: 'Instruction is required.' }, { status: 400 })
  }

  const selectionRaw = body.selection as unknown
  const siteContext = parseSiteEditContext(body.siteContext)
  if (body.siteContext !== undefined && siteContext === undefined) {
    return json({ error: 'Site context is invalid.' }, { status: 400 })
  }
  const selection =
    selectionRaw &&
    typeof selectionRaw === 'object' &&
    'elementPath' in selectionRaw
      ? (selectionRaw as InspectorSelection)
      : undefined
  if (selection === undefined && siteContext?.scope !== 'site') {
    return json(
      { error: 'Selection or complete site context is required.' },
      { status: 400 },
    )
  }

  const client = options.client ?? createRuntimeConvexHttpClient(60000)
  const anonymousOwnerSecret = getOwnerSecret(request)
  const bearerToken = getBearerToken(request)

  // Load current artifacts
  let generationView: GenerationViewSnapshot | null
  try {
    generationView = (await client.query(api.sessions.getGenerationView, {
      sessionId: asSessionId(sessionId),
    })) as GenerationViewSnapshot | null
  } catch {
    return json({ error: 'Unable to edit section.' }, { status: 503 })
  }

  if (!generationView) {
    return json({ error: 'Session not found.' }, { status: 404 })
  }
  if (
    siteContext !== undefined &&
    siteContext.basePreviewVersion !== generationView.latestPreview?.version
  ) {
    return json(
      {
        code: 'stale_edit_context',
        error: 'The preview changed before this edit could start.',
      },
      { status: 409 },
    )
  }

  // Ownership + entitlement guard. Fail-closed before the LLM call so
  // non-owners can't spend LLM money. Pro is unlimited; any other owner —
  // anonymous (owner-secret header, no sign-in) or signed-in free — has one
  // refinement per generated site. See `checkAiRefinementEntitlement`.
  {
    if (!bearerToken && !anonymousOwnerSecret) {
      return json(
        { error: 'Authentication required', code: 'auth_required' },
        { status: 401 },
      )
    }
    const entitlementClient =
      options.entitlementClient ??
      createDefaultInlineEditEntitlementClient(client)
    let entitlement: InlineEditEntitlementResult
    try {
      entitlement = await entitlementClient({
        sessionId,
        anonymousOwnerSecret,
        bearerToken,
      })
    } catch {
      return json(
        { error: 'Could not verify entitlement.', code: 'auth_required' },
        { status: 401 },
      )
    }
    if (!entitlement.allowed) {
      const statusByCode: Record<InlineEditEntitlementCode, number> = {
        ok: 200,
        auth_required: 401,
        not_found: 404,
        forbidden: 403,
        payment_required: 402,
        refinement_allowance_exhausted: 402,
      }
      return json(
        {
          error: entitlement.message ?? 'AI inline edit not allowed',
          code: entitlement.code,
        },
        { status: statusByCode[entitlement.code] ?? 403 },
      )
    }
  }

  const moderate = options.moderate ?? enforceUserInputModeration
  try {
    await moderate({
      anonymousClientId: anonymousOwnerSecret,
      bearerToken,
      fields: { sectionEdit: rawInstruction ?? instruction },
      sessionId: asSessionId(sessionId),
      surface: 'section_edit',
    })
  } catch (error) {
    const response = moderationErrorResponse(error)
    if (response) return response
    throw error
  }

  // Load recent prompt-driven edit history for conversational continuity
  // (ownership already verified above, so this is safe to gate the LLM on).
  const recentEdits = await loadRecentPromptEdits(
    client,
    sessionId,
    anonymousOwnerSecret,
    bearerToken,
  )

  const htmlSession = isHtmlSession(generationView)
  // `generation.enabled` kill-switch from main, then global model-spend
  // admission after entitlement + moderation (so an unauthenticated flood
  // cannot drain the daily allowance) and immediately before the editing
  // runtime dispatches to a model.
  if (!(await isGenerationEnabledHttp())) return generationDisabledResponse()
  const spend = admitModelCall()
  if (!spend.allowed) return modelSpendBlockedResponse()

  const runtime = options.generate ? null : await loadGenerateTextRuntime()
  const generate = options.generate ?? runtime?.generateText
  // An injected generator still edits with the configured model; only the
  // heavy generation runtime is skipped.
  const model =
    runtime?.aiEditModel ??
    (await import('@ship-fast/engine/ui-model.js')).AI_EDIT_MODEL
  if (!generate || !model) {
    return json(
      { error: 'Unable to load the UI editing runtime.' },
      { status: 503 },
    )
  }
  const editStartedAt = Date.now()
  const budgetClient =
    options.budgetClient ??
    (options.client === undefined
      ? {
          reserve: (input: {
            sessionId: Id<'sessions'>
            anonymousOwnerSecret?: string
            estimatedCostUsd: number
          }) => client.mutation(api.sessions.reserveInlineEditBudget, input),
          settle: (input: {
            reservationId: string
            anonymousOwnerSecret?: string
            actualCostUsd: number
            succeeded: boolean
          }) =>
            client.mutation(api.sessions.settleInlineEditBudget, {
              ...input,
              reservationId: input.reservationId as Id<'aiEditReservations'>,
            }),
        }
      : {
          reserve: async () =>
            ({
              allowed: true,
              reservationId: `test-${sessionId}`,
            }) satisfies InlineEditBudgetDecision,
          settle: async () => ({ settled: true }),
        })
  const recordBudgetBlockedEvent = async (
    reason: 'concurrency' | 'daily_budget' | 'kill_switch',
  ) => {
    try {
      await client.mutation(api.sessions.recordInlineEditOperationalEvent, {
        sessionId: asSessionId(sessionId),
        anonymousOwnerSecret,
        eventType: 'ai_edit_budget_blocked',
        message: `AI edit blocked by ${reason}`,
        elapsedMs: Date.now() - editStartedAt,
        cost: 0,
        provider: 'guard',
        model: model ?? 'openrouter/gpt-oss-120b',
        phase: 'ai_edit',
        instruction,
      })
    } catch (error) {
      sectionEditLogger.error('failed to record AI edit budget block', {
        sessionId,
        reason,
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }
  const budget = await budgetClient.reserve({
    sessionId: asSessionId(sessionId),
    anonymousOwnerSecret,
    estimatedCostUsd: 0,
  })
  if (!budget.allowed) {
    // The site's free refinement was taken between the entitlement check and
    // the atomic reservation: the client's cue for the upgrade prompt.
    if (budget.reason === 'refinement_allowance_exhausted') {
      return json(
        {
          error:
            'This site has used its free AI refinement. Upgrade to Pro for unlimited refinements.',
          code: 'refinement_allowance_exhausted',
        },
        { status: 402 },
      )
    }
    await recordBudgetBlockedEvent(budget.reason)
    const message =
      budget.reason === 'concurrency'
        ? 'Another AI edit is still running for this account.'
        : 'AI edits are temporarily unavailable while we protect service capacity.'
    return json({ error: message, code: budget.reason }, { status: 503 })
  }
  const reservationId = budget.reservationId
  let editOutcome: 'completed' | 'failed' = 'failed'
  let appliedEditCount = 0
  let editUsage: EditUsage | undefined
  const onUsage = (usage: TokenUsage, modelId: string) => {
    editUsage = {
      model: modelId,
      providerCost:
        usage.cost !== undefined
          ? (editUsage?.providerCost ?? 0) + usage.cost
          : editUsage?.providerCost,
      promptTokens: (editUsage?.promptTokens ?? 0) + (usage.promptTokens ?? 0),
      completionTokens:
        (editUsage?.completionTokens ?? 0) + (usage.completionTokens ?? 0),
    }
  }
  const recordEditOperationalEvent = async () => {
    if (editUsage === undefined || model === undefined) return
    const cost =
      editUsage.providerCost ??
      runtime?.calculateKnownModelCost(
        editUsage.model,
        editUsage.promptTokens,
        editUsage.completionTokens,
      )
    // Capture before-state preview version (captured once at start, before edit)
    const beforeVersion = generationView.latestPreview?.version
    // After the edit, the latest preview may have been bumped; re-fetch from
    // the Convex client to get the new version for the "after" image URL.
    let afterVersion: number | undefined
    try {
      const viewAfter = (await client.query(api.sessions.getGenerationView, {
        sessionId: asSessionId(sessionId),
      })) as GenerationViewSnapshot | null
      afterVersion = viewAfter?.latestPreview?.version
    } catch {
      afterVersion = undefined
    }
    // Build image URLs so Slack can display before/after previews
    const baseUrl = (
      process.env.APP_BASE_URL ?? 'https://ship-fast.ai'
    ).replace(/\/+$/, '')
    const beforeImageUrl = beforeVersion
      ? `${baseUrl}/api/images/${sessionId}?v=${encodeURIComponent(String(beforeVersion))}`
      : undefined
    const afterImageUrl = afterVersion
      ? `${baseUrl}/api/images/${sessionId}?v=${encodeURIComponent(String(afterVersion))}`
      : undefined
    try {
      await client.mutation(api.sessions.recordInlineEditOperationalEvent, {
        sessionId: asSessionId(sessionId),
        anonymousOwnerSecret,
        eventType: `ai_edit_${editOutcome}`,
        message: `AI edit ${editOutcome}; applied=${appliedEditCount}`,
        elapsedMs: Date.now() - editStartedAt,
        cost,
        provider: editUsage.model.split('/')[0],
        model: editUsage.model,
        phase: 'ai_edit',
        instruction,
        beforeImageUrl,
        afterImageUrl,
      })
    } catch (error) {
      sectionEditLogger.error('failed to record AI edit operational event', {
        sessionId,
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }

  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), SECTION_EDIT_TIMEOUT_MS)

  try {
    if (htmlSession) {
      // ─── HTML session: every edit goes through the unit engine. Site-scope
      // prompts and element edits both resolve to scoped unit edits, and
      // explicit requests resolve by deterministic recipes with no model call.
      const siteEdit = await runAndPersistSiteEdit({
        anonymousOwnerSecret,
        client,
        expectedPreviewVersion: generationView.latestPreview?.version,
        homeSource: generationView.homeModule?.source,
        instruction,
        activeRoute: siteContext?.activeRoute,
        selectionText: selection?.textContent,
        recentInstructions: recentEdits
          .map((entry) => entry.instruction)
          .reverse(),
        model: ({ system, user }) =>
          generate(model, system, user, controller.signal, 1, undefined, {
            onUsage,
          }),
        sessionId,
      })
      if (siteEdit.status === 200) {
        appliedEditCount = siteEdit.appliedUnits
        editOutcome = 'completed'
      }
      return json(siteEdit.body, { status: siteEdit.status })
    }
    return json(
      {
        code:
          selection === undefined
            ? 'site_edit_unsupported'
            : 'element_edit_unsupported',
        error: 'This edit could not be applied safely.',
      },
      { status: 422 },
    )
  } catch (error) {
    const isSafePersistenceRejection =
      error instanceof Error &&
      /\b(?:ARTIFACT_TYPE_MISMATCH|STALE_EDIT|TEXT_NOT_FOUND|VALIDATED_SOURCE_MISMATCH)\b/.test(
        error.message,
      )
    if (error instanceof UnsafeInlineEditError || isSafePersistenceRejection) {
      sectionEditLogger.warn('unsafe generated inline edit rejected', {
        sessionId,
        error: error.message,
      })
      return json(
        {
          code:
            selection === undefined
              ? 'site_edit_unsupported'
              : 'element_edit_unsupported',
          error: 'This edit could not be applied safely.',
        },
        { status: 422 },
      )
    }
    const message =
      error instanceof Error ? error.message : 'Section edit failed'
    return json({ error: message }, { status: 500 })
  } finally {
    clearTimeout(timeout)
    // Settle with a 5-second timeout so a hung Convex mutation doesn't
    // block the response from cleanly closing.
    try {
      await Promise.race([
        budgetClient.settle({
          reservationId,
          anonymousOwnerSecret,
          succeeded: editOutcome === 'completed',
          actualCostUsd:
            editUsage?.providerCost ??
            (editUsage === undefined || runtime === null
              ? 0
              : runtime.calculateKnownModelCost(
                  editUsage.model,
                  editUsage.promptTokens,
                  editUsage.completionTokens,
                )) ??
            0,
        }),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error('budget settle timeout')), 5000),
        ),
      ])
    } catch (error) {
      sectionEditLogger.error('failed to settle AI edit budget', {
        sessionId,
        error: error instanceof Error ? error.message : String(error),
      })
    }
    await recordEditOperationalEvent()
  }
}
