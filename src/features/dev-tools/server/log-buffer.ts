/**
 * Dev-only server log capture. Intercepts console.log/warn/error in
 * development and stores entries in a ring buffer. Exposed via SSE at
 * /api/dev-logs for the DevConsolePanel floating UI.
 *
 * NEVER active in production — the interceptor is installed only when
 * NODE_ENV === 'development', and the SSE endpoint double-gates on
 * localhost + dev mode.
 */

export type LogLevel = 'log' | 'warn' | 'error' | 'info'

export type LogEntry = {
  id: number
  level: LogLevel
  args: unknown[]
  timestamp: number
  source?: string
}

const MAX_BUFFER_SIZE = 500
const buffer: LogEntry[] = []
let nextId = 1
let installed = false

// Subscribers waiting for new log entries (SSE connections).
type Subscriber = (entry: LogEntry) => void
const subscribers = new Set<Subscriber>()

function serializeArg(value: unknown): unknown {
  if (value instanceof Error) {
    return `${value.name}: ${value.message}\n${value.stack ?? ''}`
  }
  if (typeof value === 'string') return value
  try {
    return JSON.parse(JSON.stringify(value)) as unknown
  } catch {
    return String(value)
  }
}

function capture(level: LogLevel, original: (...args: unknown[]) => void) {
  return (...args: unknown[]) => {
    const entry: LogEntry = {
      id: nextId++,
      level,
      args: args.map(serializeArg),
      timestamp: Date.now(),
    }
    buffer.push(entry)
    if (buffer.length > MAX_BUFFER_SIZE) buffer.shift()
    for (const sub of subscribers) {
      try {
        sub(entry)
      } catch {
        // subscriber threw — drop it silently
      }
    }
    original(...args)
  }
}

export function installDevLogCapture(): void {
  if (installed) return
  if (process.env.NODE_ENV !== 'development') return
  installed = true

  const origLog = console.log
  const origWarn = console.warn
  const origError = console.error
  const origInfo = console.info

  console.log = capture('log', origLog)
  console.warn = capture('warn', origWarn)
  console.error = capture('error', origError)
  console.info = capture('info', origInfo)
}

export function getLogBuffer(): LogEntry[] {
  return [...buffer]
}

export function subscribeToLogs(sub: Subscriber): () => void {
  subscribers.add(sub)
  return () => {
    subscribers.delete(sub)
  }
}

export function clearLogBuffer(): void {
  buffer.length = 0
  nextId = 1
}

/**
 * Reset the installed state. Test-only — allows re-installing the capture
 * in subsequent test cases. Not exported from the public surface.
 */
export function _resetDevLogCaptureForTesting(): void {
  installed = false
}

/**
 * Returns true if the request originates from localhost. Used to gate
 * the dev-logs SSE endpoint so it never exposes server logs to remote
 * clients, even if accidentally reached in a misconfigured prod env.
 */
export function isLocalhostRequest(request: Request): boolean {
  const url = new URL(request.url)
  const host = url.hostname
  if (host === 'localhost' || host === '127.0.0.1' || host === '::1') {
    return true
  }
  // Also check x-forwarded-for in case a local proxy is in front
  const forwarded = request.headers.get('x-forwarded-for')
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim()
    if (first === '127.0.0.1' || first === '::1' || first === 'localhost') {
      return true
    }
  }
  return false
}
