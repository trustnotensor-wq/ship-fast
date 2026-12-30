import { createHash } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'

import {
  GlobalSynthesisError,
  GLOBAL_BLOCK_KEYS,
  getGlobalSynthesisSourceHashes,
  loadGlobalPromptBlocks,
  synthesizeGlobalBlocks,
  type GlobalBlockKey,
  type GlobalPromptBlocks,
  type SynthesisFeedback,
  type SynthesisHistoryEntry,
} from './global-synthesis'

type CliOptions = {
  feedbackPath: string
  outDir: string
  batchSizes: number[]
  repeats: number
}

const parseArgs = (args: string[]): CliOptions => {
  const values = Object.fromEntries(
    args
      .filter((arg) => arg.startsWith('--'))
      .map((arg) => {
        const equalAt = arg.indexOf('=')
        if (equalAt < 0)
          throw new Error(`expected --key=value, received ${arg}`)
        return [arg.slice(2, equalAt), arg.slice(equalAt + 1)]
      }),
  )
  const feedbackPath = values.feedback
  const outDir = values.out
  if (!feedbackPath || !outDir)
    throw new Error(
      'usage: bun scripts/art-director-loop/compare-synthesis-cadence.ts --feedback=<JSON> --out=<dir> [--batch-sizes=1,5,10] [--repeats=2]',
    )
  const batchSizes = (values['batch-sizes'] ?? '1,5,10')
    .split(',')
    .map((value) => Number(value.trim()))
  const repeats = Number(values.repeats ?? '2')
  if (
    !batchSizes.length ||
    batchSizes.some((value) => !Number.isInteger(value) || value < 1) ||
    new Set(batchSizes).size !== batchSizes.length
  ) {
    throw new Error('--batch-sizes must be unique positive integers')
  }
  if (!Number.isInteger(repeats) || repeats < 1 || repeats > 2)
    throw new Error('--repeats must be 1 or 2 (repeat 2 reverses order)')
  return { feedbackPath, outDir, batchSizes, repeats }
}

const sha256 = (value: string): string =>
  createHash('sha256').update(value).digest('hex')

const validateFeedbackCorpus = (value: unknown): SynthesisFeedback[] => {
  if (!Array.isArray(value) || value.length < 2)
    throw new Error('feedback file must contain at least two feedback records')
  const ids = new Set<string>()
  return value.map((record, index) => {
    if (typeof record !== 'object' || record === null || Array.isArray(record))
      throw new Error(`feedback row ${index} must be an object`)
    const candidate = record as Partial<SynthesisFeedback>
    if (
      typeof candidate.id !== 'string' ||
      !candidate.id.trim() ||
      ids.has(candidate.id) ||
      typeof candidate.prompt !== 'string' ||
      !candidate.prompt.trim() ||
      typeof candidate.score !== 'number' ||
      !Number.isFinite(candidate.score) ||
      !Array.isArray(candidate.findings) ||
      typeof candidate.suggestion !== 'string' ||
      !candidate.suggestion.trim() ||
      typeof candidate.source !== 'string' ||
      !candidate.source.trim()
    ) {
      throw new Error(
        `feedback row ${index} has invalid required fields or duplicate ID`,
      )
    }
    if (
      candidate.findings.some(
        (finding) =>
          typeof finding.directive !== 'string' ||
          typeof finding.verdict !== 'string' ||
          typeof finding.detail !== 'string',
      )
    ) {
      throw new Error(`feedback row ${index} contains an invalid finding`)
    }
    ids.add(candidate.id)
    return candidate as SynthesisFeedback
  })
}

const writeJson = async (path: string, value: unknown): Promise<void> => {
  await Bun.write(path, `${JSON.stringify(value, null, 2)}\n`)
}

const blockLengths = (
  blocks: GlobalPromptBlocks,
): Record<GlobalBlockKey, number> =>
  Object.fromEntries(
    GLOBAL_BLOCK_KEYS.map((key) => [key, blocks[key].length]),
  ) as Record<GlobalBlockKey, number>

const promptCharacters = (blocks: GlobalPromptBlocks): number =>
  GLOBAL_BLOCK_KEYS.reduce((total, key) => total + blocks[key].length, 0)

const blockHashes = (
  blocks: GlobalPromptBlocks,
): Record<GlobalBlockKey, string> =>
  Object.fromEntries(
    GLOBAL_BLOCK_KEYS.map((key) => [key, sha256(blocks[key])]),
  ) as Record<GlobalBlockKey, string>

