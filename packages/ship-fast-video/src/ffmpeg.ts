import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import * as path from 'node:path'

/**
 * ffmpeg/ffprobe resolution for the showcase video pipeline.
 *
 * capture-agent-video.ts shells out to `ffmpeg`/`ffprobe` to stitch the
 * scroll-capture frames into an H.264 mp4. Those binaries are installed into
 * the image by scripts/docker-stage-runtime-deps.sh and exposed on PATH via
 * the `[start] cmd` in nixpacks.toml, but a bare `execSync('ffprobe …')` fails
 * with `/bin/sh: 1: ffprobe: not found` — an error that says nothing about
 * which layer is at fault.
 *
 * `requireFfmpeg` turns that into an explicit, diagnosable failure and is
 * called once before capture starts, so a broken image fails fast with a
 * message that names the actual cause.
 */

// The build-time staging directory from scripts/docker-stage-runtime-deps.sh,
// checked in case PATH was not wired up (e.g. running the script directly).
const STAGED_BIN_DIRS = [
  '/app/.runtime/bin',
  path.resolve(process.cwd(), '.runtime/bin'),
]

const binaries = new Map<string, string>()

// The staged runtime root (bin/ lib/ etc/fonts share/) — same dirs as above.
const STAGED_RUNTIME_ROOTS = STAGED_BIN_DIRS.map((d) => path.dirname(d))

const stagedRuntimeRoot = (): string | undefined =>
  STAGED_RUNTIME_ROOTS.find((r) => existsSync(path.join(r, 'lib')))

const prependPath = (current: string | undefined, dir: string): string =>
  current?.split(':').includes(dir)
    ? current
    : [dir, current].filter(Boolean).join(':')

/**
 * Environment the staged binaries need, mirroring the nixpacks `[start] cmd`
 * (PATH, LD_LIBRARY_PATH, FONTCONFIG_PATH, XDG_DATA_HOME). The staged ffmpeg
 * is dynamically linked against /app/.runtime/lib (libavdevice.so.60, ...) and
 * Chromium needs libnspr4 etc. from there too, so a process that did not
 * inherit the start-cmd env (`docker exec`, a manual re-render, a worker)
 * would otherwise fail with "error while loading shared libraries".
 * Idempotent; a no-op when no staged runtime exists (local dev).
 */
export function stagedRuntimeEnv(
  base: NodeJS.ProcessEnv = process.env,
  root: string | undefined = stagedRuntimeRoot(),
): NodeJS.ProcessEnv {
  if (!root) return base
  return {
    ...base,
    PATH: prependPath(base.PATH, path.join(root, 'bin')),
    LD_LIBRARY_PATH: prependPath(base.LD_LIBRARY_PATH, path.join(root, 'lib')),
    FONTCONFIG_PATH: base.FONTCONFIG_PATH || path.join(root, 'etc', 'fonts'),
    XDG_DATA_HOME: base.XDG_DATA_HOME || path.join(root, 'share'),
  }
}

/** Apply stagedRuntimeEnv to this process, so every child it spawns —
 *  including Remotion's headless Chromium — gets the staged libraries. */
export function applyStagedRuntimeEnv(): void {
  Object.assign(process.env, stagedRuntimeEnv(process.env))
}

function which(bin: string): string | null {
  const cached = binaries.get(bin)
  if (cached) return cached

  for (const dir of STAGED_BIN_DIRS) {
    const candidate = path.join(dir, bin)
    if (existsSync(candidate)) {
      binaries.set(bin, candidate)
      return candidate
    }
  }

  try {
    const resolved = execFileSync('which', [bin], {
      encoding: 'utf-8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
    if (resolved) {
      binaries.set(bin, resolved)
      return resolved
    }
  } catch {
    // not on PATH
  }

  return null
}

let verified = false

/**
 * Resolve ffmpeg/ffprobe, throwing a message that names the real cause.
 * Idempotent and cheap — the binary check runs once per process.
 */
export function requireFfmpeg(): { ffmpeg: string; ffprobe: string } {
  if (verified) {
    return { ffmpeg: which('ffmpeg')!, ffprobe: which('ffprobe')! }
  }

  const ffmpeg = which('ffmpeg')
  const ffprobe = which('ffprobe')

  if (!ffmpeg || !ffprobe) {
    const missing = [!ffmpeg && 'ffmpeg', !ffprobe && 'ffprobe']
      .filter(Boolean)
      .join(' and ')
    throw new Error(
      `Video tooling unavailable: ${missing} not found on PATH or in ` +
        `${STAGED_BIN_DIRS.join(', ')}. The runtime image is missing its ` +
        `ffmpeg layer — check that nixpacks [phases.setup].aptPkgs still ` +
        `lists ffmpeg and that scripts/docker-stage-runtime-deps.sh ran, ` +
        `then rebuild the image.`,
    )
  }

  // A binary can exist and still be missing the encoder/capture needs, which
  // only surfaces later as an opaque ffmpeg exit code.
  try {
    execFileSync(ffmpeg, ['-hide_banner', '-encoders'], {
      encoding: 'utf-8',
      env: stagedRuntimeEnv(),
      stdio: ['ignore', 'pipe', 'ignore'],
    })
  } catch {
    throw new Error(
      `Video tooling unavailable: ${ffmpeg} could not report its encoders.`,
    )
  }

  verified = true
  binaries.set('ffmpeg', ffmpeg)
  binaries.set('ffprobe', ffprobe)
  return { ffmpeg, ffprobe }
}
