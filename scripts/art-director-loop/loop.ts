/**
 * art-director-loop — playground for a closed feedback loop on ONE rubric
 * category entry (HERO PATTERN / DO / DON'T in sitegen/rubric.ts):
 *
 *   generate (real path, category override) → capture 3 screens (Browserless)
 *     → Kimi judge v2 → Kimi rewrites ONE field of the category entry aimed at
 *       the worst directive → screen vs a fresh incumbent → confirm on fresh
 *       sites → holdout briefs of the same category.
 *
 *   bun --env-file=.env.local scripts/art-director-loop/loop.ts \
 *     [--category=landing] [--iterations=4] [--samples=2] [--concurrency=4] \
 *     [--target-drop=0.15] [--mean-tolerance=0.25] [--holdout] \
 *     [--overrides=<json file to start from>] [--only=<brief id substring>] \
 *     [--provider=wafer|moonshot] [--out=<dir>]
 *
 * Only sites whose generation actually used --category count (sitegen's
 * category is an LLM decision). Everything lands in --out: per-site HTML,
 * screens, judgments, each edit with its measured rates, report.json and
 * best-overrides.json. Nothing in the product is modified — promotion of an
 * edit into rubric.ts is a separate, reviewed commit.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import {
  JUDGE_DIRECTIVES,
  judgeGeneratedPreview,
  normalizeDirective,
  type JudgeDirectiveId,
  type JudgeFinding,
} from '@/features/generation/server/llm-vision-judge'
import {
  CATEGORIES,
  type Category,
  type CategoryOverrides,
} from '@/features/generation/sitegen/rubric'
import { briefsFor, type Brief } from './briefs'
import { captureFrames } from './capture'
import { generateHomepage } from './generate'
import {
  hasCompleteCoverage as hasCoverage,
  hasCompleteJudgment,
  promotionStatus,
  validatePromotionThresholds,
  type PromotionStatus,
} from './promotion-gate'
import {
  describeEdit,
  proposeCategoryEdit,
  type CategoryEdit,
  type JudgedSample,
} from './distill'

const args = new Map(
  process.argv.slice(2).map((a) => {
    const [k, ...rest] = a.replace(/^--/, '').split('=')
    return [k, rest.join('=')]
  }),
)
const category = args.get('category') ?? 'landing'
const iterations = Number(args.get('iterations') ?? '4')
const samples = Number(args.get('samples') ?? '2')
const concurrency = Number(args.get('concurrency') ?? '4')
const targetRateDrop = Number(args.get('target-drop') ?? '0.15')
const meanTolerance = Number(args.get('mean-tolerance') ?? '0.25')
const thresholdValidation = validatePromotionThresholds(
  targetRateDrop,
  meanTolerance,
)
if (!thresholdValidation.valid) {
  throw new Error(`Unsafe evaluation thresholds: ${thresholdValidation.reason}`)
}
const runHoldout = args.has('holdout')
const only = args.get('only') ?? ''
// engine A/B arm: --fanout runs the experimental parallel part generation
const fanout = args.has('fanout')
// Kimi K3 via Wafer by default: the Kimi coding key has a 5-hour quota that a
// loop exhausts (http_403 access_terminated_error); Wafer serves the same model
// with vision and honours temperature 0.2 (moonshot forces 1).
const JUDGE = {
  enabled: true,
  provider: args.get('provider') === 'moonshot' ? 'moonshot' : 'wafer',
  model:
    args.get('model') ??
    (args.get('provider') === 'moonshot' ? 'k3' : 'Kimi-K3'),
} as const
const briefs = briefsFor(category)
const TRAIN = briefs.train.filter((b) => b.id.includes(only))
const fullTrainSelected = TRAIN.length === briefs.train.length
const HOLDOUT = briefs.holdout
const outDir = resolve(
  args.get('out') ??
    `scripts/art-director-loop/runs/${new Date().toISOString().replace(/[:.]/g, '-')}`,
)
mkdirSync(outDir, { recursive: true })

const log = (msg: string) => {
  const line = `[adloop ${new Date().toISOString().slice(11, 19)}] ${msg}`
  console.log(line)
  writeFileSync(join(outDir, 'progress.log'), `${line}\n`, { flag: 'a' })
}

// ─── evaluation ────────────────────────────────────────────────────────────

type SiteResult = {
  briefId: string
  sample: number
  status:
    | 'judged'
    | 'gen_failed'
    | 'capture_failed'
    | 'judge_skipped'
    | 'other_category'
  category: string
  score: number | null
  findings: JudgeFinding[]
  suggestion: string
  error?: string
  genMs?: number
}

const limit = <T>(n: number) => {
  let active = 0
  const queue: (() => void)[] = []
  return async (task: () => Promise<T>): Promise<T> => {
    if (active >= n) await new Promise<void>((r) => queue.push(r))
    active++
    try {
      return await task()
    } finally {
      active--
      queue.shift()?.()
    }
  }
}
// one gate for the whole process: candidate + incumbent evaluations run in
// parallel and must share the Browserless / provider budget
const gate = limit<SiteResult>(concurrency)

const judgeFrames = async (brief: string, frames: Uint8Array[]) => {
  const first = await judgeGeneratedPreview({
    sessionId: 'adloop',
    prompt: brief,
    png: frames[0],
    belowFold: frames.slice(1),
    config: JUDGE,
  })
  if (first.status === 'judged') return first
  return judgeGeneratedPreview({
    sessionId: 'adloop',
    prompt: brief,
    png: frames[0],
    belowFold: frames.slice(1),
    config: JUDGE,
  })
}

const runSite = async (
  dir: string,
  brief: Brief,
  sample: number,
  overrides: CategoryOverrides,
): Promise<SiteResult> => {
  const base = join(dir, `${brief.id}-s${sample}`)
  const empty = { findings: [], suggestion: '', score: null }
  const gen = await generateHomepage(brief.prompt, {
    categoryOverrides: overrides,
    fanout,
  })
  if (!gen.ok) {
    return {
      briefId: brief.id,
      sample,
      status: 'gen_failed',
      category: 'unknown',
      ...empty,
      error: gen.error,
      genMs: gen.wallMs,
    }
  }
  writeFileSync(`${base}.html`, gen.html)
  const result = await (async (): Promise<SiteResult> => {
    // an edit to one category cannot have affected a site sitegen routed
    // elsewhere — judge it anyway for the record, but do not count it
    const counted = gen.category === category
    let frames: Uint8Array[]
    try {
      frames = await captureFrames(gen.html)
      frames.forEach((f, i) => writeFileSync(`${base}-f${i}.png`, f))
    } catch (error) {
      return {
        briefId: brief.id,
        sample,
        status: 'capture_failed',
        category: gen.category,
        ...empty,
        error: error instanceof Error ? error.message : String(error),
        genMs: gen.wallMs,
      }
    }
    const judged = await judgeFrames(brief.prompt, frames)
    if (judged.status !== 'judged') {
      return {
        briefId: brief.id,
        sample,
        status: 'judge_skipped',
        category: gen.category,
        ...empty,
        error: judged.reason,
        genMs: gen.wallMs,
      }
    }
    if (!hasCompleteJudgment(judged.verdict.findings, JUDGE_DIRECTIVES)) {
      return {
        briefId: brief.id,
        sample,
        status: 'judge_skipped',
        category: gen.category,
        ...empty,
        error:
          'Judge result must contain exactly one valid verdict for every canonical directive.',
        genMs: gen.wallMs,
      }
    }
    return {
      briefId: brief.id,
      sample,
      status: counted ? 'judged' : 'other_category',
      category: gen.category,
      score: judged.verdict.score,
      findings: judged.verdict.findings,
      suggestion: judged.verdict.suggestion,
      genMs: gen.wallMs,
    }
  })()
  writeFileSync(`${base}.judge.json`, JSON.stringify(result, null, 2))
  return result
}

const evaluate = async (
  label: string,
  overrides: CategoryOverrides,
  set: Brief[],
): Promise<SiteResult[]> => {
  const dir = join(outDir, label)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'overrides.json'), JSON.stringify(overrides, null, 2))
  const results = await Promise.all(
    set.flatMap((b) =>
      Array.from({ length: samples }, (_, s) =>
        gate(async () => {
          const r = await runSite(dir, b, s, overrides)
          log(
            `${label} ${b.id} s${s}: ${r.status}${r.score !== null ? ` score=${r.score}` : ''}${r.status === 'other_category' ? ` (${r.category})` : ''}${r.error ? ` (${r.error.slice(0, 80)})` : ''}`,
          )
          return r
        }),
      ),
    ),
  )
  writeFileSync(join(dir, 'results.json'), JSON.stringify(results, null, 2))
  log(
    `${label}: mean=${meanOf(results).toFixed(2)} counted=${judgedOf(results).length}/${results.length}`,
  )
  return results
}

// ─── metrics ───────────────────────────────────────────────────────────────

const judgedOf = (rs: SiteResult[]) =>
  rs.filter(
    (result) =>
      result.status === 'judged' &&
      hasCompleteJudgment(result.findings, JUDGE_DIRECTIVES),
  )
const meanOf = (rs: SiteResult[]) => {
  const j = judgedOf(rs)
  return j.length ? j.reduce((a, r) => a + (r.score ?? 0), 0) / j.length : NaN
}
/** fail = 1, warn = 0.5, pass/absent = 0 — averaged over counted sites */
const rateOf = (rs: SiteResult[], d: JudgeDirectiveId) => {
  const j = judgedOf(rs)
  if (!j.length) return NaN
  const hit = (r: SiteResult) => {
    const v = r.findings.find((f) => f.directive === d)?.verdict
    return v === 'fail' ? 1 : v === 'warn' ? 0.5 : 0
  }
  return j.reduce((a, r) => a + hit(r), 0) / j.length
}
const TARGETABLE: JudgeDirectiveId[] = [
  'text_legibility',
  'layout_integrity',
  'imagery_integrity',
  'no_placeholders',
  'stock_role',
  'craft',
  'brief_match',
]

