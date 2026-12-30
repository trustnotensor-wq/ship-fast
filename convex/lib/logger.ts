type LogLevel = 'debug' | 'info' | 'warn' | 'error'

type LogFields = Record<string, unknown>

const REDACTED_KEY_PATTERN =
  /secret|token|password|api[_-]?key|authorization|cookie|credential/i

function redact(value: unknown, depth = 0): unknown {
  if (depth > 4) return '[depth-limit]'
  if (value instanceof Error) {
    return { name: value.name, message: value.message, stack: value.stack }
  }
  if (Array.isArray(value)) return value.map((item) => redact(item, depth + 1))
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, item]) => [
        key,
        REDACTED_KEY_PATTERN.test(key) ? '[redacted]' : redact(item, depth + 1),
      ]),
    )
  }
  return value
}

type ConvexLogger = {
  debug: (message: string, fields?: LogFields) => void
  info: (message: string, fields?: LogFields) => void
  warn: (message: string, fields?: LogFields) => void
  error: (message: string, fields?: LogFields) => void
  child: (fields: LogFields) => ConvexLogger
}

export function createConvexLogger(
  scope: string,
  bound: LogFields = {},
): ConvexLogger {
  const emit = (level: LogLevel, message: string, fields?: LogFields) => {
    const merged = redact({ ...bound, ...fields }) as LogFields
    const line = JSON.stringify({ level, scope, message, ...merged })
    if (level === 'error') console.error(line)
    else if (level === 'warn') console.warn(line)
    else console.log(line)
  }
  return {
    debug: (msg, fields) => emit('debug', msg, fields),
    info: (msg, fields) => emit('info', msg, fields),
    warn: (msg, fields) => emit('warn', msg, fields),
    error: (msg, fields) => emit('error', msg, fields),
    child: (fields) => createConvexLogger(scope, { ...bound, ...fields }),
  }
}
