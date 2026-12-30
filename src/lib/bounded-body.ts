/**
 * Bounded request-body reading for public HTTP routes.
 *
 * `await request.json()` buffers whatever the caller sends. On an
 * unauthenticated route that is a free memory-exhaustion primitive: one POST
 * with a multi-hundred-megabyte body is enough, and routes that persist the
 * body (feedback) or relay it (error reports) amplify it further.
 *
 * Reading through the stream and aborting the moment the cap is exceeded means
 * we never materialise more than `maxBytes` of an untrusted body.
 */

export type BoundedBodyResult =
  | { ok: true; text: string }
  | { ok: false; reason: 'too_large' | 'unreadable' }

const decoder = new TextDecoder()

/**
 * Reads the request body as text, refusing anything over `maxBytes`.
 *
 * The `content-length` header is checked first as a cheap fast path, but it is
 * client-supplied and therefore never the only check — the streamed read below
 * is what actually enforces the bound.
 */
export async function readBoundedText(
  request: Request,
  maxBytes: number,
): Promise<BoundedBodyResult> {
  const declared = Number.parseInt(
    request.headers.get('content-length') ?? '',
    10,
  )
  if (Number.isSafeInteger(declared) && declared > maxBytes) {
    return { ok: false, reason: 'too_large' }
  }

  const body = request.body
  if (body === null) {
    // No stream available (some runtimes, and empty bodies). Fall back to the
    // buffered read, still bounded by the byte length we get back.
    try {
      const text = await request.text()
      return new TextEncoder().encode(text).byteLength > maxBytes
        ? { ok: false, reason: 'too_large' }
        : { ok: true, text }
    } catch {
      return { ok: false, reason: 'unreadable' }
    }
  }

  const reader = body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (value === undefined) continue
      total += value.byteLength
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined)
        return { ok: false, reason: 'too_large' }
      }
      chunks.push(value)
    }
  } catch {
    return { ok: false, reason: 'unreadable' }
  }

  const joined = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    joined.set(chunk, offset)
    offset += chunk.byteLength
  }
  return { ok: true, text: decoder.decode(joined) }
}

export type BoundedJsonResult =
  | { ok: true; value: unknown }
  | { ok: false; reason: 'too_large' | 'unreadable' | 'invalid_json' }

/** `readBoundedText` plus a JSON parse, keeping the failure reasons distinct. */
export async function readBoundedJson(
  request: Request,
  maxBytes: number,
): Promise<BoundedJsonResult> {
  const text = await readBoundedText(request, maxBytes)
  if (!text.ok) return text
  if (text.text.trim() === '') return { ok: false, reason: 'invalid_json' }
  try {
    return { ok: true, value: JSON.parse(text.text) as unknown }
  } catch {
    return { ok: false, reason: 'invalid_json' }
  }
}

/** Standard 413 for a body that exceeded its route's cap. */
export const payloadTooLargeResponse = (): Response =>
  new Response(JSON.stringify({ error: 'Request body is too large.' }), {
    status: 413,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    },
  })