// ─── historical evidence (seed) ────────────────────────────────────────────

const toSample = (raw: unknown): JudgedSample | null => {
  if (typeof raw !== 'object' || raw === null) return null
  const score: unknown = Reflect.get(raw, 'score')
  const findings: unknown = Reflect.get(raw, 'findings')
  if (typeof score !== 'number' || !Array.isArray(findings)) return null
  const prompt: unknown = Reflect.get(raw, 'prompt')
  const suggestion: unknown = Reflect.get(raw, 'suggestion')
  return {
    brief: typeof prompt === 'string' ? prompt : '',
    score,
    suggestion: typeof suggestion === 'string' ? suggestion : '',
    findings: findings.flatMap((f: unknown): JudgeFinding[] => {
      if (typeof f !== 'object' || f === null) return []
      const directive: unknown = Reflect.get(f, 'directive')
      const verdict: unknown = Reflect.get(f, 'verdict')
      const detail: unknown = Reflect.get(f, 'detail')
      if (typeof directive !== 'string') return []
      if (verdict !== 'pass' && verdict !== 'warn' && verdict !== 'fail')
        return []
      return [
        {
          directive: normalizeDirective(directive),
          verdict,
          detail: typeof detail === 'string' ? detail : '',
        },
      ]
    }),
  }
}

