export type CoverageResult = {
  briefId: string
  sample: number
  status: string
  findings: Array<{ directive: string; verdict: string }>
}

export type PromotionStatus =
  | 'no_accepted_edit'
  | 'holdout_rejected'
  | 'incomplete'
  | 'not_evaluated'
  | 'promotion_ready'

export type PromotionThresholdValidation =
  | { valid: true }
  | { valid: false; reason: string }

export const validatePromotionThresholds = (
  targetRateDrop: number,
  meanTolerance: number,
): PromotionThresholdValidation => {
  if (!Number.isFinite(targetRateDrop)) {
    return { valid: false, reason: 'target-drop must be finite' }
  }
  if (targetRateDrop < 0.15 || targetRateDrop > 1) {
    return { valid: false, reason: 'target-drop must be between 0.15 and 1' }
  }
  if (!Number.isFinite(meanTolerance)) {
    return { valid: false, reason: 'mean-tolerance must be finite' }
  }
  if (meanTolerance < 0 || meanTolerance > 0.25) {
    return { valid: false, reason: 'mean-tolerance must be between 0 and 0.25' }
  }
  return { valid: true }
}

export const hasCompleteJudgment = (
  findings: Array<{ directive: string; verdict: string }>,
  requiredDirectives: readonly string[],
): boolean => {
  if (
    new Set(requiredDirectives).size !== requiredDirectives.length ||
    findings.length !== requiredDirectives.length
  ) {
    return false
  }
  const required = new Set(requiredDirectives)
  const seen = new Set<string>()
  for (const finding of findings) {
    if (
      !required.has(finding.directive) ||
      seen.has(finding.directive) ||
      (finding.verdict !== 'pass' &&
        finding.verdict !== 'warn' &&
        finding.verdict !== 'fail')
    ) {
      return false
    }
    seen.add(finding.directive)
  }
  return seen.size === required.size
}

export const hasCompleteCoverage = (
  results: CoverageResult[],
  briefIds: string[],
  samples: number,
  requiredDirectives: readonly string[],
  rounds = 1,
): boolean => {
  if (
    new Set(briefIds).size !== briefIds.length ||
    !Number.isInteger(rounds) ||
    rounds < 1
  )
    return false
  const expected = briefIds.flatMap((briefId) =>
    Array.from({ length: samples }, (_, sample) => `${briefId}\u0000${sample}`),
  )
  if (expected.length === 0) return false
  const actual = results
    .filter(
      (result) =>
        result.status === 'judged' &&
        hasCompleteJudgment(result.findings, requiredDirectives),
    )
    .map((result) => `${result.briefId}\u0000${result.sample}`)
  return (
    results.length === expected.length * rounds &&
    expected.every(
      (key) =>
        actual.filter((actualKey) => actualKey === key).length === rounds,
    )
  )
}

export const promotionStatus = (input: {
  trainingComplete: boolean
  acceptedTarget: boolean
  holdoutRequested: boolean
  holdoutComplete: boolean
  targetPass: boolean
  meanPass: boolean
}): PromotionStatus => {
  if (!input.trainingComplete) return 'incomplete'
  if (!input.acceptedTarget) return 'no_accepted_edit'
  if (!input.holdoutRequested) return 'not_evaluated'
  if (!input.holdoutComplete) return 'incomplete'
  if (input.targetPass && input.meanPass) return 'promotion_ready'
  return 'holdout_rejected'
}
