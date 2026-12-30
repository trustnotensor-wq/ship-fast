import { createHash } from 'node:crypto'
import { lstat, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

import { getGlobalSynthesisSourceHashes } from './global-synthesis'
import {
  GLOBAL_BLOCK_KEYS,
  loadGlobalPromptBlocks,
  maxGlobalBlockCharacters,
} from '../../src/shared/quality/global-synthesis'

type BlockKey = (typeof GLOBAL_BLOCK_KEYS)[number]
type Blocks = Record<BlockKey, string>
type Changes = Array<{
  blockKey: BlockKey
  text: string
  rationale: string
  evidenceIds: string[]
}>

const TARGETS: Record<BlockKey, { path: string; exportName: string }> = {
  universal: {
    path: 'src/features/generation/sitegen/rubric.ts',
    exportName: 'UNIVERSAL',
  },
  design: {
    path: 'src/features/generation/sitegen/rubric.ts',
    exportName: 'DESIGN',
  },
  mobile: {
    path: 'src/features/generation/sitegen/rubric.ts',
    exportName: 'MOBILE',
  },
  prevent: {
    path: 'src/features/generation/sitegen/faults.ts',
    exportName: 'PREVENT',
  },
  images: {
    path: 'src/features/generation/sitegen/contracts.ts',
    exportName: 'IMG_CONTRACT',
  },
}

const MAX_CHANGES = 5
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isBlockKey = (value: unknown): value is BlockKey =>
  typeof value === 'string' && GLOBAL_BLOCK_KEYS.includes(value as BlockKey)

const sha256 = (value: string): string =>
  createHash('sha256').update(value).digest('hex')

const readBlocks = (value: unknown, name: string): Blocks => {
  if (!isRecord(value)) throw new Error(`${name} must be an object`)
  const keys = Object.keys(value).sort()
  if (keys.join('\n') !== [...GLOBAL_BLOCK_KEYS].sort().join('\n'))
    throw new Error(`${name} must contain exactly the five known global blocks`)
  for (const key of GLOBAL_BLOCK_KEYS) {
    if (typeof value[key] !== 'string')
      throw new Error(`${name}.${key} must be a string`)
  }
  return Object.fromEntries(
    GLOBAL_BLOCK_KEYS.map((key) => [key, value[key]]),
  ) as Blocks
}

const hashBlocks = (blocks: Blocks): Record<BlockKey, string> =>
  Object.fromEntries(
    GLOBAL_BLOCK_KEYS.map((key) => [key, sha256(blocks[key])]),
  ) as Record<BlockKey, string>

const readHashRecord = (
  value: unknown,
  name: string,
): Record<BlockKey, string> => {
  if (!isRecord(value)) throw new Error(`${name} must be an object`)
  const keys = Object.keys(value).sort()
  if (keys.join('\n') !== [...GLOBAL_BLOCK_KEYS].sort().join('\n'))
    throw new Error(`${name} must contain exactly the five known global blocks`)
  const hashes: Record<string, string> = {}
  for (const key of GLOBAL_BLOCK_KEYS) {
    const hash = value[key]
    if (typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash))
      throw new Error(`${name}.${key} must be a SHA-256 hash`)
    hashes[key] = hash
  }
  return hashes as Record<BlockKey, string>
}

const recordsEqual = (a: Record<string, string>, b: Record<string, string>) =>
  Object.keys(a).sort().join('\n') === Object.keys(b).sort().join('\n') &&
  Object.keys(a).every((key) => a[key] === b[key])

const evidenceRecords = (
  input: Record<string, unknown>,
  proposal: Record<string, unknown>,
) => {
  const records = Array.isArray(input.ratings)
    ? input.ratings
    : Array.isArray(proposal.feedback)
      ? proposal.feedback
      : []
  const ids = new Set<string>()
  for (const record of records) {
    if (!isRecord(record)) continue
    for (const candidate of [record.id, record._id])
      if (typeof candidate === 'string' && candidate.trim()) ids.add(candidate)
  }
  if (!ids.size)
    throw new Error(
      'proposal must include source feedback records or a Convex ratings array',
    )
  return ids
}

