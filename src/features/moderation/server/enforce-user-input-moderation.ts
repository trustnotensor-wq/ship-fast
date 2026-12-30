import type { ConvexHttpClient } from 'convex/browser'
import { makeFunctionReference } from 'convex/server'
import { createLogger } from '@/lib/logger'

import type { Id } from '../../../../convex/_generated/dataModel'
import type { RecordBlockedAttemptArgs } from '../../../../convex/moderation'
import type {
  ModerationField,
  ModerationSurface,
} from '../../../../convex/lib/moderation/content_moderation_policy'
import { createRuntimeConvexHttpClient } from '@/shared/convex/http-client'
import { CONTENT_POLICY_CLIENT_MESSAGE } from '@/lib/content-policy'
import {
  classifyUserInput,
  CONTENT_MODERATION_UNAVAILABLE_MESSAGE,
  type ClassifyUserInputOptions,
  type UserInputModerationResult,
} from './moderation-classifier'

type ModerationErrorCode =
  | 'CONTENT_POLICY'
  | 'CONTENT_MODERATION_UNAVAILABLE'
  | 'SAFETY_REVIEW_INCOMPLETE'

type ClassifyUserInput = (
  options: ClassifyUserInputOptions,
) => Promise<UserInputModerationResult>

const recordBlockedAttempt = makeFunctionReference<
  'mutation',
  RecordBlockedAttemptArgs,
  { flagId: Id<'contentModerationFlags'> }
>('moderation:recordBlockedAttempt')

export type ModerationAuditClient = {
  mutation: (
    reference: typeof recordBlockedAttempt,
    args: RecordBlockedAttemptArgs,
  ) => Promise<{ flagId: Id<'contentModerationFlags'> }>
  setAuth?: ConvexHttpClient['setAuth']
}

type EnforceUserInputModerationInput = ClassifyUserInputOptions & {
  anonymousClientId?: string
  bearerToken?: string | null
  clientIpHash?: string
  sessionId?: Id<'sessions'>
}

type EnforceUserInputModerationDependencies = {
  classify?: ClassifyUserInput
  createClient?: () => ModerationAuditClient
  mutationSecret?: string
}

export class ContentModerationError extends Error {
  constructor(
    readonly code: ModerationErrorCode,
    message: string,
    readonly status: 422 | 503,
  ) {
    super(message)
    this.name = 'ContentModerationError'
  }
}

const unavailableError = () =>
  new ContentModerationError(
    'CONTENT_MODERATION_UNAVAILABLE',
    CONTENT_MODERATION_UNAVAILABLE_MESSAGE,
    503,
  )

export const SAFETY_REVIEW_INCOMPLETE_MESSAGE =
  'We couldn’t complete the safety review of your request. Please try again shortly.'

const reviewIncompleteError = () =>
  new ContentModerationError(
    'SAFETY_REVIEW_INCOMPLETE',
    SAFETY_REVIEW_INCOMPLETE_MESSAGE,
    503,
  )

const surfaceByField: Record<ModerationField, ModerationSurface> = {
  cloneBrief: 'clone_brief',
  // Reference/clone URLs are moderated as part of the session-create surface —
  // they arrive on the same request as the prompt.
  cloneUrl: 'session_create',
  designReferenceUrls: 'session_create',
  cloneRegeneration: 'clone_regeneration',
  customLanguage: 'custom_language',
  designReferenceNotes: 'design_reference_notes',
  prompt: 'session_create',
  rewriteInstruction: 'rewrite_instruction',
  rewriteText: 'rewrite_text',
  sectionEdit: 'section_edit',
  translationSource: 'translation_source',
}

export const enforceUserInputModeration = async (
  {
    anonymousClientId,
    bearerToken,
    clientIpHash,
    fields,
    sessionId,
    signal,
    surface,
  }: EnforceUserInputModerationInput,
  {
    classify = classifyUserInput,
    createClient = createRuntimeConvexHttpClient,
    mutationSecret = process.env.CONTENT_MODERATION_MUTATION_SECRET,
  }: EnforceUserInputModerationDependencies = {},
): Promise<void> => {
  const decision = await classify({ fields, signal, surface })
  if (decision.decision === 'safe') return
  if (decision.decision === 'unavailable') {
    createLogger('moderation').error('classifier_unavailable', {
      reason: decision.reason,
      surface,
      ...decision.diagnostic,
    })
    throw unavailableError()
  }

  // A block has to be reviewable, so it requires the audit mutation. When that
  // is unavailable the request is still refused — as review-incomplete rather
  // than a policy violation, so a model call nobody can audit is never
  // recorded against the user as a confirmed one.
  if (!mutationSecret) {
    createLogger('moderation').error('audit_secret_missing', {
      surface,
      category: decision.category,
    })
    throw reviewIncompleteError()
  }

  try {
    const client = createClient()
    if (bearerToken) client.setAuth?.(bearerToken)
    await client.mutation(recordBlockedAttempt, {
      anonymousClientId,
      category: decision.category,
      classifierModel: decision.classifierModel,
      clientIpHash,
      decisionSource: decision.source,
      matchedField: decision.matchedField,
      prompt: decision.prompt,
      ruleId: decision.ruleId,
      secret: mutationSecret,
      sessionId,
      surface: surfaceByField[decision.matchedField],
    })
  } catch (mutationError) {
    createLogger('moderation').error('audit_mutation_failed', {
      surface,
      category: decision.category,
      error:
        mutationError instanceof Error
          ? mutationError.message
          : String(mutationError),
    })
    throw reviewIncompleteError()
  }

  throw new ContentModerationError(
    'CONTENT_POLICY',
    CONTENT_POLICY_CLIENT_MESSAGE,
    422,
  )
}

export const moderationErrorResponse = (error: unknown): Response | null => {
  if (!(error instanceof ContentModerationError)) return null
  return new Response(
    JSON.stringify({
      code: error.code,
      error: error.message,
    }),
    {
      headers: { 'Content-Type': 'application/json' },
      status: error.status,
    },
  )
}
