/**
 * Re-capture saved generations without invoking generation or the Kimi judge.
 *
 *   bun scripts/art-director-loop/replay-captures.ts \
 *     --input-dir=/path/to/r0-incumbent --out-dir=/path/to/capture-r2
 */
import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { PNG } from 'pngjs'
import { captureArtifact, DEFAULT_CAPTURE_FRAME_BUDGET } from './capture'
import {
  hasCompleteFrameCoverage,
  isCanonicalCaptureDocument,
} from './capture-evidence'

const args = new Map(
  process.argv.slice(2).map((argument) => {
    const [key, ...parts] = argument.replace(/^--/, '').split('=')
    return [key, parts.join('=')]
  }),
)

const inputDir = resolve(args.get('input-dir') ?? '')
const outputDir = resolve(args.get('out-dir') ?? '')
const only = args.get('only')
const maxFrames = Number(args.get('max-frames') ?? DEFAULT_CAPTURE_FRAME_BUDGET)
const resume = args.has('resume')

if (!args.has('input-dir') || !args.has('out-dir')) {
  throw new Error('Provide --input-dir=<dir> and --out-dir=<dir>')
}
if (
  !Number.isInteger(maxFrames) ||
  maxFrames < 1 ||
  maxFrames > DEFAULT_CAPTURE_FRAME_BUDGET
) {
  throw new Error(
    `--max-frames must be an integer between 1 and ${DEFAULT_CAPTURE_FRAME_BUDGET}`,
  )
}

type CaptureSidecar = {
  status: 'captured' | 'failed'
  source: string
  sourcePath: string
  sourceSha256: string
  expectedUrl?: string
  actualUrl?: string
  urlMatches: boolean
  geometry: Awaited<ReturnType<typeof captureArtifact>>['geometry'] | null
  frameOffsets?: number[]
  frameViewportHeights?: number[]
  pageCoverage?: Awaited<ReturnType<typeof captureArtifact>>['pageCoverage']
  frames: Array<{
    file: string
    width: number
    height: number
    physicalWidth: number
    physicalHeight: number
    sha256: string
  }>
  error?: string
}

const isReusableCapture = (
  sidecarPath: string,
  sourceSha256: string,
  maxFrames: number,
): boolean => {
  if (!existsSync(sidecarPath)) return false
  try {
    const sidecar = JSON.parse(
      readFileSync(sidecarPath, 'utf8'),
    ) as CaptureSidecar
    return (
      sidecar.status === 'captured' &&
      sidecar.sourceSha256 === sourceSha256 &&
      sidecar.urlMatches &&
      sidecar.geometry?.canonicalWidth === 1280 &&
      sidecar.geometry.canonicalHeight === 800 &&
      sidecar.geometry.viewportWidth === 1280 &&
      sidecar.geometry.viewportHeight === 800 &&
      sidecar.geometry.fonts.status === 'loaded' &&
      sidecar.geometry.fonts.settled &&
      sidecar.geometry.images.pending === 0 &&
      sidecar.geometry.reveal.complete &&
      isCanonicalCaptureDocument(sidecar.expectedUrl, sidecar.actualUrl) &&
      hasCompleteFrameCoverage({
        geometry: sidecar.geometry,
        frameOffsets: sidecar.frameOffsets,
        frameViewportHeights: sidecar.frameViewportHeights,
        pageCoverage: sidecar.pageCoverage,
        frameCount: sidecar.frames.length,
        maxFrames,
      }) &&
      sidecar.frames.length > 0 &&
      sidecar.frames.every((frame) => {
        const framePath = join(outputDir, frame.file)
        if (
          frame.width !== 1280 ||
          frame.height !== 800 ||
          !existsSync(framePath)
        ) {
          return false
        }
        const bytes = readFileSync(framePath)
        const image = PNG.sync.read(bytes)
        return (
          image.width === 1280 &&
          image.height === 800 &&
          createHash('sha256').update(bytes).digest('hex') === frame.sha256
        )
      })
    )
  } catch {
    return false
  }
}

mkdirSync(outputDir, { recursive: true })
const files = readdirSync(inputDir)
  .filter((file) => file.endsWith('.html'))
  .filter((file) => !only || file.includes(only))
  .sort()

if (files.length === 0) throw new Error(`No HTML files found in ${inputDir}`)

for (const file of files) {
  const sourcePath = join(inputDir, file)
  const base = basename(file, '.html')
  const html = readFileSync(sourcePath, 'utf8')
  const sourceSha256 = createHash('sha256').update(html).digest('hex')
  const sidecarPath = join(outputDir, `${base}.capture.json`)
  if (resume && isReusableCapture(sidecarPath, sourceSha256, maxFrames)) {
    console.log(`reused ${file} (source and canonical frame hashes verified)`)
    continue
  }
  const sidecar: CaptureSidecar = {
    status: 'failed',
    source: file,
    sourcePath,
    sourceSha256,
    urlMatches: false,
    geometry: null,
    frameOffsets: [],
    frameViewportHeights: [],
    frames: [],
  }

  try {
    const artifact = await captureArtifact(html, maxFrames)
    sidecar.expectedUrl = artifact.expectedUrl
    sidecar.actualUrl = artifact.actualUrl
    sidecar.urlMatches = artifact.urlMatches
    sidecar.geometry = artifact.geometry
    sidecar.frameOffsets = artifact.frameOffsets
    sidecar.frameViewportHeights = artifact.frameViewportHeights
    sidecar.pageCoverage = artifact.pageCoverage
    if (
      !isCanonicalCaptureDocument(artifact.expectedUrl, artifact.actualUrl) ||
      !hasCompleteFrameCoverage({
        geometry: artifact.geometry,
        frameOffsets: artifact.frameOffsets,
        frameViewportHeights: artifact.frameViewportHeights,
        pageCoverage: artifact.pageCoverage,
        frameCount: artifact.frames.length,
        maxFrames,
      })
    ) {
      throw new Error('capture identity or full-page coverage mismatch')
    }
    if (!artifact.urlMatches) throw new Error('capture page identity mismatch')

    for (const [index, frame] of artifact.frames.entries()) {
      const framePath = `${base}-f${index}.png`
      const bytes = Buffer.from(frame.bytes)
      writeFileSync(join(outputDir, framePath), bytes)
      sidecar.frames.push({
        file: framePath,
        width: frame.width,
        height: frame.height,
        physicalWidth: frame.physicalWidth,
        physicalHeight: frame.physicalHeight,
        sha256: createHash('sha256').update(bytes).digest('hex'),
      })
    }
    sidecar.status = 'captured'
  } catch (error) {
    sidecar.error = error instanceof Error ? error.message : String(error)
  }

  writeFileSync(sidecarPath, `${JSON.stringify(sidecar, null, 2)}\n`)
  const frameSummary = sidecar.frames
    .map((frame) => `${frame.width}x${frame.height}`)
    .join(',')
  console.log(
    `${sidecar.status} ${file} frames=${sidecar.frames.length}${frameSummary ? ` [${frameSummary}]` : ''}${sidecar.error ? ` error=${sidecar.error}` : ''}`,
  )
}