const readChanges = (value: unknown): Changes => {
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_CHANGES)
    throw new Error(`changes must contain 1 to ${MAX_CHANGES} block updates`)
  const seen = new Set<BlockKey>()
  return value.map((item, index) => {
    if (!isRecord(item) || !isBlockKey(item.blockKey))
      throw new Error(`changes[${index}] has an unknown block key`)
    if (seen.has(item.blockKey))
      throw new Error(`changes contains duplicate block key: ${item.blockKey}`)
    seen.add(item.blockKey)
    if (typeof item.text !== 'string' || !item.text.trim())
      throw new Error(`changes[${index}].text must be nonempty`)
    if (typeof item.rationale !== 'string' || !item.rationale.trim())
      throw new Error(`changes[${index}].rationale must be nonempty`)
    if (
      !Array.isArray(item.evidenceIds) ||
      item.evidenceIds.length === 0 ||
      item.evidenceIds.some((id) => typeof id !== 'string' || !id.trim())
    )
      throw new Error(`changes[${index}].evidenceIds must be nonempty strings`)
    return {
      blockKey: item.blockKey,
      text: item.text,
      rationale: item.rationale,
      evidenceIds: item.evidenceIds as string[],
    }
  })
}

const findStaticTemplateLiteral = (
  source: string,
  exportName: string,
): { start: number; end: number } | { computed: true } => {
  const declaration = new RegExp(
    `\\bexport\\s+const\\s+${exportName}\\s*=`,
    'g',
  )
  const matches = [...source.matchAll(declaration)]
  if (matches.length !== 1)
    throw new Error(`could not uniquely locate ${exportName} declaration`)
  const expressionStart = matches[0].index! + matches[0][0].length
  let literalStart = expressionStart
  while (/\s/.test(source[literalStart] ?? '')) literalStart += 1
  const quote = source[literalStart]
  if (quote !== '`' && quote !== "'" && quote !== '"') return { computed: true }
  for (let index = literalStart + 1; index < source.length; index += 1) {
    const character = source[index]
    if (character === '\\') {
      index += 1
      continue
    }
    if (quote === '`' && character === '$' && source[index + 1] === '{')
      return { computed: true }
    if (character === quote) return { start: literalStart, end: index + 1 }
  }
  throw new Error(`unterminated string literal for ${exportName}`)
}

const safelyQuoted = (value: string): string =>
  JSON.stringify(value)
    .replaceAll('\u2028', '\\u2028')
    .replaceAll('\u2029', '\\u2029')

type PromotionChange = {
  blockKey: BlockKey
  path: string
  exportName: string
  beforeText: string
  afterText: string
  manualReviewRequired: boolean
}

