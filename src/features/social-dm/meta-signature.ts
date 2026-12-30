import { createHmac, timingSafeEqual } from 'node:crypto'

/**
 * Verify Meta's `X-Hub-Signature-256` (`sha256=<hex>`) over the raw body.
 * Accepts several secrets: Instagram-login webhooks are signed with the
 * Instagram app secret, Page webhooks with the Meta app secret.
 */
export const verifyMetaSignature = (
  rawBody: string,
  header: string | null,
  appSecrets: string | undefined | readonly (string | undefined)[],
): boolean => {
  if (!header?.startsWith('sha256=')) return false
  const provided = Buffer.from(header.slice('sha256='.length), 'hex')
  return [appSecrets].flat().some((secret) => {
    if (!secret) return false
    const expected = createHmac('sha256', secret).update(rawBody).digest()
    return (
      provided.length === expected.length && timingSafeEqual(provided, expected)
    )
  })
}

/** GET verification handshake. Returns the challenge, or null when invalid. */
export const resolveVerifyChallenge = (
  params: URLSearchParams,
  verifyToken: string | undefined,
): string | null => {
  if (!verifyToken) return null
  if (params.get('hub.mode') !== 'subscribe') return null
  const provided = Buffer.from(params.get('hub.verify_token') ?? '')
  const expected = Buffer.from(verifyToken)
  if (
    provided.length !== expected.length ||
    !timingSafeEqual(provided, expected)
  ) {
    return null
  }
  return params.get('hub.challenge') ?? ''
}