const loadSeed = (path: string): JudgedSample[] => {
  if (!existsSync(path)) return []
  const text = readFileSync(path, 'utf8')
  if (path.endsWith('.jsonl')) {
    return text
      .split('\n')
      .filter(Boolean)
      .flatMap((line) => {
        const s = toSample(JSON.parse(line))
        return s ? [s] : []
      })
  }
  // judge-export output: { results: [{ prompt, result: { verdict } }] }
  const parsed: unknown = JSON.parse(text)
  const results: unknown =
    typeof parsed === 'object' && parsed !== null
      ? Reflect.get(parsed, 'results')
      : null
  if (!Array.isArray(results)) return []
  return results.flatMap((r: unknown) => {
    if (typeof r !== 'object' || r === null) return []
    const result: unknown = Reflect.get(r, 'result')
    const verdict =
      typeof result === 'object' && result !== null
        ? Reflect.get(result, 'verdict')
        : null
    const s = toSample(
      typeof verdict === 'object' && verdict !== null
        ? { ...verdict, prompt: Reflect.get(r, 'prompt') }
        : null,
    )
    return s ? [s] : []
  })
}

// ─── loop v3: one category field per round ─────────────────────────────────

const seedPath = resolve(
  args.get('seed') ??
    (existsSync('scripts/art-director-loop/data/judgments.jsonl')
      ? 'scripts/art-director-loop/data/judgments.jsonl'
      : 'scripts/bench/results/baseline-121-judge-v2.json'),
)
const seed = loadSeed(seedPath)
const initialOverrides: CategoryOverrides = args.get('overrides')
  ? JSON.parse(readFileSync(resolve(args.get('overrides') ?? ''), 'utf8'))
  : {}
