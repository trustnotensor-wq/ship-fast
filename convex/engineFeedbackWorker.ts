'use node'

import { createHash } from 'node:crypto'

import { internal } from './_generated/api'
import type { Id } from './_generated/dataModel'
import { internalAction } from './_generated/server'
import { BASE_SHARED_PROMPT_BLOCKS } from '../src/features/generation/sitegen/shared-prompt'
import { GLOBAL_SYNTHESIS_SOURCE_HASHES } from './generated/globalSynthesisProvenance'
import {
  loadGlobalPromptBlocks,
  synthesizeGlobalBlocks,
  type GlobalPromptBlocks,
  type GlobalSynthesisResult,
} from '../src/shared/quality/global-synthesis'

type ProcessPendingRatingsResult =
  | { status: 'unavailable' | 'no_ready_batch' }
  | {
      status: 'needs_review' | 'keep' | 'failed'
      batchId: Id<'engineFeedbackBatches'>
    }

const blockKeys = [
  'universal',
  'design',
  'mobile',
  'prevent',
  'images',
] as const

const hashBlocks = (blocks: GlobalPromptBlocks): Record<string, string> =>
  Object.fromEntries(
    blockKeys.map((key) => [
      key,
      createHash('sha256').update(blocks[key]).digest('hex'),
    ]),
  )

export const processPendingRatings = internalAction({
  args: {},
  handler: async (ctx): Promise<ProcessPendingRatingsResult> => {
    if (!process.env.WAFER_API_KEY?.trim()) return { status: 'unavailable' }
    if (GLOBAL_SYNTHESIS_SOURCE_HASHES === null)
      return { status: 'unavailable' }

    const claimed: { batchId: Id<'engineFeedbackBatches'> } | null =
      await ctx.runMutation(internal.engineFeedback.claimNextBatch, {})
    if (claimed === null) return { status: 'no_ready_batch' }

    try {
      const loaded = await ctx.runQuery(
        internal.engineFeedback.loadBatchForSynthesis,
        { batchId: claimed.batchId },
      )
      if (loaded === null) throw new Error('claimed batch could not be loaded')

      const beforeBlocks = loadGlobalPromptBlocks()
      const synthesis: GlobalSynthesisResult = await synthesizeGlobalBlocks({
        currentBlocks: beforeBlocks,
        baselineBlocks: { ...BASE_SHARED_PROMPT_BLOCKS },
        feedback: loaded.feedback,
        history: [],
        maxAttempts: 1,
      })
      const afterBlocks = { ...beforeBlocks }
      for (const change of synthesis.changes) {
        afterBlocks[change.blockKey as keyof GlobalPromptBlocks] = change.text
      }
      await ctx.runMutation(internal.engineFeedback.completeBatch, {
        batchId: claimed.batchId,
        beforeBlocks,
        afterBlocks,
        beforeBlockHashes: hashBlocks(beforeBlocks),
        afterBlockHashes: hashBlocks(afterBlocks),
        sourceHashes: GLOBAL_SYNTHESIS_SOURCE_HASHES,
        action: synthesis.action,
        rationale: synthesis.rationale,
        evidenceIds: synthesis.evidenceIds,
        changes: synthesis.changes,
        ...(synthesis.usage ? { usage: synthesis.usage } : {}),
        usageCoverage: synthesis.usageCoverage,
        elapsedMs: synthesis.elapsedMs,
        provider: synthesis.provider,
        model: synthesis.model,
        attempts: synthesis.attempts.map((attempt) => ({
          attempt: attempt.attempt,
          elapsedMs: attempt.elapsedMs,
          ...(attempt.status !== undefined ? { status: attempt.status } : {}),
          ...(attempt.error ? { error: attempt.error } : {}),
          ...(attempt.usage ? { usage: attempt.usage } : {}),
        })),
      })
      return {
        status: synthesis.action === 'replace' ? 'needs_review' : 'keep',
        batchId: claimed.batchId,
      }
    } catch (error) {
      const synthesisError = error as Error & {
        attempts?: GlobalSynthesisResult['attempts']
      }
      const attempts = (synthesisError.attempts ?? [])
        .slice(0, 1)
        .map((item) => ({
          attempt: item.attempt,
          elapsedMs: item.elapsedMs,
          ...(item.status !== undefined ? { status: item.status } : {}),
          ...(item.error ? { error: item.error.slice(0, 500) } : {}),
          ...(item.usage ? { usage: item.usage } : {}),
        }))
      await ctx.runMutation(internal.engineFeedback.failBatch, {
        batchId: claimed.batchId,
        error: error instanceof Error ? error.message : String(error),
        attempts,
      })
      return { status: 'failed', batchId: claimed.batchId }
    }
  },
})