const runArm = async (input: {
  batchSize: number
  repeat: number
  feedback: SynthesisFeedback[]
  baselineBlocks: GlobalPromptBlocks
  outDir: string
  sourceHashes: Record<string, string>
}): Promise<Record<string, unknown>> => {
  const armDir = resolve(
    input.outDir,
    `batch-${input.batchSize}-repeat-${input.repeat}`,
  )
  await mkdir(armDir, { recursive: true })
  const orderedFeedback =
    input.repeat === 2 ? [...input.feedback].reverse() : [...input.feedback]
  const currentBlocks = { ...input.baselineBlocks }
  const history: SynthesisHistoryEntry[] = []
  const batchRows: Array<Record<string, unknown>> = []
  const startedAt = Date.now()
  let calls = 0
  let status: 'complete' | 'incomplete' = 'complete'

  for (
    let offset = 0, batchIndex = 0;
    offset < orderedFeedback.length;
    offset += input.batchSize, batchIndex++
  ) {
    const batch = orderedFeedback.slice(offset, offset + input.batchSize)
    const before = { ...currentBlocks }
    const beforeHashes = blockHashes(before)
    const beforeLengths = blockLengths(before)
    const batchDir = resolve(
      armDir,
      `batch-${String(batchIndex + 1).padStart(2, '0')}`,
    )
    await mkdir(batchDir, { recursive: true })
    const promptPath = resolve(batchDir, 'prompt.txt')
    const resultPath = resolve(batchDir, 'result.json')

    try {
      const result = await synthesizeGlobalBlocks({
        currentBlocks: before,
        baselineBlocks: input.baselineBlocks,
        feedback: batch,
        history,
      })
      calls += result.attempts.length
      for (const change of result.changes)
        currentBlocks[change.blockKey] = change.text
      const afterHashes = blockHashes(currentBlocks)
      const afterLengths = blockLengths(currentBlocks)
      const changedKeys = GLOBAL_BLOCK_KEYS.filter(
        (key) => beforeHashes[key] !== afterHashes[key],
      )
      const changeId = `b${input.batchSize}-r${input.repeat}-n${batchIndex + 1}`
      const historyEntry: SynthesisHistoryEntry = {
        changeId,
        blockKeys: changedKeys,
        evidenceIds: result.evidenceIds,
        action: result.action,
        rationale: result.rationale,
        fromHashes: Object.fromEntries(
          changedKeys.map((key) => [key, beforeHashes[key]]),
        ),
        toHashes: Object.fromEntries(
          changedKeys.map((key) => [key, afterHashes[key]]),
        ),
      }
      history.push(historyEntry)
      await Bun.write(promptPath, result.prompt)
      const row = {
        batchIndex: batchIndex + 1,
        feedbackIds: batch.map((item) => item.id),
        feedbackRange: [offset, offset + batch.length],
        action: result.action,
        rationale: result.rationale,
        evidenceIds: result.evidenceIds,
        changes: result.changes,
        beforeBlocks: before,
        afterBlocks: { ...currentBlocks },
        beforeBlockLengths: beforeLengths,
        afterBlockLengths: afterLengths,
        beforePromptCharacters: promptCharacters(before),
        afterPromptCharacters: promptCharacters(currentBlocks),
        beforeBlockHashes: beforeHashes,
        afterBlockHashes: afterHashes,
        sourceHashes: input.sourceHashes,
        provider: result.provider,
        model: result.model,
        usage: result.usage,
        usageCoverage: result.usageCoverage,
        elapsedMs: result.elapsedMs,
        providerAttempts: result.attempts,
        rawResponse: result.rawResponse,
      }
      await writeJson(resultPath, row)
      batchRows.push({
        batchIndex: batchIndex + 1,
        feedbackIds: batch.map((item) => item.id),
        action: result.action,
        changedKeys,
        beforeBlockLengths: beforeLengths,
        afterBlockLengths: afterLengths,
        beforeBlockHashes: beforeHashes,
        afterBlockHashes: afterHashes,
        usage: result.usage,
        usageCoverage: result.usageCoverage,
        elapsedMs: result.elapsedMs,
        attempts: result.attempts.length,
      })
      console.log(
        `[synthesis] batch=${input.batchSize}/repeat-${input.repeat}/${batchIndex + 1} status=complete feedback=${batch.length} action=${result.action} changed=${changedKeys.length} calls=${result.attempts.length} elapsedMs=${result.elapsedMs}`,
      )
    } catch (error) {
      const synthesisError =
        error instanceof GlobalSynthesisError ? error : undefined
      calls += synthesisError?.attempts.length ?? 0
      status = 'incomplete'
      const failure = {
        batchIndex: batchIndex + 1,
        feedbackIds: batch.map((item) => item.id),
        error: String(error),
        elapsedMs: synthesisError?.elapsedMs,
        providerAttempts: synthesisError?.attempts,
        usageCoverage: synthesisError?.attempts?.some(
          (attempt) => attempt.usage,
        )
          ? 'partial-or-reported-per-attempt'
          : 'unavailable',
        rawResponse: synthesisError?.rawResponse,
        beforeBlocks: before,
        beforeBlockLengths: beforeLengths,
        beforePromptCharacters: promptCharacters(before),
        beforeBlockHashes: beforeHashes,
        sourceHashes: input.sourceHashes,
      }
      if (synthesisError) await Bun.write(promptPath, synthesisError.prompt)
      await writeJson(resultPath, failure)
      batchRows.push(failure)
      console.log(
        `[synthesis] batch=${input.batchSize}/repeat-${input.repeat}/${batchIndex + 1} status=incomplete feedback=${batch.length} calls=${synthesisError?.attempts.length ?? 0} error=${String(error).slice(0, 180)}`,
      )
      break
    }
  }

  const final = {
    batchSize: input.batchSize,
    repeat: input.repeat,
    inputFeedbackIds: input.feedback.map((item) => item.id),
    processingFeedbackIds: orderedFeedback.map((item) => item.id),
    status,
    requestedSteps: Math.ceil(input.feedback.length / input.batchSize),
    completedSteps: batchRows.filter((row) => 'action' in row).length,
    providerAttempts: calls,
    initialBlocks: input.baselineBlocks,
    finalBlocks: currentBlocks,
    initialBlockLengths: blockLengths(input.baselineBlocks),
    finalBlockLengths: blockLengths(currentBlocks),
    initialPromptCharacters: promptCharacters(input.baselineBlocks),
    finalPromptCharacters: promptCharacters(currentBlocks),
    initialBlockHashes: blockHashes(input.baselineBlocks),
    finalBlockHashes: blockHashes(currentBlocks),
    sourceHashes: input.sourceHashes,
    elapsedMs: Date.now() - startedAt,
    batches: batchRows,
  }
  await writeJson(resolve(armDir, 'arm-report.json'), final)
  return final
}

