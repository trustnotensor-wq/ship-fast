import { IMG_CONTRACT } from './contracts'
import { PREVENT } from './faults'
import { DESIGN, MOBILE, UNIVERSAL } from './rubric'

export type SharedPromptBlocks = {
  universal: string
  design: string
  mobile: string
  prevent: string
  images: string
}

export type SharedPromptOverrides = Partial<SharedPromptBlocks> & {
  /**
   * Replaces the whole writer system prompt — shared blocks, decision
   * add-ons and category rules alike. The brief, photos and brand context
   * still arrive in the user message.
   */
  system?: string
}

// Keep the experiment's starting point tied to the production prompt source.
// This prevents a copied baseline from drifting away from the live engine.
export const BASE_SHARED_PROMPT_BLOCKS: Readonly<SharedPromptBlocks> =
  Object.freeze({
    universal: UNIVERSAL,
    design: DESIGN,
    mobile: MOBILE,
    prevent: PREVENT,
    images: IMG_CONTRACT,
  })

export const renderSharedPromptBlocks = (
  overrides: SharedPromptOverrides = {},
): string => {
  const blocks: SharedPromptBlocks = {
    ...BASE_SHARED_PROMPT_BLOCKS,
    ...overrides,
  }
  return [
    blocks.universal,
    blocks.design,
    blocks.mobile,
    blocks.prevent,
    blocks.images,
  ]
    .filter((block) => block.trim().length > 0)
    .join('\n')
}
