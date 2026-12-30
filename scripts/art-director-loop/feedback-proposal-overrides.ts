import { resolve } from 'node:path'

import type { SharedPromptOverrides } from '@/features/generation/sitegen/shared-prompt'
import { promoteFeedbackProposal } from './promote-feedback'

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * Load a proposal for one explicitly reviewed evaluation run. This validates
 * its feedback evidence, block hashes, current baseline, and synthesis source
 * hashes through the promotion gate, while keeping the proposal unpromoted.
 */
export const loadReviewedFeedbackOverrides = async (
  proposalPath: string,
): Promise<SharedPromptOverrides> => {
  const absolutePath = resolve(proposalPath)
  const validation = await promoteFeedbackProposal({
    proposalPath: absolutePath,
  })
  if (
    validation.status === 'applied' ||
    validation.filesWritten.length > 0 ||
    validation.proposalStatus !== 'needs_review' ||
    !validation.proposalSourceHashesValidated
  )
    throw new Error(
      'feedback proposal must be needs_review, provenance-validated, and remain unwritten',
    )

  const raw: unknown = await Bun.file(absolutePath).json()
  if (!isRecord(raw)) throw new Error('feedback proposal must be an object')
  const proposal = isRecord(raw.batch) ? raw.batch : raw
  const blocks = proposal.afterBlocks
  if (!isRecord(blocks))
    throw new Error('proposal afterBlocks must be an object')

  return blocks as SharedPromptOverrides
}
