type EntitlementErrorRecord = {
  code?: unknown
  entitlement?: unknown
  error?: unknown
  message?: unknown
  requiresPayment?: unknown
}

const paidErrorCodes = new Set(['PAYMENT_REQUIRED', 'payment_required'])

const isRecord = (value: unknown): value is EntitlementErrorRecord =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

const recordIsPaidRejection = (value: EntitlementErrorRecord): boolean =>
  (typeof value.code === 'string' && paidErrorCodes.has(value.code)) ||
  value.entitlement === 'payment_required' ||
  value.requiresPayment === true

const parseEmbeddedPayload = (message: string): unknown => {
  const start = message.indexOf('{')
  const end = message.lastIndexOf('}')
  if (start < 0 || end <= start) return null

  try {
    return JSON.parse(message.slice(start, end + 1)) as unknown
  } catch {
    return null
  }
}

export const isPaidFeatureRejection = (
  error: unknown,
  payload?: unknown,
  status?: number,
): boolean => {
  if (status === 402) return true

  if (isRecord(payload) && recordIsPaidRejection(payload)) return true

  if (isRecord(error) && recordIsPaidRejection(error)) return true

  const message = error instanceof Error ? error.message : String(error)
  if (/PAYMENT_REQUIRED|payment_required|requiresPayment/i.test(message)) {
    return true
  }

  const embeddedPayload = parseEmbeddedPayload(message)
  return isRecord(embeddedPayload) && recordIsPaidRejection(embeddedPayload)
}
