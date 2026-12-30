/** Score retained, identity-checked viewport captures without regenerating sites. */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import {
  JUDGE_DIRECTIVES,
  judgeGeneratedPreview,
  type JudgeFinding,
} from '@/features/generation/server/llm-vision-judge'
import { CAPTURE_DOCUMENT_URL, DEFAULT_CAPTURE_FRAME_BUDGET } from './capture'
import { hasCompleteFrameCoverage } from './capture-evidence'
import { briefsFor } from './briefs'
import { hasCompleteCoverage, hasCompleteJudgment } from './promotion-gate'

const args = new Map(
  process.argv.slice(2).map((arg) => {
    const [key, ...value] = arg.replace(/^--/, '').split('=')
    return [key, value.join('=')]
  }),
)
const required = (name: string) => {
  const value = args.get(name)
  if (!value) throw new Error(`--${name}=<directory> is required`)
  return resolve(value)
}
const htmlDir = required('html')
const framesDir = required('frames')
const outDir = required('out')
const category = args.get('category') ?? 'landing'
const split = args.get('split') ?? 'train'
if (split !== 'train' && split !== 'holdout')
  throw new Error('--split must be train or holdout')
const samples = Number(args.get('samples') ?? '2')
const concurrency = Number(args.get('concurrency') ?? '2')
const waitMs = Number(args.get('wait-ms') ?? '0')
if (
  !Number.isInteger(samples) ||
  samples < 1 ||
  !Number.isInteger(concurrency) ||
  concurrency < 1
)
  throw new Error('samples and concurrency must be positive integers')
if (!Number.isFinite(waitMs) || waitMs < 0)
  throw new Error('wait-ms must be finite and non-negative')
const briefs = briefsFor(category)[split]
const config = { enabled: true, provider: 'wafer', model: 'Kimi-K3' } as const
const hash = (bytes: string | Uint8Array) =>
  createHash('sha256').update(bytes).digest('hex')
const sourceEvidence = Object.fromEntries(
  [
    'src/features/generation/server/llm-vision-judge.ts',
    'scripts/art-director-loop/promotion-gate.ts',
    'scripts/art-director-loop/judge-artifacts.ts',
    'scripts/art-director-loop/capture.ts',
    'scripts/art-director-loop/capture-evidence.ts',
  ].map((file) => [file, hash(readFileSync(file))]),
)
const recordOf = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

type Result = {
  briefId: string
  sample: number
  category: string
  status: 'judged' | 'capture_failed' | 'judge_skipped'
  score: number | null
  findings: JudgeFinding[]
  suggestion: string
  sourceSha256: string
  briefSha256: string
  frames: Array<{ file: string; sha256: string; width: number; height: number }>
  config: typeof config
  sourceEvidence: typeof sourceEvidence
  error?: string
}

const captureFrames = (base: string, sourceSha256: string) => {
  const raw: unknown = JSON.parse(
    readFileSync(join(framesDir, `${base}.capture.json`), 'utf8'),
  )
  if (
    !recordOf(raw) ||
    raw.status !== 'captured' ||
    raw.urlMatches !== true ||
    raw.expectedUrl !== CAPTURE_DOCUMENT_URL ||
    raw.actualUrl !== CAPTURE_DOCUMENT_URL ||
    raw.sourceSha256 !== sourceSha256 ||
    !recordOf(raw.geometry) ||
    raw.geometry.viewportWidth !== 1280 ||
    raw.geometry.viewportHeight !== 800 ||
    !recordOf(raw.geometry.fonts) ||
    raw.geometry.fonts.status !== 'loaded' ||
    raw.geometry.fonts.settled !== true ||
    !recordOf(raw.geometry.images) ||
    raw.geometry.images.pending !== 0 ||
    !recordOf(raw.geometry.reveal) ||
    raw.geometry.reveal.complete !== true ||
    !Array.isArray(raw.frames) ||
    raw.frames.length < 1 ||
    raw.frames.length > DEFAULT_CAPTURE_FRAME_BUDGET ||
    !hasCompleteFrameCoverage({
      geometry: raw.geometry,
      frameOffsets: raw.frameOffsets,
      frameViewportHeights: raw.frameViewportHeights,
      pageCoverage: raw.pageCoverage,
      frameCount: raw.frames.length,
      maxFrames: DEFAULT_CAPTURE_FRAME_BUDGET,
    })
  )
    throw new Error(
      'Capture identity, source hash, viewport, or settled-render evidence is incomplete',
    )
  const frames = raw.frames.map((value: unknown) => {
    if (!recordOf(value) || typeof value.file !== 'string')
      throw new Error('Missing captured frame path')
    const file = resolve(framesDir, value.file)
    const bytes = readFileSync(file)
    if (
      bytes.length < 24 ||
      bytes.readUInt32BE(0) !== 0x89504e47 ||
      bytes.readUInt32BE(4) !== 0x0d0a1a0a
    )
      throw new Error('Captured frame is not a PNG')
    const width = bytes.readUInt32BE(16)
    const height = bytes.readUInt32BE(20)
    const sha256 = hash(bytes)
    if (
      width !== 1280 ||
      height < 1 ||
      height > 800 ||
      value.width !== width ||
      value.height !== height ||
      value.sha256 !== sha256
    )
      throw new Error(
        'Captured frame geometry or hash does not match its evidence',
      )
    return { bytes, file, width, height, sha256 }
  })
  return frames
}

