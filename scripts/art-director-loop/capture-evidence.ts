import { CAPTURE_DOCUMENT_URL, DEFAULT_CAPTURE_FRAME_BUDGET } from './capture'

const recordOf = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const finiteNumbers = (value: unknown): value is number[] =>
  Array.isArray(value) &&
  value.every(
    (item: unknown) => typeof item === 'number' && Number.isFinite(item),
  )

export const isCanonicalCaptureDocument = (
  expectedUrl: unknown,
  actualUrl: unknown,
): boolean =>
  expectedUrl === CAPTURE_DOCUMENT_URL && actualUrl === CAPTURE_DOCUMENT_URL

export const hasCompleteFrameCoverage = (evidence: {
  geometry: unknown
  frameOffsets: unknown
  frameViewportHeights: unknown
  pageCoverage: unknown
  frameCount: number
  maxFrames?: number
}): boolean => {
  const {
    geometry: geometryValue,
    frameOffsets,
    frameViewportHeights,
    pageCoverage: pageCoverageValue,
    frameCount,
    maxFrames = DEFAULT_CAPTURE_FRAME_BUDGET,
  } = evidence
  if (
    !Number.isInteger(frameCount) ||
    frameCount < 1 ||
    !Number.isInteger(maxFrames) ||
    maxFrames < 1 ||
    maxFrames > DEFAULT_CAPTURE_FRAME_BUDGET ||
    frameCount > maxFrames ||
    !recordOf(geometryValue) ||
    !recordOf(pageCoverageValue) ||
    !finiteNumbers(frameOffsets) ||
    !finiteNumbers(frameViewportHeights) ||
    frameOffsets.length !== frameCount ||
    frameViewportHeights.length !== frameCount
  ) {
    return false
  }

  const viewportHeight = geometryValue.viewportHeight
  const totalHeight = geometryValue.scrollHeight
  const claimedHeight = pageCoverageValue.coveredHeight
  const claimedTotal = pageCoverageValue.totalHeight
  const claimedRatio = pageCoverageValue.ratio
  if (
    typeof viewportHeight !== 'number' ||
    !Number.isFinite(viewportHeight) ||
    viewportHeight <= 0 ||
    typeof totalHeight !== 'number' ||
    !Number.isFinite(totalHeight) ||
    totalHeight <= 0 ||
    typeof claimedHeight !== 'number' ||
    !Number.isFinite(claimedHeight) ||
    typeof claimedTotal !== 'number' ||
    !Number.isFinite(claimedTotal) ||
    typeof claimedRatio !== 'number' ||
    !Number.isFinite(claimedRatio) ||
    pageCoverageValue.complete !== true ||
    claimedTotal !== totalHeight ||
    !frameOffsets.every((offset) => offset >= 0) ||
    !frameViewportHeights.every(
      (height) => height > 0 && height === viewportHeight,
    )
  ) {
    return false
  }

  const intervals = frameOffsets
    .map((start, index) => ({
      start,
      end: Math.min(totalHeight, start + frameViewportHeights[index]!),
    }))
    .sort((left, right) => left.start - right.start)
  if (intervals[0]?.start !== 0) return false

  let coveredHeight = 0
  for (const interval of intervals) {
    if (interval.start > coveredHeight) return false
    coveredHeight = Math.max(coveredHeight, interval.end)
  }

  return (
    coveredHeight >= totalHeight &&
    claimedHeight === coveredHeight &&
    claimedRatio === coveredHeight / totalHeight
  )
}
