import type { TokenUsage, Tool } from '@tanstack/ai'
import type { ConvexHttpClient } from 'convex/browser'

import type { Id } from '../../../../../convex/_generated/dataModel'
import type { InlineEditPersistenceCommand } from '@/features/editing/lib/inline-edit-commands'

export type SectionEditClient = Pick<ConvexHttpClient, 'query' | 'mutation'>

export type InlineEditBudgetDecision =
  | { allowed: true; reservationId: string }
  | {
      allowed: false
      reason:
        | 'concurrency'
        | 'daily_budget'
        | 'kill_switch'
        | 'refinement_allowance_exhausted'
    }

export type InlineEditBudgetClient = {
  reserve: (input: {
    sessionId: Id<'sessions'>
    anonymousOwnerSecret?: string
    estimatedCostUsd: number
  }) => Promise<InlineEditBudgetDecision>
  settle: (input: {
    reservationId: string
    anonymousOwnerSecret?: string
    actualCostUsd: number
    /** The refinement produced a saved revision. */
    succeeded: boolean
  }) => Promise<unknown>
}

export type InlineEditEntitlementCode =
  | 'ok'
  | 'auth_required'
  | 'not_found'
  | 'forbidden'
  | 'payment_required'
  | 'refinement_allowance_exhausted'

export type InlineEditEntitlementResult = {
  allowed: boolean
  code: InlineEditEntitlementCode
  message?: string
}

export type InlineEditEntitlementClient = (input: {
  sessionId: string
  anonymousOwnerSecret?: string
  bearerToken: string | null
}) => Promise<InlineEditEntitlementResult>

export type JsonBody = Record<string, unknown>

export type GenerateText = (
  model: string,
  system: string,
  user: string,
  signal: AbortSignal,
  retries?: number,
  onRetry?: (attempt: number) => void,
  options?: { onUsage?: (usage: TokenUsage, modelId: string) => void },
) => Promise<string>

export type GenerateWithTools = (
  model: string,
  system: string,
  user: string,
  tools: Tool[],
  signal: AbortSignal,
  retries?: number,
  onRetry?: (attempt: number) => void,
  options?: { onUsage?: (usage: TokenUsage, modelId: string) => void },
) => Promise<unknown>

export type EditUsage = {
  model: string
  providerCost?: number
  promptTokens: number
  completionTokens: number
}

export type HtmlValidationResult = {
  ok: boolean
  errors: Array<{ message: string }>
  warnings: Array<{ message: string }>
}

export type ValidateHtmlSource = (
  source: string,
) => Promise<HtmlValidationResult>

export type RepairHtmlSource = (source: string) => Promise<{
  source: string
  ok: boolean
  errors: Array<{ message: string }>
}>

export type SiteEditContext = {
  activeRoute: string
  basePreviewVersion: number
  scope: 'selection' | 'site'
  viewportHtml: string
  viewport: { width: number; height: number }
}

/**
 * One prior prompt-driven edit on the session, used to give the editing model
 * conversational continuity so iterative refinement stays coherent with what
 * was already changed. Instructions only — never edited source.
 */
export type EditMemoryEntry = {
  instruction: string
  previewVersion: number
  editType: string
  createdAt: number
}

export type ExecuteInlineEditPlan = (
  invoke: (toolName: string, input: unknown) => Promise<unknown>,
  context: { model: string; siteContext?: SiteEditContext },
) => Promise<void>

export type GenerateTextRuntime = {
  generateText: GenerateText
  generateWithTools: GenerateWithTools
  calculateKnownModelCost: (
    model: string,
    inputTokens: number,
    outputTokens: number,
    cachedInputTokens?: number,
  ) => number | undefined
  aiEditModel: string
  resolveUiGenerationModel: (explicitModel?: string) => string
}

export type GenerationViewSnapshot = {
  artifactKind?: 'generated' | 'html'
  generationModel?: string
  homeModule?: { source: string } | null
  latestPreview?: {
    generatedSource?: string
    html?: string
    version?: number
  } | null
}

export type InlineToolExecutionResult = {
  tool: string
  sessionId: string
  previewVersion: number
  saved: boolean
  activeRoute?: string
  translatedEdit?: {
    locale: string
    sourceText: string
    translation: string
  }
}

export type InlineEditBatchCommand =
  | Pick<
      Extract<InlineEditPersistenceCommand, { kind: 'createEdit' }>,
      'kind' | 'args'
    >
  | Pick<
      Extract<InlineEditPersistenceCommand, { kind: 'applySectionEdit' }>,
      'kind' | 'args'
    >

export type ResolveInlineStockImage = (input: {
  alt?: string
  query?: string
  w?: number
  h?: number
}) => Promise<{
  imageUrl: string
  source: 'pexels' | 'unsplash'
  query: string
}>

export const SECTION_EDIT_TIMEOUT_MS = 45000
export const MAX_INSTRUCTION_CHARS = 2000
export const MAX_SELECTION_HTML_CHARS = 8000
export const MAX_TSX_SOURCE_CHARS = 30000
export const MAX_SITE_SOURCE_READ_CHARS = 12000