let overrides = initialOverrides
const entryOf = (o: CategoryOverrides): Category => ({
  ...(CATEGORIES[category] ?? { activate: '', suppress: '' }),
  ...o[category],
})
log(
  `out=${outDir} category=${category} train=${TRAIN.length}×${samples} holdout=${HOLDOUT.length}×${samples} iterations=${iterations} seed=${seed.length} judgments`,
)

const rejectedByTarget = new Map<JudgeDirectiveId, string[]>()
let acceptedTarget: JudgeDirectiveId | undefined
const history: {
  round: number
  target: JudgeDirectiveId
  edit: CategoryEdit
  incumbent: { mean: number; rate: number; n: number }
  candidate: { mean: number; rate: number; n: number }
  stage: 'screen' | 'confirm'
  accepted: boolean
}[] = []

const toEvidence = (rs: SiteResult[]): JudgedSample[] =>
  judgedOf(rs).map((r) => ({
    brief: TRAIN.find((b) => b.id === r.briefId)?.prompt ?? '',
    score: r.score ?? 0,
    findings: r.findings,
    suggestion: r.suggestion,
  }))

const hasCoverageFor = (results: SiteResult[], set: Brief[], rounds = 1) =>
  hasCoverage(
    results,
    set.map((brief) => brief.id),
    samples,
    JUDGE_DIRECTIVES,
    rounds,
  )
const hasCompleteCoverage = (results: SiteResult[], rounds = 1) =>
  hasCoverageFor(results, TRAIN, rounds)
const passes = (cand: SiteResult[], inc: SiteResult[], d: JudgeDirectiveId) => {
  const rounds = judgedOf(cand).length / (TRAIN.length * samples)
  return (
    hasCompleteCoverage(cand, rounds) &&
    hasCompleteCoverage(inc, rounds) &&
    judgedOf(cand).length === judgedOf(inc).length &&
    rateOf(cand, d) <= rateOf(inc, d) - targetRateDrop &&
    meanOf(cand) >= meanOf(inc) - meanTolerance
  )
}

let incumbentPool = await evaluate('r0-incumbent', overrides, TRAIN)
let trainingEvaluationComplete = hasCompleteCoverage(incumbentPool)
if (!trainingEvaluationComplete) {
  log(
    'training incomplete: incumbent did not produce one complete canonical judgment for every declared brief/sample; candidate rounds skipped',
  )
}

for (
  let round = 1;
  trainingEvaluationComplete && round <= iterations;
  round++
) {
  const target = TARGETABLE.filter(
    (d) => (rejectedByTarget.get(d)?.length ?? 0) < 2,
  ).sort((x, y) => rateOf(incumbentPool, y) - rateOf(incumbentPool, x))[0]
  if (!target) {
    log(`r${round}: every directive exhausted — stopping`)
    break
  }
  const edit = await proposeCategoryEdit({
    category,
    entry: entryOf(overrides),
    target,
    // fresh failures first, then the historical judgments for this directive
    samples: [...toEvidence(incumbentPool), ...seed],
    rejected: rejectedByTarget.get(target) ?? [],
  })
  const candidate: CategoryOverrides = {
    ...overrides,
    [category]: { ...overrides[category], [edit.field]: edit.text },
  }
  log(
    `r${round} target=${target} (incumbent rate ${rateOf(incumbentPool, target).toFixed(2)}) ${describeEdit(edit)}`,
  )
  const previousIncumbentPool = incumbentPool
  const [screen, refresh] = await Promise.all([
    evaluate(`r${round}-candidate`, candidate, TRAIN),
    evaluate(`r${round}-incumbent`, overrides, TRAIN),
  ])
  const record = (
    stage: 'screen' | 'confirm',
    cand: SiteResult[],
    inc: SiteResult[],
    ok: boolean,
  ) => {
    history.push({
      round,
      edit,
      target,
      incumbent: {
        mean: meanOf(inc),
        rate: rateOf(inc, target),
        n: judgedOf(inc).length,
      },
      candidate: {
        mean: meanOf(cand),
        rate: rateOf(cand, target),
        n: judgedOf(cand).length,
      },
      stage,
      accepted: ok,
    })
    writeFileSync(
      join(outDir, 'history.json'),
      JSON.stringify(history, null, 2),
    )
    log(
      `r${round} ${stage}: ${target} rate ${rateOf(cand, target).toFixed(2)} vs ${rateOf(inc, target).toFixed(2)}, mean ${meanOf(cand).toFixed(2)} vs ${meanOf(inc).toFixed(2)} (n=${judgedOf(cand).length}/${judgedOf(inc).length}) → ${ok ? 'PASS' : 'rejected'}`,
    )
  }
  const reject = () =>
    rejectedByTarget.set(target, [
      ...(rejectedByTarget.get(target) ?? []),
      describeEdit(edit),
    ])
  if (!hasCompleteCoverage(screen) || !hasCompleteCoverage(refresh)) {
    record('screen', screen, refresh, false)
    incumbentPool = refresh
    trainingEvaluationComplete = false
    log(
      `r${round}: incomplete screen or incumbent refresh; stopping without rejecting the prompt edit`,
    )
    break
  }
  if (!passes(screen, refresh, target)) {
    record('screen', screen, refresh, false)
    incumbentPool = refresh
    reject()
    continue
  }
  record('screen', screen, refresh, true)
  // lucky-draw guard: a screen pass must hold on fresh sites
  const confirm = await evaluate(`r${round}-confirm`, candidate, TRAIN)
  const pooled = [...screen, ...confirm]
  const pooledIncumbent = [...previousIncumbentPool, ...refresh]
  if (!hasCompleteCoverage(confirm)) {
    record('confirm', pooled, pooledIncumbent, false)
    incumbentPool = refresh
    trainingEvaluationComplete = false
    log(
      `r${round}: incomplete fresh confirmation; stopping without accepting or rejecting the prompt edit`,
    )
    break
  }
  const ok = passes(pooled, pooledIncumbent, target)
  record('confirm', pooled, pooledIncumbent, ok)
  if (ok) {
    overrides = candidate
    incumbentPool = confirm
    acceptedTarget = target
    log(`r${round}: ACCEPTED — ${describeEdit(edit)}`)
  } else {
    incumbentPool = refresh
    reject()
  }
}