const main = async (): Promise<void> => {
  const options = parseArgs(Bun.argv.slice(2))
  const feedbackPath = resolve(options.feedbackPath)
  const outDir = resolve(options.outDir)
  const rawFeedback = await Bun.file(feedbackPath).json()
  const feedback = validateFeedbackCorpus(rawFeedback)
  const baselineBlocks = loadGlobalPromptBlocks()
  const sourceHashes = await getGlobalSynthesisSourceHashes()
  await mkdir(outDir, { recursive: true })
  await writeJson(resolve(outDir, 'input-manifest.json'), {
    feedbackPath,
    feedbackSha256: sha256(JSON.stringify(feedback)),
    feedbackIds: feedback.map((item) => item.id),
    feedbackCount: feedback.length,
    batchSizes: options.batchSizes,
    repeats: options.repeats,
    sourceHashes,
    initialBlocks: baselineBlocks,
    initialBlockLengths: blockLengths(baselineBlocks),
    initialPromptCharacters: promptCharacters(baselineBlocks),
    initialBlockHashes: blockHashes(baselineBlocks),
    note: 'Exploratory prompt-synthesis cadence comparison; no quality claim is inferred from text changes or block lengths.',
  })

  const queuedArms = options.batchSizes.flatMap((batchSize) =>
    Array.from({ length: options.repeats }, (_, index) => ({
      batchSize,
      repeat: index + 1,
    })),
  )
  const armReports: Array<Record<string, unknown>> = []
  for (let offset = 0; offset < queuedArms.length; offset += 2) {
    const wave = queuedArms.slice(offset, offset + 2)
    const reports = await Promise.all(
      wave.map((arm) =>
        runArm({
          ...arm,
          feedback,
          baselineBlocks,
          outDir,
          sourceHashes,
        }),
      ),
    )
    armReports.push(...reports)
    await writeJson(resolve(outDir, 'progress.json'), {
      completedArms: armReports.length,
      requestedArms: queuedArms.length,
      arms: armReports,
    })
  }
  const allComplete =
    armReports.length === queuedArms.length &&
    armReports.every((arm) => arm.status === 'complete')
  await writeJson(resolve(outDir, 'report.json'), {
    status: allComplete ? 'complete' : 'incomplete',
    feedbackCount: feedback.length,
    batchSizes: options.batchSizes,
    repeats: options.repeats,
    requestedArms: queuedArms.length,
    completedArms: armReports.length,
    totalProviderAttempts: armReports.reduce(
      (total, arm) => total + Number(arm.providerAttempts ?? 0),
      0,
    ),
    sourceHashes,
    arms: armReports,
    interpretation:
      'This report records synthesis behavior and provenance only. It does not establish website-quality improvement or identify an optimal cadence.',
  })
  if (!allComplete) process.exitCode = 1
}

main().catch((error) => {
  console.error(String(error))
  process.exitCode = 1
})