mkdirSync(outDir, { recursive: true })
const jobs = briefs.flatMap((brief) =>
  Array.from({ length: samples }, (_, sample) => ({ brief, sample })),
)
const results: Result[] = []
let cursor = 0
const run = async ({
  brief,
  sample,
}: (typeof jobs)[number]): Promise<Result> => {
  const base = `${brief.id}-s${sample}`
  const result: Result = {
    briefId: brief.id,
    sample,
    category,
    status: 'capture_failed',
    score: null,
    findings: [],
    suggestion: '',
    sourceSha256: '',
    briefSha256: hash(brief.prompt),
    frames: [],
    config,
    sourceEvidence,
  }
  try {
    const html = readFileSync(join(htmlDir, `${base}.html`))
    result.sourceSha256 = hash(html)
    const capturePath = join(framesDir, `${base}.capture.json`)
    const deadline = Date.now() + waitMs
    while (!existsSync(capturePath) && Date.now() < deadline)
      await new Promise((resolve) => setTimeout(resolve, 250))
    const frames = captureFrames(base, result.sourceSha256)
    result.frames = frames.map(({ bytes: _bytes, ...frame }) => frame)
    const destination = join(outDir, `${base}.judge.json`)
    if (args.has('resume') && existsSync(destination)) {
      const saved: unknown = JSON.parse(readFileSync(destination, 'utf8'))
      if (
        recordOf(saved) &&
        saved.status === 'judged' &&
        saved.sourceSha256 === result.sourceSha256 &&
        saved.briefSha256 === result.briefSha256 &&
        Array.isArray(saved.frames) &&
        JSON.stringify(saved.frames) === JSON.stringify(result.frames) &&
        JSON.stringify(saved.sourceEvidence) ===
          JSON.stringify(sourceEvidence) &&
        JSON.stringify(saved.config) === JSON.stringify(config) &&
        Array.isArray(saved.findings)
      ) {
        const findings = saved.findings.filter(
          (finding: unknown): finding is JudgeFinding =>
            recordOf(finding) &&
            typeof finding.directive === 'string' &&
            JUDGE_DIRECTIVES.some(
              (directive) => directive === finding.directive,
            ) &&
            (finding.verdict === 'pass' ||
              finding.verdict === 'warn' ||
              finding.verdict === 'fail') &&
            typeof finding.detail === 'string',
        )
        if (
          typeof saved.score === 'number' &&
          Number.isFinite(saved.score) &&
          saved.score >= 0 &&
          saved.score <= 10 &&
          hasCompleteJudgment(findings, JUDGE_DIRECTIVES)
        )
          return {
            ...result,
            status: 'judged',
            score: saved.score,
            findings,
            suggestion:
              typeof saved.suggestion === 'string' ? saved.suggestion : '',
          }
      }
    }
    result.status = 'judge_skipped'
    for (let attempt = 0; attempt < 2; attempt++) {
      const judged = await judgeGeneratedPreview({
        sessionId: `artifact-${split}-${base}`,
        prompt: brief.prompt,
        png: frames[0].bytes,
        belowFold: frames.slice(1).map((frame) => frame.bytes),
        config,
      })
      if (
        judged.status === 'judged' &&
        hasCompleteJudgment(judged.verdict.findings, JUDGE_DIRECTIVES)
      ) {
        result.status = 'judged'
        result.score = judged.verdict.score
        result.findings = judged.verdict.findings
        result.suggestion = judged.verdict.suggestion
        return result
      }
      result.error =
        judged.status === 'skipped'
          ? judged.reason
          : 'incomplete_directive_judgment'
    }
  } catch (error) {
    result.error = error instanceof Error ? error.message : String(error)
  }
  return result
}
const worker = async () => {
  while (cursor < jobs.length) {
    const job = jobs[cursor++]
    const result = await run(job)
    results.push(result)
    writeFileSync(
      join(outDir, `${result.briefId}-s${result.sample}.judge.json`),
      JSON.stringify(result, null, 2),
    )
    console.log(
      `[judge-artifacts] ${results.length}/${jobs.length} ${result.briefId} s${result.sample}: ${result.status} score=${result.score}${result.error ? ` ${result.error}` : ''}`,
    )
  }
}
await Promise.all(
  Array.from({ length: Math.min(concurrency, jobs.length) }, worker),
)
results.sort(
  (a, b) => a.briefId.localeCompare(b.briefId) || a.sample - b.sample,
)
const judged = results.filter((result) => result.status === 'judged')
const complete = hasCompleteCoverage(
  results,
  briefs.map((brief) => brief.id),
  samples,
  JUDGE_DIRECTIVES,
)
const meanScore = judged.length
  ? judged.reduce((sum, result) => sum + (result.score ?? 0), 0) / judged.length
  : null
const rates = Object.fromEntries(
  JUDGE_DIRECTIVES.map((directive) => [
    directive,
    judged.length
      ? judged.reduce((sum, result) => {
          const verdict = result.findings.find(
            (finding) => finding.directive === directive,
          )?.verdict
          return sum + (verdict === 'fail' ? 1 : verdict === 'warn' ? 0.5 : 0)
        }, 0) / judged.length
      : null,
  ]),
)
writeFileSync(join(outDir, 'results.json'), JSON.stringify(results, null, 2))
writeFileSync(
  join(outDir, 'report.json'),
  JSON.stringify(
    {
      category,
      split,
      samples,
      htmlDir,
      framesDir,
      config,
      sourceEvidence,
      expected: jobs.length,
      judged: judged.length,
      complete,
      meanScore,
      rates,
      results,
    },
    null,
    2,
  ),
)
console.log(
  `[judge-artifacts] complete=${complete} judged=${judged.length}/${jobs.length} mean=${meanScore}`,
)
process.exitCode = complete ? 0 : 1