let holdout: {
  baseline: number
  candidate: number
  delta: number
  target: JudgeDirectiveId
  targetBaselineRate: number
  targetCandidateRate: number
  baselineCoverage: { expected: number; judged: number; complete: boolean }
  candidateCoverage: { expected: number; judged: number; complete: boolean }
  complete: boolean
  targetPass: boolean
  meanPass: boolean
  secondaryDirectiveRegressions: Array<{
    directive: JudgeDirectiveId
    baselineRate: number
    candidateRate: number
    delta: number
  }>
  rates: Record<string, { baseline: number; candidate: number }>
} | null = null
const lastAcceptedTarget = acceptedTarget
const trainSelectedOverrides = overrides
writeFileSync(
  join(outDir, 'train-selected-overrides.json'),
  JSON.stringify(trainSelectedOverrides, null, 2),
)
let evaluationStatus: PromotionStatus = 'not_evaluated'
let evaluationReason = ''
let promotionOverrides: CategoryOverrides = initialOverrides

if (!fullTrainSelected) {
  evaluationStatus = 'incomplete'
  evaluationReason = `Training used ${TRAIN.length}/${briefs.train.length} declared training briefs (--only filter); this run cannot establish promotion readiness.`
} else if (!trainingEvaluationComplete || !hasCompleteCoverage(incumbentPool)) {
  evaluationStatus = 'incomplete'
  evaluationReason =
    'Final training incumbent did not produce exactly one judged result for every declared training brief/sample.'
} else if (!lastAcceptedTarget) {
  evaluationStatus = 'no_accepted_edit'
  evaluationReason =
    'No candidate passed the existing training screen and fresh-confirmation thresholds.'
} else if (!runHoldout) {
  evaluationStatus = 'not_evaluated'
  evaluationReason =
    'A training candidate was selected, but --holdout was not requested.'
} else {
  const [hBase, hCandidate] = await Promise.all([
    evaluate('holdout-baseline', initialOverrides, HOLDOUT),
    evaluate('holdout-selected-candidate', trainSelectedOverrides, HOLDOUT),
  ])
  const expectedHoldout = HOLDOUT.length * samples
  const matched =
    hBase.length === expectedHoldout &&
    hCandidate.length === expectedHoldout &&
    hasCoverageFor(hBase, HOLDOUT) &&
    hasCoverageFor(hCandidate, HOLDOUT)
  const targetBaselineRate = rateOf(hBase, lastAcceptedTarget)
  const targetCandidateRate = rateOf(hCandidate, lastAcceptedTarget)
  const baselineMean = meanOf(hBase)
  const candidateMean = meanOf(hCandidate)
  const targetPass = targetCandidateRate <= targetBaselineRate - targetRateDrop
  const meanPass = candidateMean >= baselineMean - meanTolerance
  const rates = Object.fromEntries(
    TARGETABLE.map((d) => [
      d,
      { baseline: rateOf(hBase, d), candidate: rateOf(hCandidate, d) },
    ]),
  )
  holdout = {
    baseline: baselineMean,
    candidate: candidateMean,
    delta: candidateMean - baselineMean,
    target: lastAcceptedTarget,
    targetBaselineRate,
    targetCandidateRate,
    baselineCoverage: {
      expected: expectedHoldout,
      judged: judgedOf(hBase).length,
      complete: hasCoverageFor(hBase, HOLDOUT),
    },
    candidateCoverage: {
      expected: expectedHoldout,
      judged: judgedOf(hCandidate).length,
      complete: hasCoverageFor(hCandidate, HOLDOUT),
    },
    complete: matched,
    targetPass,
    meanPass,
    secondaryDirectiveRegressions: TARGETABLE.filter(
      (d) => d !== lastAcceptedTarget,
    ).flatMap((directive) => {
      const baselineRate = rateOf(hBase, directive)
      const candidateRate = rateOf(hCandidate, directive)
      return Number.isFinite(baselineRate) &&
        Number.isFinite(candidateRate) &&
        candidateRate > baselineRate
        ? [
            {
              directive,
              baselineRate,
              candidateRate,
              delta: candidateRate - baselineRate,
            },
          ]
        : []
    }),
    rates,
  }
  if (!matched) {
    evaluationStatus = 'incomplete'
    evaluationReason =
      'Holdout did not produce exactly one judged result for every declared holdout brief/sample on both baseline and candidate.'
  } else if (targetPass && meanPass) {
    evaluationStatus = 'promotion_ready'
    evaluationReason = `Complete matched holdout passed target ${lastAcceptedTarget} improvement >= ${targetRateDrop} and mean score regression <= ${meanTolerance}.`
    promotionOverrides = trainSelectedOverrides
  } else {
    evaluationStatus = 'holdout_rejected'
    evaluationReason = `Complete matched holdout failed ${[!targetPass ? 'target improvement' : '', !meanPass ? 'mean score tolerance' : ''].filter(Boolean).join(' and ')}.`
  }
  log(`holdout ${evaluationStatus}: ${evaluationReason}`)
}

