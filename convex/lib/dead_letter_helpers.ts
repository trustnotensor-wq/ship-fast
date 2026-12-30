/**
 * Shaping and health rules for the dead-letter queue.
 *
 * A DLQ entry outlives the failure that produced it, often by weeks, and is
 * read by operators rather than by the customer who owns the data. So it stores
 * what is needed to *find and replay* the work — identifiers, attempt counts,
 * a classification — and deliberately not the work itself. The prompt still
 * lives on the session row, where it is subject to the session's own deletion.
 */

/** Why the work stopped. Drives whether a replay could ever succeed. */
export const DEAD_LETTER_CLASSIFICATIONS = [
  'transient_exhausted',
  'permanent',
  'malformed',
  'cancelled',
  'quota',
  'unknown',
] as const

export type DeadLetterClassification =
  (typeof DEAD_LETTER_CLASSIFICATIONS)[number]

export const normalizeClassification = (
  value: string | undefined,
): DeadLetterClassification =>
  (DEAD_LETTER_CLASSIFICATIONS as readonly string[]).includes(value ?? '')
    ? (value as DeadLetterClassification)
    : 'unknown'

/**
 * Replaying these can only fail the same way. An operator can still force one,
 * but the queue should not offer it as a routine action.
 */
const NOT_REPLAYABLE: ReadonlySet<DeadLetterClassification> = new Set([
  'malformed',
  'cancelled',
  'permanent',
])

export const isReplayable = (
  classification: DeadLetterClassification,
): boolean => !NOT_REPLAYABLE.has(classification)

/**
 * Payload keys that carry customer content or credentials. Matched
 * case-insensitively against the whole key, and by suffix for the credential
 * families, so a new `providerApiKey` is caught without being listed.
 */
const REDACTED_KEYS = [
  'prompt',
  'clonebrief',
  'designreferencenotes',
  'designreferenceurls',
  'cloneurl',
  'sourcetext',
  'translation',
  'content',
  'source',
  'html',
  'instruction',
  'email',
  'owneremail',
  'anonymousownersecret',
  'anonownersecret',
]

const REDACTED_SUFFIXES = [
  'secret',
  'token',
  'key',
  'password',
  'authorization',
]

export const REDACTED_PLACEHOLDER = '[redacted]'

const shouldRedact = (key: string): boolean => {
  const lower = key.toLowerCase()
  if (REDACTED_KEYS.includes(lower)) return true
  return REDACTED_SUFFIXES.some((suffix) => lower.endsWith(suffix))
}

/**
 * Recursively replaces customer content and credentials with a placeholder,
 * keeping structure and identifiers so an operator can still see *what* failed.
 */
export const redactDeadLetterPayload = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(redactDeadLetterPayload)
  if (value === null || typeof value !== 'object') return value

  const result: Record<string, unknown> = {}
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    result[key] = shouldRedact(key)
      ? REDACTED_PLACEHOLDER
      : redactDeadLetterPayload(entry)
  }
  return result
}

const textEncoder = new TextEncoder()

/**
 * Non-reversible digest of the *original* payload.
 *
 * Two entries for the same work share a fingerprint even though both are
 * redacted, which is what makes a poison message recognisable without keeping
 * the message.
 */
export const fingerprintPayload = async (value: unknown): Promise<string> => {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    textEncoder.encode(JSON.stringify(value ?? null)),
  )
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0'),
  )
    .join('')
    .slice(0, 32)
}

export type QueueHealthInput = {
  openCount: number
  /** Open entries grouped by payload fingerprint. */
  fingerprintCounts: Record<string, number>
  previousOpenCount?: number
}

export type QueueHealthAlert = {
  kind: 'growth' | 'poison'
  detail: string
}

/** Open entries above this are worth waking somebody for. */
export const QUEUE_GROWTH_THRESHOLD = 25

/** Repeats of one fingerprint that mark a message as poison rather than unlucky. */
export const POISON_REPEAT_THRESHOLD = 3

/**
 * Alerts, not a dashboard. Growth says the queue is filling faster than it is
 * being drained; poison says one specific piece of work keeps coming back and
 * replaying it again will not help.
 */
export const evaluateQueueHealth = (
  input: QueueHealthInput,
): QueueHealthAlert[] => {
  const alerts: QueueHealthAlert[] = []

  if (input.openCount >= QUEUE_GROWTH_THRESHOLD) {
    const growth =
      input.previousOpenCount === undefined
        ? ''
        : ` (was ${input.previousOpenCount})`
    alerts.push({
      kind: 'growth',
      detail: `${input.openCount} open entries${growth}`,
    })
  }

  for (const [fingerprint, count] of Object.entries(input.fingerprintCounts)) {
    if (count >= POISON_REPEAT_THRESHOLD) {
      alerts.push({
        kind: 'poison',
        detail: `${fingerprint} failed ${count} times`,
      })
    }
  }

  return alerts
}
