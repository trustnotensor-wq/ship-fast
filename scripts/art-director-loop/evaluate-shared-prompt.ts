import { createHash } from 'node:crypto'
import { mkdir, readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'

import {
  JUDGE_DIRECTIVES,
  judgeGeneratedPreview,
} from '@/features/generation/server/llm-vision-judge'
import {
  BASE_SHARED_PROMPT_BLOCKS,
  type SharedPromptOverrides,
} from '@/features/generation/sitegen/shared-prompt'
import { hasCompleteCoverage, hasCompleteJudgment } from './promotion-gate'
import { captureArtifact, DEFAULT_CAPTURE_FRAME_BUDGET } from './capture'
import {
  hasCompleteFrameCoverage,
  isCanonicalCaptureDocument,
} from './capture-evidence'
import { generateHomepage } from './generate'
import { getGlobalSynthesisSourceHashes } from './global-synthesis'
import { loadReviewedFeedbackOverrides } from './feedback-proposal-overrides'

type Brief = { id: string; prompt: string; siteKind?: string }
type Status =
  | 'judged'
  | 'generation_failed'
  | 'capture_failed'
  | 'judge_skipped'
  | 'judge_incomplete'
type EvalResult = {
  briefId: string
  sample: number
  siteKind?: string
  promptSha256: string
  status: Status
  score: number | null
  findings: Array<{ directive: string; verdict: string; detail: string }>
  suggestion: string
  generationMs?: number
  htmlPath?: string
  sourceSha256: string
  captureManifestPath: string
  capture?: unknown
  frames: Array<{ file: string; sha256: string; width: number; height: number }>
  judgeUsage?: { promptTokens: number; completionTokens: number }
  error?: string
}

const hash = (value: string | Uint8Array): string =>
  createHash('sha256').update(value).digest('hex')

const parseArgs = (argv: string[]) => {
  const values = new Map<string, string>()
  const flags = new Set<string>()
  for (const arg of argv) {
    if (!arg.startsWith('--')) continue
    const equalAt = arg.indexOf('=')
    if (equalAt < 0) flags.add(arg.slice(2))
    else values.set(arg.slice(2, equalAt), arg.slice(equalAt + 1))
  }
  const briefs = values.get('briefs')
  const out = values.get('out')
  if (!briefs || !out)
    throw new Error(
      'usage: bun scripts/art-director-loop/evaluate-shared-prompt.ts --briefs=<JSON-array-or-file> --out=<dir> [--blocks=<JSON-object-or-file> | --reviewed-feedback-proposal=<file>] [--samples=1] [--concurrency=2] [--generation-retries=0..2] [--judge-retries=0..1] [--fanout]',
    )
  const samples = Number(values.get('samples') ?? '1')
  const reviewedFeedbackProposal = values.get('reviewed-feedback-proposal')
  const generationRetries = Number(values.get('generation-retries') ?? '2')
  const judgeRetries = Number(values.get('judge-retries') ?? '1')
  if (values.has('blocks') && reviewedFeedbackProposal)
    throw new Error(
      '--blocks and --reviewed-feedback-proposal are mutually exclusive',
    )
  const concurrency = Number(values.get('concurrency') ?? '2')
  if (!Number.isInteger(samples) || samples < 1)
    throw new Error('--samples must be a positive integer')
  if (!Number.isInteger(concurrency) || concurrency < 1)
    throw new Error('--concurrency must be a positive integer')
  if (
    !Number.isInteger(generationRetries) ||
    generationRetries < 0 ||
    generationRetries > 2
  )
    throw new Error('--generation-retries must be an integer from 0 to 2')
  if (!Number.isInteger(judgeRetries) || judgeRetries < 0 || judgeRetries > 1)
    throw new Error('--judge-retries must be 0 or 1')
  return {
    briefs,
    blocks: values.get('blocks'),
    reviewedFeedbackProposal,
    out,
    samples,
    concurrency,
    fanout: flags.has('fanout'),
    generationRetries,
    judgeRetries,
  }
}

const readJsonInput = async (input: string): Promise<unknown> => {
  const trimmed = input.trim()
  if (trimmed.startsWith('{') || trimmed.startsWith('['))
    return JSON.parse(trimmed)
  return Bun.file(resolve(input)).json()
}

const validateBriefs = (value: unknown): Brief[] => {
  if (!Array.isArray(value) || value.length === 0)
    throw new Error('--briefs must resolve to a nonempty JSON array')
  const ids = new Set<string>()
  return value.map((item, index) => {
    if (typeof item !== 'object' || item === null || Array.isArray(item))
      throw new Error(`brief ${index} must be an object`)
    const brief = item as Partial<Brief>
    if (
      typeof brief.id !== 'string' ||
      !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(brief.id) ||
      ids.has(brief.id) ||
      typeof brief.prompt !== 'string' ||
      !brief.prompt.trim() ||
      (brief.siteKind !== undefined && typeof brief.siteKind !== 'string')
    )
      throw new Error(`brief ${index} has an invalid ID, prompt, or siteKind`)
    ids.add(brief.id)
    return brief as Brief
  })
}

const validateBlocks = (value: unknown): SharedPromptOverrides => {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    throw new Error('--blocks must resolve to a JSON object')
  const expected = Object.keys(BASE_SHARED_PROMPT_BLOCKS).sort()
  const actual = Object.keys(value).sort()
  if (JSON.stringify(expected) !== JSON.stringify(actual))
    throw new Error(`--blocks keys must be exactly: ${expected.join(', ')}`)
  const blocks = value as Record<string, unknown>
  for (const key of expected) {
    if (typeof blocks[key] !== 'string' || !blocks[key].trim())
      throw new Error(`--blocks.${key} must be a nonempty string`)
  }
  return blocks as SharedPromptOverrides
}

const writeJson = async (path: string, value: unknown): Promise<void> => {
  await Bun.write(path, `${JSON.stringify(value, null, 2)}\n`)
}

const main = async (): Promise<void> => {
  const options = parseArgs(Bun.argv.slice(2))
  const briefs = validateBriefs(await readJsonInput(options.briefs))
  const blocks = options.reviewedFeedbackProposal
    ? await loadReviewedFeedbackOverrides(options.reviewedFeedbackProposal)
    : options.blocks
      ? validateBlocks(await readJsonInput(options.blocks))
      : { ...BASE_SHARED_PROMPT_BLOCKS }
  const outDir = resolve(options.out)
  const htmlDir = join(outDir, 'html')
  const framesDir = join(outDir, 'captures')
  const judgeDir = join(outDir, 'judgments')
  await Promise.all(
    [outDir, htmlDir, framesDir, judgeDir].map((path) =>
      mkdir(path, { recursive: true }),
    ),
  )
  const sourceHashes = {
    ...(await getGlobalSynthesisSourceHashes()),
    'scripts/art-director-loop/evaluate-shared-prompt.ts': hash(
      await readFile('scripts/art-director-loop/evaluate-shared-prompt.ts'),
    ),
    'scripts/art-director-loop/capture.ts': hash(
      await readFile('scripts/art-director-loop/capture.ts'),
    ),
    'scripts/art-director-loop/generate.ts': hash(
      await readFile('scripts/art-director-loop/generate.ts'),
    ),
    'scripts/art-director-loop/promotion-gate.ts': hash(
      await readFile('scripts/art-director-loop/promotion-gate.ts'),
    ),
    'src/features/generation/server/llm-vision-judge.ts': hash(
      await readFile('src/features/generation/server/llm-vision-judge.ts'),
    ),
  }
  const config = { enabled: true, provider: 'wafer', model: 'Kimi-K3' } as const
  const jobCount = briefs.length * options.samples
  const briefHash = hash(JSON.stringify(briefs))
  const blocksHash = hash(JSON.stringify(blocks))
  await writeJson(join(outDir, 'input-manifest.json'), {
    briefsHash: briefHash,
    briefs: briefs.map((brief) => ({
      id: brief.id,
      siteKind: brief.siteKind,
      promptSha256: hash(brief.prompt),
    })),
    samples: options.samples,
    concurrency: options.concurrency,
    fanout: options.fanout,
    blocksHash,
    blocks,
    feedbackProposal: options.reviewedFeedbackProposal
      ? {
          status: 'needs_review',
          reviewedForThisEvaluation: true,
          globallyPromoted: false,
        }
      : null,
    sourceHashes,
    judgeConfig: config,
    expected: jobCount,
  })

  const jobs = briefs.flatMap((brief) =>
    Array.from({ length: options.samples }, (_, sample) => ({ brief, sample })),
  )
  const results: EvalResult[] = []
  let cursor = 0
  const run = async ({
    brief,
    sample,
  }: (typeof jobs)[number]): Promise<EvalResult> => {
    const stem = `${brief.id}-s${sample}`
    const htmlPath = join(htmlDir, `${stem}.html`)
    const captureManifestPath = join(framesDir, `${stem}.capture.json`)
    const row: EvalResult = {
      briefId: brief.id,
      sample,
      ...(brief.siteKind ? { siteKind: brief.siteKind } : {}),
      promptSha256: hash(brief.prompt),
      status: 'generation_failed',
      score: null,
      findings: [],
      suggestion: '',
      sourceSha256: '',
      captureManifestPath,
      frames: [],
    }
    try {
      const generated = await generateHomepage(
        brief.prompt,
        {
          categoryOverrides: {},
          sharedPromptOverrides: blocks,
          fanout: options.fanout,
        },
        { maxRetries: options.generationRetries },
      )
      if (!generated.ok) {
        row.error = generated.error
        await writeJson(captureManifestPath, {
          status: 'generation_failed',
          briefId: brief.id,
          sample,
          promptSha256: row.promptSha256,
          error: generated.error,
        })
        return row
      }
      row.generationMs = generated.wallMs
      row.sourceSha256 = hash(generated.html)
      row.htmlPath = htmlPath
      await Bun.write(htmlPath, generated.html)
      row.status = 'capture_failed'
      const capture = await captureArtifact(
        generated.html,
        DEFAULT_CAPTURE_FRAME_BUDGET,
      )
      const frames = await Promise.all(
        capture.frames.map(async (frame, index) => {
          const file = `${stem}-f${index}.png`
          const path = join(framesDir, file)
          await Bun.write(path, frame.bytes)
          return {
            file,
            sha256: hash(frame.bytes),
            width: frame.width,
            height: frame.height,
            physicalWidth: frame.physicalWidth,
            physicalHeight: frame.physicalHeight,
          }
        }),
      )
      row.frames = frames.map(
        ({
          physicalWidth: _physicalWidth,
          physicalHeight: _physicalHeight,
          ...frame
        }) => frame,
      )
      const captureEvidence = {
        sourceSha256: capture.sourceSha256,
        expectedUrl: capture.expectedUrl,
        actualUrl: capture.actualUrl,
        urlMatches: capture.urlMatches,
        geometry: capture.geometry,
        frameOffsets: capture.frameOffsets,
        frameViewportHeights: capture.frameViewportHeights,
        pageCoverage: capture.pageCoverage,
        frames,
      }
      row.capture = captureEvidence
      if (
        !isCanonicalCaptureDocument(capture.expectedUrl, capture.actualUrl) ||
        !capture.urlMatches ||
        capture.sourceSha256 !== row.sourceSha256 ||
        capture.frames.length < 1 ||
        !hasCompleteFrameCoverage({
          geometry: capture.geometry,
          frameOffsets: capture.frameOffsets,
          frameViewportHeights: capture.frameViewportHeights,
          pageCoverage: capture.pageCoverage,
          frameCount: capture.frames.length,
          maxFrames: DEFAULT_CAPTURE_FRAME_BUDGET,
        })
      ) {
        row.error = 'capture identity or full-page coverage incomplete'
        await writeJson(captureManifestPath, {
          status: 'capture_failed',
          briefId: brief.id,
          sample,
          ...captureEvidence,
          error: row.error,
        })
        return row
      }
      await writeJson(captureManifestPath, {
        status: 'captured',
        briefId: brief.id,
        sample,
        ...captureEvidence,
      })
      row.status = 'judge_skipped'
      let judged = await judgeGeneratedPreview({
        sessionId: `global-prompt-${brief.id}-s${sample}`,
        prompt: brief.prompt,
        png: capture.frames[0]!.bytes,
        belowFold: capture.frames.slice(1).map((frame) => frame.bytes),
        config,
      })
      if (judged.status === 'skipped' && options.judgeRetries > 0) {
        row.error = judged.reason
        judged = await judgeGeneratedPreview({
          sessionId: `global-prompt-${brief.id}-s${sample}-retry`,
          prompt: brief.prompt,
          png: capture.frames[0]!.bytes,
          belowFold: capture.frames.slice(1).map((frame) => frame.bytes),
          config,
        })
      }
      if (judged.status === 'skipped') {
        row.error = judged.reason
        return row
      }
      row.findings = judged.verdict.findings
      row.suggestion = judged.verdict.suggestion
      row.score = judged.verdict.score
      row.judgeUsage = {
        promptTokens: judged.verdict.promptTokens,
        completionTokens: judged.verdict.completionTokens,
      }
      row.status = hasCompleteJudgment(row.findings, JUDGE_DIRECTIVES)
        ? 'judged'
        : 'judge_incomplete'
      if (row.status === 'judge_incomplete')
        row.error =
          'judge did not return exactly one canonical finding per directive'
      return row
    } catch (error) {
      row.error = error instanceof Error ? error.message : String(error)
      if (row.status !== 'capture_failed' && !row.htmlPath)
        row.status = 'generation_failed'
      else if (row.status !== 'judge_skipped') row.status = 'capture_failed'
      try {
        await writeJson(captureManifestPath, {
          status: row.status,
          briefId: brief.id,
          sample,
          promptSha256: row.promptSha256,
          sourceSha256: row.sourceSha256,
          error: row.error,
        })
      } catch {}
      return row
    }
  }

  const worker = async () => {
    while (cursor < jobs.length) {
      const job = jobs[cursor++]!
      const result = await run(job)
      results.push(result)
      await writeJson(
        join(judgeDir, `${result.briefId}-s${result.sample}.json`),
        result,
      )
      await writeJson(join(outDir, 'progress.json'), {
        completed: results.length,
        expected: jobCount,
        latest: {
          briefId: result.briefId,
          sample: result.sample,
          status: result.status,
          score: result.score,
          error: result.error,
        },
      })
      console.log(
        `[shared-prompt-eval] ${results.length}/${jobCount} ${result.briefId} s${result.sample} ${result.status} score=${result.score}`,
      )
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(options.concurrency, jobs.length) }, worker),
  )

  results.sort(
    (a, b) => a.briefId.localeCompare(b.briefId) || a.sample - b.sample,
  )
  const coverage = hasCompleteCoverage(
    results,
    briefs.map((brief) => brief.id),
    options.samples,
    JUDGE_DIRECTIVES,
  )
  const complete = coverage
  const judgedRows = results.filter((result) => result.status === 'judged')
  const meanScore = judgedRows.length
    ? judgedRows.reduce((total, result) => total + (result.score ?? 0), 0) /
      judgedRows.length
    : null
  const rates = Object.fromEntries(
    JUDGE_DIRECTIVES.map((directive) => [
      directive,
      judgedRows.length
        ? judgedRows.reduce((total, result) => {
            const verdict = result.findings.find(
              (finding) => finding.directive === directive,
            )?.verdict
            return (
              total + (verdict === 'fail' ? 1 : verdict === 'warn' ? 0.5 : 0)
            )
          }, 0) / judgedRows.length
        : null,
    ]),
  )
  const bySiteKind = Object.fromEntries(
    [...new Set(briefs.map((brief) => brief.siteKind ?? 'unspecified'))].map(
      (kind) => {
        const rows = judgedRows.filter(
          (result) => (result.siteKind ?? 'unspecified') === kind,
        )
        return [
          kind,
          {
            expected:
              briefs.filter(
                (brief) => (brief.siteKind ?? 'unspecified') === kind,
              ).length * options.samples,
            judged: rows.length,
            meanScore: rows.length
              ? rows.reduce((total, result) => total + (result.score ?? 0), 0) /
                rows.length
              : null,
          },
        ]
      },
    ),
  )
  await writeJson(join(outDir, 'results.json'), results)
  await writeJson(join(outDir, 'report.json'), {
    status: complete ? 'complete' : 'incomplete',
    blocksHash,
    briefsHash: briefHash,
    sourceHashes,
    judgeConfig: config,
    expected: jobCount,
    judged: judgedRows.length,
    complete,
    meanScore,
    rates,
    bySiteKind,
    warnings:
      judgedRows.length !== results.length
        ? [
            'Mean and rates use judged rows only; incomplete coverage prevents comparison.',
          ]
        : [],
    results,
  })
  if (!complete) process.exitCode = 1
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
})
