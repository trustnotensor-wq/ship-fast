import { readFile } from 'node:fs/promises'

/**
 * Host-memory guard for Remotion renders.
 *
 * The app container shares a VPS whose `earlyoom` daemon SIGTERMs Chrome
 * first (`--prefer chrome-headless`) once free RAM *and* free swap both drop
 * below 10%. A 1080x1920 showcase render draws ~1 GB of MemAvailable while it
 * runs (measured on prod, 2026-11-06), so a render started on a squeezed host
 * dies a few frames in with "Page crashed!" / "ran out of memory".
 *
 * Before each render we wait (bounded) for enough free memory, and when a
 * render still crashes we attach the host memory reading to the error so the
 * Slack failure says *why* instead of a bare "Page crashed!".
 */

/** MemAvailable a render needs before it starts (~1 GB peak + margin). */
export const RENDER_MIN_AVAILABLE_MB = 1200
/** Longest a render waits for memory before starting anyway. */
export const RENDER_MEMORY_WAIT_MS = 3 * 60 * 1000
/** How often the guard re-reads /proc/meminfo while waiting. */
export const RENDER_MEMORY_POLL_MS = 5000

export type HostMemory = {
  availableMb: number
  swapFreeMb: number
  swapTotalMb: number
}

const KB_FIELD = (text: string, key: string): number | null => {
  const match = text.match(new RegExp(`^${key}:\\s+(\\d+)\\s*kB`, 'm'))
  return match ? Number(match[1]) : null
}

/** Parse `/proc/meminfo`. Returns null when MemAvailable is missing. */
export function parseMeminfo(text: string): HostMemory | null {
  const available = KB_FIELD(text, 'MemAvailable')
  if (available === null) return null
  return {
    availableMb: Math.round(available / 1024),
    swapFreeMb: Math.round((KB_FIELD(text, 'SwapFree') ?? 0) / 1024),
    swapTotalMb: Math.round((KB_FIELD(text, 'SwapTotal') ?? 0) / 1024),
  }
}

/** Current host memory, or null off Linux (no /proc/meminfo). */
export async function readHostMemory(
  read: () => Promise<string> = () => readFile('/proc/meminfo', 'utf8'),
): Promise<HostMemory | null> {
  try {
    return parseMeminfo(await read())
  } catch {
    return null
  }
}

export function describeHostMemory(memory: HostMemory | null): string {
  if (!memory) return 'host memory unknown'
  return `host MemAvailable=${memory.availableMb}MB, swap free ${memory.swapFreeMb}/${memory.swapTotalMb}MB`
}

export type RenderMemoryWait = {
  /** True when memory reached the threshold (or cannot be measured). */
  ready: boolean
  memory: HostMemory | null
  waitedMs: number
}

export type WaitForRenderMemoryOptions = {
  minAvailableMb?: number
  timeoutMs?: number
  pollMs?: number
  readMemory?: () => Promise<HostMemory | null>
  sleep?: (ms: number) => Promise<void>
  now?: () => number
}

/**
 * Wait until the host has `minAvailableMb` free, up to `timeoutMs`. Never
 * throws: on timeout it returns `ready: false` and the caller renders anyway
 * (a squeezed host may still finish) with the reading logged.
 */
export async function waitForRenderMemory(
  options: WaitForRenderMemoryOptions = {},
): Promise<RenderMemoryWait> {
  const minAvailableMb = options.minAvailableMb ?? RENDER_MIN_AVAILABLE_MB
  const timeoutMs = options.timeoutMs ?? RENDER_MEMORY_WAIT_MS
  const pollMs = options.pollMs ?? RENDER_MEMORY_POLL_MS
  const readMemory = options.readMemory ?? (() => readHostMemory())
  const sleep =
    options.sleep ??
    ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  const now = options.now ?? Date.now

  const start = now()
  let memory = await readMemory()
  while (memory && memory.availableMb < minAvailableMb) {
    const waitedMs = now() - start
    if (waitedMs >= timeoutMs) return { ready: false, memory, waitedMs }
    await sleep(pollMs)
    memory = await readMemory()
  }
  return { ready: true, memory, waitedMs: now() - start }
}

/**
 * Errors Remotion raises when the host kills or starves the render's Chrome:
 * a crashed tab, a closed target, or its explicit out-of-memory screenshot
 * failure. These are worth one more attempt; anything else is a real bug.
 */
export function isRenderBrowserCrash(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error)
  return /page crashed|target closed|ran out of memory/i.test(message)
}

/** Re-throwable error that keeps the original message plus the memory reading. */
export function withHostMemoryContext(
  error: unknown,
  memory: HostMemory | null,
): Error {
  const message = error instanceof Error ? error.message : String(error)
  const wrapped = new Error(
    `${message} (${describeHostMemory(memory)} — the host's OOM guard likely killed the render browser)`,
  )
  if (error instanceof Error && error.stack) wrapped.stack = error.stack
  return wrapped
}
