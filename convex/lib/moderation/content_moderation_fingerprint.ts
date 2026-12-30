export const CONTENT_MODERATION_FINGERPRINT_VERSION = 'hmac-sha256-v1'
export const CONTENT_MODERATION_FINGERPRINT_DOMAIN =
  'ship-fast/content-moderation/v1'
export const MIN_CONTENT_MODERATION_FINGERPRINT_SECRET_BYTES = 32

const encoder = new TextEncoder()

const toHex = (buffer: ArrayBuffer): string =>
  Array.from(new Uint8Array(buffer), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('')

export const hasValidContentModerationFingerprintSecret = (
  secret: string | undefined,
): secret is string =>
  typeof secret === 'string' &&
  encoder.encode(secret).byteLength >=
    MIN_CONTENT_MODERATION_FINGERPRINT_SECRET_BYTES

export const fingerprintBlockedPrompt = async (
  prompt: string,
  secret: string,
): Promise<string> => {
  if (!hasValidContentModerationFingerprintSecret(secret)) {
    throw new Error(
      'CONTENT_MODERATION_FINGERPRINT_SECRET must be at least 32 bytes.',
    )
  }

  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { hash: 'SHA-256', name: 'HMAC' },
    false,
    ['sign'],
  )
  const signature = await crypto.subtle.sign(
    'HMAC',
    key,
    encoder.encode(`${CONTENT_MODERATION_FINGERPRINT_DOMAIN}\0${prompt}`),
  )

  return `${CONTENT_MODERATION_FINGERPRINT_VERSION}:${toHex(signature)}`
}
