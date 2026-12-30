import { defineEventHandler, getRequestURL, setResponseHeader } from 'h3'

/**
 * Cache policy for on-device model assets (see
 * specs/on-device-prompt-completion-and-speculation.md).
 *
 * - The manifest is tiny and is the UPDATE CHANNEL: it must revalidate on
 *   every load (`no-cache`) so a version bump reaches clients immediately.
 * - Versioned artifacts are content-addressed by their semver path; they are
 *   immutable and cached forever. A new model version is a new URL, so
 *   `max-age=31536000, immutable` can never serve stale bytes.
 */

const MANIFEST_PATH = '/models/prompt-completion/manifest.json'
const VERSIONED_MODEL_ASSET =
  /^\/models\/prompt-completion\/\d+\.\d+\.\d+\/[^/]+$/

export default defineEventHandler((event) => {
  const path = getRequestURL(event).pathname
  if (path === MANIFEST_PATH) {
    setResponseHeader(event, 'Cache-Control', 'no-cache')
    return
  }
  if (VERSIONED_MODEL_ASSET.test(path)) {
    setResponseHeader(
      event,
      'Cache-Control',
      'public, max-age=31536000, immutable',
    )
  }
})