evaluationStatus = promotionStatus({
  trainingComplete:
    fullTrainSelected &&
    trainingEvaluationComplete &&
    hasCompleteCoverage(incumbentPool),
  acceptedTarget: Boolean(lastAcceptedTarget),
  holdoutRequested: runHoldout,
  holdoutComplete: holdout?.complete ?? false,
  targetPass: holdout?.targetPass ?? false,
  meanPass: holdout?.meanPass ?? false,
})
if (evaluationStatus !== 'promotion_ready') {
  if (
    JSON.stringify(trainSelectedOverrides) !== JSON.stringify(initialOverrides)
  ) {
    writeFileSync(
      join(outDir, 'experiment-overrides.json'),
      JSON.stringify(trainSelectedOverrides, null, 2),
    )
  }
}
writeFileSync(
  join(outDir, 'best-overrides.json'),
  JSON.stringify(promotionOverrides, null, 2),
)

writeFileSync(
  join(outDir, 'report.json'),
  JSON.stringify(
    {
      category,
      seedPath,
      startingOverridesPath: args.get('overrides')
        ? resolve(args.get('overrides') ?? '')
        : null,
      seedJudgments: seed.length,
      train: TRAIN.map((b) => b.id),
      holdoutBriefs: HOLDOUT.map((b) => b.id),
      samples,
      targetRateDrop,
      meanTolerance,
      evaluationStatus,
      evaluationReason,
      trainCoverage: {
        selectedBriefs: TRAIN.length,
        declaredBriefs: briefs.train.length,
        expected: TRAIN.length * samples,
        judged: judgedOf(incumbentPool).length,
        complete:
          fullTrainSelected &&
          trainingEvaluationComplete &&
          hasCompleteCoverage(incumbentPool),
      },
      bestOverrides: promotionOverrides,
      trainSelectedOverrides,
      history,
      holdout,
    },
    null,
    2,
  ),
)
log('done')
setTimeout(() => process.exit(0), 500)
