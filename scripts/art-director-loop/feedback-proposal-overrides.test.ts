import { createHash } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, test } from 'bun:test'

import { BASE_SHARED_PROMPT_BLOCKS } from '@/features/generation/sitegen/shared-prompt'
import { getGlobalSynthesisSourceHashes } from './global-synthesis'
import { loadReviewedFeedbackOverrides } from './feedback-proposal-overrides'
import { GLOBAL_SYNTHESIS_SOURCE_HASHES } from '../../convex/generated/globalSynthesisProvenance'

const tempDirs: string[] = []
const sha256 = (value: string): string =>
  createHash('sha256').update(value).digest('hex')
const blockHashes = (blocks: Record<string, string>) =>
  Object.fromEntries(
    Object.entries(blocks).map(([key, value]) => [key, sha256(value)]),
  )

test('embedded Convex provenance matches current source at build time', async () => {
  expect(GLOBAL_SYNTHESIS_SOURCE_HASHES).toEqual(
    await getGlobalSynthesisSourceHashes(),
  )
})

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map((path) => rm(path, { recursive: true })),
  )
})

test('uses a reviewed, provenance-validated proposal as evaluation-only overrides', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ship-fast-feedback-override-'))
  tempDirs.push(dir)
  const proposalPath = join(dir, 'proposal.json')
  const beforeBlocks = { ...BASE_SHARED_PROMPT_BLOCKS }
  const afterBlocks = {
    ...beforeBlocks,
    universal: `${beforeBlocks.universal}\nAvoid placeholder initials in generated visuals.`,
  }
  const evidenceIds = [
    'fixture-1',
    'fixture-2',
    'fixture-3',
    'fixture-4',
    'fixture-5',
  ]
  const proposal = {
    status: 'needs_review',
    action: 'replace',
    ratings: evidenceIds.map((id) => ({ id })),
    evidenceIds,
    beforeBlocks,
    afterBlocks,
    beforeBlockHashes: blockHashes(beforeBlocks),
    afterBlockHashes: blockHashes(afterBlocks),
    sourceHashes: await getGlobalSynthesisSourceHashes(),
    changes: [
      {
        blockKey: 'universal',
        text: afterBlocks.universal,
        rationale: 'Synthetic fixture for a bounded feedback-reuse check.',
        evidenceIds,
      },
    ],
  }
  await writeFile(proposalPath, JSON.stringify(proposal))

  const overrides = await loadReviewedFeedbackOverrides(proposalPath)

  expect(overrides).toEqual(afterBlocks)
  expect(await Bun.file(proposalPath).json()).toEqual(proposal)
})

test('rejects proposals without validated synthesis provenance', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'ship-fast-feedback-unproven-'))
  tempDirs.push(dir)
  const proposalPath = join(dir, 'proposal.json')
  const beforeBlocks = { ...BASE_SHARED_PROMPT_BLOCKS }
  const afterBlocks = {
    ...beforeBlocks,
    universal: `${beforeBlocks.universal}\nSynthetic change.`,
  }
  const evidenceIds = ['fixture-1']
  const proposal = {
    status: 'needs_review',
    action: 'replace',
    ratings: evidenceIds.map((id) => ({ id })),
    evidenceIds,
    beforeBlocks,
    afterBlocks,
    beforeBlockHashes: blockHashes(beforeBlocks),
    afterBlockHashes: blockHashes(afterBlocks),
    changes: [
      {
        blockKey: 'universal',
        text: afterBlocks.universal,
        rationale: 'Synthetic unproven fixture.',
        evidenceIds,
      },
    ],
  }
  await writeFile(proposalPath, JSON.stringify(proposal))

  await expect(loadReviewedFeedbackOverrides(proposalPath)).rejects.toThrow(
    'provenance-validated',
  )
})
