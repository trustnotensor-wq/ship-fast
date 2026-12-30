import { createHash } from 'node:crypto'
import {
  mkdtemp,
  readFile,
  rm,
  writeFile,
  mkdir,
  copyFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, test } from 'bun:test'
import type { Id } from './_generated/dataModel'
import type { MutationCtx } from './_generated/server'
import type {
  DefaultFunctionArgs,
  FunctionVisibility,
  RegisteredMutation,
  RegisteredQuery,
} from 'convex/server'
import {
  claimNextBatch,
  completeBatch,
  loadBatchForSynthesis,
  submitRating,
} from './engineFeedback'
import { getGlobalSynthesisSourceHashes } from '../scripts/art-director-loop/global-synthesis'
import { promoteFeedbackProposal } from '../scripts/art-director-loop/promote-feedback'
import {
  GLOBAL_BLOCK_KEYS,
  loadGlobalPromptBlocks,
  type GlobalBlockKey,
  type GlobalPromptBlocks,
} from '../src/shared/quality/global-synthesis'

type Row = Record<string, unknown> & { _id: string }
type IndexFilter = { field: string; value: unknown }
type MemoryIndex = { eq: (field: string, value: unknown) => MemoryIndex }

type TestHandler<Args extends DefaultFunctionArgs> = {
  _handler: (ctx: MutationCtx, args: Args) => unknown
}

const invokeTestHandler = <Args extends DefaultFunctionArgs>(
  fn:
    | RegisteredMutation<FunctionVisibility, Args, unknown>
    | RegisteredQuery<FunctionVisibility, Args, unknown>,
  ctx: MutationCtx,
  args: Args,
): unknown => (fn as unknown as TestHandler<Args>)._handler(ctx, args)

const createMemoryContext = () => {
  const rows = new Map<string, Row[]>([
    ['sessions', []],
    ['engineFeedbackRatings', []],
    ['engineFeedbackBriefs', []],
    ['engineFeedbackBatches', []],
  ])
  const scheduled: unknown[] = []
  let nextId = 0
  const db = {
    get: async (id: string): Promise<Row | null> => {
      for (const table of rows.values()) {
        const found = table.find((row) => row._id === id)
        if (found) return found
      }
      return null
    },
    insert: async (tableName: string, value: Record<string, unknown>) => {
      const id = `${tableName}:${++nextId}`
      rows.get(tableName)!.push({ ...value, _id: id })
      return id
    },
    patch: async (id: string, value: Record<string, unknown>) => {
      for (const table of rows.values()) {
        const found = table.find((row) => row._id === id)
        if (found) {
          Object.assign(found, value)
          return
        }
      }
      throw new Error(`missing row ${id}`)
    },
    query: (tableName: string) => {
      let selected = [...(rows.get(tableName) ?? [])]
      const query = {
        withIndex: (
          _indexName: string,
          configure: (index: MemoryIndex) => unknown,
        ) => {
          const filters: IndexFilter[] = []
          const index: MemoryIndex = {
            eq: (field, value) => {
              filters.push({ field, value })
              return index
            },
          }
          configure(index)
          selected = selected.filter((row) =>
            filters.every(({ field, value }) => row[field] === value),
          )
          return query
        },
        unique: async () => selected[0] ?? null,
        take: async (count: number) => selected.slice(0, count),
      }
      return query
    },
  }
  const ctx = {
    db,
    auth: { getUserIdentity: async () => ({ tokenIdentifier: 'owner-1' }) },
    scheduler: {
      runAfter: async (...args: unknown[]) => {
        scheduled.push(args)
      },
    },
  }
  return { ctx: ctx as unknown as MutationCtx, db, rows, scheduled }
}

const hash = (value: string): string =>
  createHash('sha256').update(value).digest('hex')

const hashBlocks = (blocks: GlobalPromptBlocks) =>
  Object.fromEntries(
    GLOBAL_BLOCK_KEYS.map((key) => [key, hash(blocks[key])]),
  ) as Record<GlobalBlockKey, string>

