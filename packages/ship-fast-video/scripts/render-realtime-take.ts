/**
 * Dry render of the real-time build template from an EXISTING recorded take
 * (e.g. brag-output/realtime-capture/take1-momo.mp4 + timing.json), for when
 * the service account is out of generation quota. No Slack / Metricool /
 * Convex writes. Every time comes from the take's own measurements:
 *   click = video_t_click, done = video_t_first_content (site on screen),
 * so the stopwatch reads the take's measured build. The take's session-path
 * boxes (timing.json session_path_visible) are blurred before rendering.
 *
 * Usage (app container, app env):
 *   tsx packages/ship-fast-video/scripts/render-realtime-take.ts \
 *     <take.mp4 under public/> <timing.json> <take name> "<hook>"
 */
import * as fs from 'node:fs/promises'
import * as path from 'node:path'
import { execFileSync } from 'node:child_process'
import { requireFfmpeg, stagedRuntimeEnv } from '../src/ffmpeg.ts'
import {
  measuredBuildSeconds,
  realtimeTakeDecision,
} from '../src/realtime-timing.ts'
import { renderTemplateReel } from '../src/render-pipeline.ts'

type Take = {
  name: string
  prompt: string
  video_length_s: number
  video_t_click: number
  video_t_first_content: number
  video_scroll?: [number, number]
  typing_chars_per_s?: number
  session_path_visible?: Record<
    string,
    { video_s: [number, number]; css_px_box: [number, number, number, number] }
  >
}

const [takeRel, timingPath, takeName, hook] = process.argv.slice(2)
if (!takeRel || !timingPath || !takeName) {
  console.error(
    'Usage: render-realtime-take.ts <take.mp4 under public/> <timing.json> <take name> "<hook>"',
  )
  process.exit(1)
}
const PUBLIC_DIR = path.resolve(import.meta.dirname, '..', 'public')
const timing = JSON.parse(await fs.readFile(timingPath, 'utf-8')) as {
  takes: Take[]
}
const take = timing.takes.find((t) => t.name === takeName)
if (!take) throw new Error(`take ${takeName} not in ${timingPath}`)

const { ffmpeg, ffprobe } = requireFfmpeg()
const src = path.join(PUBLIC_DIR, takeRel)
const [w, h] = execFileSync(
  ffprobe,
  [
    '-v',
    'error',
    '-select_streams',
    'v',
    '-show_entries',
    'stream=width,height',
    '-of',
    'csv=p=0',
    src,
  ],
  { encoding: 'utf-8', env: stagedRuntimeEnv() },
)
  .trim()
  .split(',')
  .map(Number) as [number, number]

// Blur every recorded session-path box for its visible time range.
const boxes = Object.values(take.session_path_visible ?? {})
let graph = '[0:v]null[v0]'
boxes.forEach((b, i) => {
  const [x0, y0, x1, y1] = b.css_px_box
  const pad = 8
  const x = Math.max(0, x0 - pad)
  const y = Math.max(0, y0 - pad)
  const bw = Math.min(w - x, x1 - x0 + pad * 2)
  const bh = Math.min(h - y, y1 - y0 + pad * 2)
  graph += `;[v${i}]split=2[a${i}][c${i}];[c${i}]crop=${bw}:${bh}:${x}:${y},gblur=sigma=9:steps=3[b${i}];[a${i}][b${i}]overlay=${x}:${y}:enable='between(t,${b.video_s[0] - 0.2},${b.video_s[1] + 0.2})'[v${i + 1}]`
})
const maskedRel = `capture/realtime-take-masked.mp4`
execFileSync(
  ffmpeg,
  [
    '-y',
    '-v',
    'error',
    '-i',
    src,
    '-filter_complex',
    graph,
    '-map',
    `[v${boxes.length}]`,
    '-c:v',
    'libx264',
    '-crf',
    '18',
    '-pix_fmt',
    'yuv420p',
    path.join(PUBLIC_DIR, maskedRel),
  ],
  { env: stagedRuntimeEnv() },
)
const heroRel = 'capture/realtime-take-hero.png'
execFileSync(
  ffmpeg,
  [
    '-y',
    '-v',
    'error',
    '-ss',
    String(take.video_t_first_content + 0.6),
    '-i',
    path.join(PUBLIC_DIR, maskedRel),
    '-frames:v',
    '1',
    path.join(PUBLIC_DIR, heroRel),
  ],
  { env: stagedRuntimeEnv() },
)

const typing = take.prompt.length / (take.typing_chars_per_s ?? 13) + 0.9
const timeline = {
  typeStart: Math.max(0, take.video_t_click - typing),
  click: take.video_t_click,
  done: take.video_t_first_content,
  duration: take.video_length_s,
}
const [scrollA, scrollB] = take.video_scroll ?? [
  take.video_t_first_content + 1,
  take.video_length_s - 0.5,
]
console.log(
  `take ${take.name}: ${w}x${h}, click ${timeline.click}s → on screen ${timeline.done}s = ${measuredBuildSeconds(timeline)}s measured`,
)
// Visual dry check only: the pipeline's speed guard would discard this take
// when it is slower than videoFlywheel.realtimeMaxSeconds.
const guard = realtimeTakeDecision(timeline.done - timeline.click)
console.log(
  guard.publish
    ? `speed guard: would publish (≤ ${guard.maxSeconds}s)`
    : `speed guard: pipeline would DISCARD this take (${guard.reason}) — dry render only`,
)
const result = await renderTemplateReel(
  {
    template: 'realtime-build',
    props: {
      hookText: hook,
      buildVideo: maskedRel,
      timeline,
      viewport: { width: w, height: h },
      resultVideo: maskedRel,
      resultStartSeconds: scrollA,
      resultSeconds: Math.min(take.video_length_s, scrollB + 0.8),
      heroImage: heroRel,
      siteUrl: 'staging.ship-fast.ai',
    },
  },
  { jobSuffix: '-take' },
)
console.log(
  `RESULT: ${JSON.stringify({ output: result.outputPath, loudness: result.loudness.after, metTarget: result.loudness.metTarget })}`,
)
for (const rel of [maskedRel, heroRel])
  await fs.rm(path.join(PUBLIC_DIR, rel), { force: true })
process.exit(0)