export const promoteFeedbackProposal = async (input: {
  proposalPath: string
  sourceRoot?: string
  applyReviewed?: boolean
}): Promise<{
  status: 'dry_run' | 'dry_run_manual_review' | 'applied'
  proposalStatus: string
  proposalSourceHashesValidated: boolean
  targetSourceHashesPreflighted: true
  filesWritten: string[]
  changes: PromotionChange[]
}> => {
  const rawInput: unknown = JSON.parse(
    await readFile(resolve(input.proposalPath), 'utf8'),
  )
  if (!isRecord(rawInput)) throw new Error('proposal input must be an object')
  const proposal = isRecord(rawInput.batch) ? rawInput.batch : rawInput
  if (proposal.status !== 'needs_review')
    throw new Error('only a proposal with status needs_review can be promoted')
  if (proposal.action !== undefined && proposal.action !== 'replace')
    throw new Error('proposal action must be replace')

  const sourceEvidence = evidenceRecords(rawInput, proposal)
  const evidenceIds = proposal.evidenceIds
  if (
    !Array.isArray(evidenceIds) ||
    evidenceIds.length === 0 ||
    evidenceIds.some((id) => typeof id !== 'string' || !id.trim())
  )
    throw new Error('proposal evidenceIds must be nonempty strings')
  const evidenceSet = new Set(evidenceIds as string[])
  for (const id of evidenceSet)
    if (!sourceEvidence.has(id)) throw new Error(`unseen evidence ID: ${id}`)
  const changes = readChanges(proposal.changes)
  for (const change of changes) {
    for (const id of change.evidenceIds) {
      if (!evidenceSet.has(id))
        throw new Error(
          `change evidence ID is absent from proposal evidence: ${id}`,
        )
    }
  }

  const currentBlocks = { ...loadGlobalPromptBlocks() } as Blocks
  const beforeBlocks = readBlocks(proposal.beforeBlocks, 'beforeBlocks')
  const afterBlocks = readBlocks(proposal.afterBlocks, 'afterBlocks')
  const beforeHashes = readHashRecord(
    proposal.beforeBlockHashes,
    'beforeBlockHashes',
  )
  const afterHashes = readHashRecord(
    proposal.afterBlockHashes,
    'afterBlockHashes',
  )
  const currentHashes = hashBlocks(currentBlocks)
  if (!recordsEqual(beforeHashes, hashBlocks(beforeBlocks)))
    throw new Error('beforeBlockHashes do not match beforeBlocks')
  if (!recordsEqual(beforeHashes, currentHashes))
    throw new Error('stale proposal: current five-block baseline has changed')
  if (!recordsEqual(afterHashes, hashBlocks(afterBlocks)))
    throw new Error('afterBlockHashes do not match afterBlocks')

  const changesByKey = new Map(
    changes.map((change) => [change.blockKey, change]),
  )
  const actualChangedKeys = GLOBAL_BLOCK_KEYS.filter(
    (key) => beforeBlocks[key] !== afterBlocks[key],
  )
  if (
    actualChangedKeys.length !== changes.length ||
    actualChangedKeys.some((key) => !changesByKey.has(key))
  )
    throw new Error('changes do not exactly describe the five afterBlocks')
  for (const key of GLOBAL_BLOCK_KEYS) {
    if (
      afterBlocks[key].length >
      maxGlobalBlockCharacters(key, currentBlocks[key])
    )
      throw new Error(`proposed ${key} block exceeds the 1.4x baseline budget`)
    const change = changesByKey.get(key)
    if (change && change.text !== afterBlocks[key])
      throw new Error(`changes text does not match afterBlocks.${key}`)
  }

  let sourceHashesValidated = false
  if (proposal.sourceHashes !== undefined) {
    if (!isRecord(proposal.sourceHashes))
      throw new Error('sourceHashes must be a hash record')
    const currentSourceHashes = await getGlobalSynthesisSourceHashes()
    const recorded: Record<string, string> = {}
    for (const [path, hash] of Object.entries(proposal.sourceHashes)) {
      if (typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash))
        throw new Error(`sourceHashes.${path} is invalid`)
      recorded[path] = hash
    }
    if (!recordsEqual(recorded, currentSourceHashes))
      throw new Error('stale proposal: synthesis source hashes have changed')
    sourceHashesValidated = true
  }
  if (input.applyReviewed && !sourceHashesValidated)
    throw new Error(
      'reviewed promotion requires validated synthesis source hashes',
    )

  const sourceRoot = resolve(input.sourceRoot ?? process.cwd())
  const targetPaths = [
    ...new Set(changes.map((change) => TARGETS[change.blockKey].path)),
  ]
  const originals = new Map<string, string>()
  const originalHashes = new Map<string, string>()
  for (const path of targetPaths) {
    const targetPath = resolve(sourceRoot, path)
    const canonicalPath = resolve(process.cwd(), path)
    const targetStat = await lstat(targetPath)
    if (!targetStat.isFile() || targetStat.isSymbolicLink())
      throw new Error(`target must be a regular non-symlink file: ${path}`)
    const [source, canonical] = await Promise.all([
      readFile(targetPath, 'utf8'),
      readFile(canonicalPath, 'utf8'),
    ])
    if (sha256(source) !== sha256(canonical))
      throw new Error(`source root is stale for ${path}`)
    originals.set(path, source)
    originalHashes.set(path, sha256(source))
  }

  const edits: Array<{ path: string; content: string }> = []
  const diffChanges = changes.map((change): PromotionChange => {
    const target = TARGETS[change.blockKey]
    const source = originals.get(target.path)
    if (source === undefined)
      throw new Error(`target source not loaded: ${target.path}`)
    const span = findStaticTemplateLiteral(source, target.exportName)
    if ('computed' in span) {
      return {
        blockKey: change.blockKey,
        path: target.path,
        exportName: target.exportName,
        beforeText: beforeBlocks[change.blockKey],
        afterText: change.text,
        manualReviewRequired: true,
      }
    }
    const content =
      source.slice(0, span.start) +
      safelyQuoted(change.text) +
      source.slice(span.end)
    const previous = edits.find((edit) => edit.path === target.path)
    if (previous) {
      const prevSpan = findStaticTemplateLiteral(
        previous.content,
        target.exportName,
      )
      if ('computed' in prevSpan)
        throw new Error(`computed target: ${target.exportName}`)
      previous.content =
        previous.content.slice(0, prevSpan.start) +
        safelyQuoted(change.text) +
        previous.content.slice(prevSpan.end)
    } else edits.push({ path: target.path, content })
    return {
      blockKey: change.blockKey,
      path: target.path,
      exportName: target.exportName,
      beforeText: beforeBlocks[change.blockKey],
      afterText: change.text,
      manualReviewRequired: false,
    }
  })

  if (
    input.applyReviewed &&
    diffChanges.some((change) => change.manualReviewRequired)
  )
    throw new Error(
      'computed prompt block requires manual source promotion; no files were written',
    )

  if (!input.applyReviewed)
    return {
      status: diffChanges.some((change) => change.manualReviewRequired)
        ? 'dry_run_manual_review'
        : 'dry_run',
      proposalStatus: 'needs_review',
      proposalSourceHashesValidated: sourceHashesValidated,
      targetSourceHashesPreflighted: true,
      filesWritten: [],
      changes: diffChanges,
    }

  for (const path of targetPaths) {
    const targetPath = resolve(sourceRoot, path)
    const current = await readFile(targetPath, 'utf8')
    if (sha256(current) !== originalHashes.get(path))
      throw new Error(`target changed after sourcehash preflight: ${path}`)
  }

  const staged: Array<{
    path: string
    tempPath: string
    original: string
    originalHash: string
    expectedContent: string
    renamed: boolean
  }> = []
  try {
    for (const edit of edits) {
      const targetPath = resolve(sourceRoot, edit.path)
      const tempPath = `${targetPath}.promote-${process.pid}.tmp`
      await writeFile(tempPath, edit.content, { flag: 'wx' })
      staged.push({
        path: targetPath,
        tempPath,
        original: originals.get(edit.path)!,
        originalHash: originalHashes.get(edit.path)!,
        expectedContent: edit.content,
        renamed: false,
      })
    }
    for (const item of staged) {
      const current = await readFile(item.path, 'utf8')
      if (sha256(current) !== item.originalHash)
        throw new Error(`target changed before promotion rename: ${item.path}`)
      await rename(item.tempPath, item.path)
      item.renamed = true
    }
  } catch (error) {
    const rollbackFailures: string[] = []
    for (const item of staged) {
      try {
        await unlink(item.tempPath)
      } catch (cleanupError) {
        if (
          !(
            cleanupError instanceof Error &&
            'code' in cleanupError &&
            cleanupError.code === 'ENOENT'
          )
        )
          rollbackFailures.push(`${item.path} (staged file cleanup failed)`)
      }
      if (!item.renamed) continue
      const current = await readFile(item.path, 'utf8').catch(() => undefined)
      if (current !== item.expectedContent) {
        rollbackFailures.push(
          `${item.path} (changed after promotion; preserved)`,
        )
        continue
      }
      const rollbackPath = `${item.path}.rollback-${process.pid}.tmp`
      try {
        await writeFile(rollbackPath, item.original, { flag: 'wx' })
        await rename(rollbackPath, item.path)
      } catch {
        await unlink(rollbackPath).catch(() => undefined)
        rollbackFailures.push(`${item.path} (rollback write failed)`)
      }
    }
    const cause = error instanceof Error ? error.message : String(error)
    if (rollbackFailures.length)
      throw new Error(
        `promotion failed: ${cause}; rollback incomplete: ${rollbackFailures.join(', ')}`,
      )
    throw error
  }

  return {
    status: 'applied',
    proposalStatus: 'needs_review',
    proposalSourceHashesValidated: sourceHashesValidated,
    targetSourceHashesPreflighted: true,
    filesWritten: edits.map((edit) => edit.path),
    changes: diffChanges,
  }
}

const run = async (): Promise<void> => {
  let proposalPath: string | undefined
  let sourceRoot: string | undefined
  let applyReviewed = false
  for (const arg of Bun.argv.slice(2)) {
    if (arg === '--apply-reviewed') applyReviewed = true
    else if (arg.startsWith('--proposal='))
      proposalPath = arg.slice('--proposal='.length)
    else if (arg.startsWith('--source-root='))
      sourceRoot = arg.slice('--source-root='.length)
    else throw new Error(`unknown option: ${arg}`)
  }
  if (!proposalPath)
    throw new Error(
      'usage: bun scripts/art-director-loop/promote-feedback.ts --proposal=<proposal.json> [--source-root=<repo>] [--apply-reviewed]',
    )
  const result = await promoteFeedbackProposal({
    proposalPath,
    ...(sourceRoot ? { sourceRoot } : {}),
    ...(applyReviewed ? { applyReviewed: true } : {}),
  })
  console.log(JSON.stringify(result, null, 2))
}

if (import.meta.main)
  run().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  })