describe('online engine-feedback review pipeline', () => {
  test('five distinct eligible prompts schedule one batch and store a review-only proposal', async () => {
    const { ctx, rows, scheduled } = createMemoryContext()
    const sessionIds = Array.from(
      { length: 5 },
      (_, index) => `session-${index}`,
    )
    for (const [index, id] of sessionIds.entries()) {
      rows.get('sessions')!.push({
        _id: id,
        prompt: `A distinct site brief ${index}`,
        status: 'preview_ready',
        userId: 'owner-1',
      })
      const result = await invokeTestHandler(submitRating, ctx, {
        sessionId: id as Id<'sessions'>,
        rating: 8,
        rationale: `Useful feedback ${index}`,
      })
      expect(result).toMatchObject({ accepted: true, duplicate: false })
      expect(scheduled).toHaveLength(index === 4 ? 1 : 0)
    }

    const claimed = (await invokeTestHandler(claimNextBatch, ctx, {})) as {
      batchId: Id<'engineFeedbackBatches'>
    } | null
    expect(claimed).not.toBeNull()
    if (claimed === null)
      throw new Error('five distinct briefs were not claimed')

    const loaded = (await invokeTestHandler(loadBatchForSynthesis, ctx, {
      batchId: claimed.batchId,
    })) as { feedback: Array<{ id: string; prompt: string }> } | null
    if (loaded === null) throw new Error('claimed batch could not be loaded')
    expect(loaded.feedback.map((item) => item.prompt)).toEqual(
      sessionIds.map((_, index) => `A distinct site brief ${index}`),
    )
    expect(new Set(loaded?.feedback.map((item) => item.prompt)).size).toBe(5)

    const beforeBlocks = { ...loadGlobalPromptBlocks() }
    const afterBlocks = {
      ...beforeBlocks,
      universal: `${beforeBlocks.universal}\n\nA reviewed candidate sentence.`,
    }
    const blockHashesBefore = hashBlocks(beforeBlocks)
    const blockHashesAfter = hashBlocks(afterBlocks)
    const result = (await invokeTestHandler(completeBatch, ctx, {
      batchId: claimed.batchId,
      beforeBlocks,
      afterBlocks,
      beforeBlockHashes: blockHashesBefore,
      afterBlockHashes: blockHashesAfter,
      sourceHashes: { 'fixture/source.ts': 'a'.repeat(64) },
      action: 'replace',
      rationale: 'Candidate based on five distinct ratings.',
      evidenceIds: loaded.feedback.map((item) => item.id),
      changes: [
        {
          blockKey: 'universal',
          text: afterBlocks.universal,
          rationale: 'Keep shared guidance evidence-linked.',
          evidenceIds: loaded.feedback.map((item) => item.id),
        },
      ],
      usageCoverage: 'unavailable',
      elapsedMs: 1,
      provider: 'fixture',
      model: 'fixture',
      attempts: [],
    })) as { status: string }
    const storedBatch = await ctx.db.get(claimed.batchId)
    expect(result).toMatchObject({ status: 'needs_review' })
    expect(storedBatch).toMatchObject({
      status: 'needs_review',
      beforeBlocks,
      afterBlocks,
      beforeBlockHashes: blockHashesBefore,
      afterBlockHashes: blockHashesAfter,
      sourceHashes: { 'fixture/source.ts': 'a'.repeat(64) },
      action: 'replace',
    })
    expect(
      rows
        .get('engineFeedbackRatings')
        ?.every((row) => row.status === 'processed'),
    ).toBe(true)
  })
})

describe('offline reviewed source promotion', () => {
  test('dry-run leaves source untouched, stale baseline is rejected, and explicit review applies only in fixture', async () => {
    const scratch = await mkdtemp(join(tmpdir(), 'ship-fast-feedback-test-'))
    try {
      const sourceRoot = join(scratch, 'source')
      for (const relative of [
        'src/features/generation/sitegen/rubric.ts',
        'src/features/generation/sitegen/faults.ts',
        'src/features/generation/sitegen/contracts.ts',
      ]) {
        const destination = join(sourceRoot, relative)
        await mkdir(join(destination, '..'), { recursive: true })
        await copyFile(join(process.cwd(), relative), destination)
      }

      const beforeBlocks = { ...loadGlobalPromptBlocks() }
      const afterBlocks = {
        ...beforeBlocks,
        universal: `${beforeBlocks.universal}\n\nA reviewed candidate sentence.`,
      }
      const evidenceId = 'fixture-rating-1'
      const proposal = {
        status: 'needs_review',
        action: 'replace',
        ratings: [{ id: evidenceId }],
        evidenceIds: [evidenceId],
        beforeBlocks,
        afterBlocks,
        beforeBlockHashes: hashBlocks(beforeBlocks),
        afterBlockHashes: hashBlocks(afterBlocks),
        // reviewed promotion only applies proposals synthesized from the
        // current synthesis sources (promote-feedback.ts stale-source guard)
        sourceHashes: await getGlobalSynthesisSourceHashes(),
        changes: [
          {
            blockKey: 'universal',
            text: afterBlocks.universal,
            rationale: 'Fixture review rationale.',
            evidenceIds: [evidenceId],
          },
        ],
      }
      const proposalPath = join(scratch, 'proposal.json')
      await writeFile(proposalPath, JSON.stringify(proposal))
      const rubricPath = join(
        sourceRoot,
        'src/features/generation/sitegen/rubric.ts',
      )
      const initialRubric = await readFile(rubricPath, 'utf8')

      const dryRun = await promoteFeedbackProposal({ proposalPath, sourceRoot })
      expect(dryRun).toMatchObject({
        status: 'dry_run',
        proposalStatus: 'needs_review',
        filesWritten: [],
      })
      expect(await readFile(rubricPath, 'utf8')).toBe(initialRubric)

      const staleBefore = {
        ...beforeBlocks,
        universal: `${beforeBlocks.universal}\nmanual source change`,
      }
      const staleProposal = {
        ...proposal,
        beforeBlocks: staleBefore,
        beforeBlockHashes: hashBlocks(staleBefore),
      }
      await writeFile(proposalPath, JSON.stringify(staleProposal))
      await expect(
        promoteFeedbackProposal({ proposalPath, sourceRoot }),
      ).rejects.toThrow(
        'stale proposal: current five-block baseline has changed',
      )
      expect(await readFile(rubricPath, 'utf8')).toBe(initialRubric)

      await writeFile(proposalPath, JSON.stringify(proposal))
      const applied = await promoteFeedbackProposal({
        proposalPath,
        sourceRoot,
        applyReviewed: true,
      })
      expect(applied).toMatchObject({
        status: 'applied',
        proposalStatus: 'needs_review',
        filesWritten: ['src/features/generation/sitegen/rubric.ts'],
      })
      expect(await readFile(rubricPath, 'utf8')).not.toBe(initialRubric)
      expect(
        await readFile(
          join(process.cwd(), 'src/features/generation/sitegen/rubric.ts'),
          'utf8',
        ),
      ).toBe(initialRubric)
    } finally {
      await rm(scratch, { recursive: true, force: true })
    }
  })
})
