import { ConvexHttpClient } from 'convex/browser'

import { getRuntimeConvexUrl } from '../env/convex-runtime'

const DEFAULT_CONVEX_HTTP_TIMEOUT_MS = 5000

/** Identifies only this transport's own deadline, not caller cancellation. */
export class ConvexHttpTimeoutError extends Error {
  constructor(readonly timeoutMs: number) {
    super('This operation was aborted')
    this.name = 'AbortError'
  }
}

function createTimeoutFetch(timeoutMs: number): typeof fetch {
  const timeoutFetch = async (
    input: URL | RequestInfo,
    init?: RequestInit,
  ): Promise<Response> => {
    const timeoutController = new AbortController()
    const timeout = setTimeout(
      () => timeoutController.abort(new ConvexHttpTimeoutError(timeoutMs)),
      timeoutMs,
    )
    const signal = init?.signal
      ? AbortSignal.any([init.signal, timeoutController.signal])
      : timeoutController.signal

    try {
      return await fetch(input, { ...init, signal })
    } finally {
      clearTimeout(timeout)
    }
  }
  // Bun's `typeof fetch` requires a `preconnect` method; delegate to the
  // global fetch's implementation if available, otherwise noop.
  Object.assign(timeoutFetch, {
    preconnect:
      typeof fetch !== 'undefined' && 'preconnect' in fetch
        ? (fetch as unknown as { preconnect: unknown }).preconnect
        : undefined,
  })
  return timeoutFetch as typeof fetch
}

export function createRuntimeConvexHttpClient(
  timeoutMs = DEFAULT_CONVEX_HTTP_TIMEOUT_MS,
): ConvexHttpClient {
  return new ConvexHttpClient(getRuntimeConvexUrl(), {
    fetch: createTimeoutFetch(timeoutMs),
    // ConvexHttpClient logs every query ([CONVEX Q(...)]) to the console by
    // default — useful locally, pure noise on staging/prod where these lines
    // also leak into SSR log streams.
    logger: process.env.NODE_ENV === 'development',
  })
}
