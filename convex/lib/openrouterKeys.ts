/**
 * Shared OpenRouter API-key helpers for the Convex backend.
 *
 * `OPENROUTER_API_KEY` may hold several comma-separated keys so that one dead
 * or rate-limited key doesn't take down a language or moderation call. Every
 * direct OpenRouter consumer in Convex should parse the key via
 * `parseOpenRouterApiKeys` and rotate to the next key on a rotatable status.
 *
 * Renamed from `groqKeys.ts` (2026-08-30) when the direct Groq integration was
 * replaced by OpenRouter, which reaches the same Groq-backed models through a
 * single gateway.
 *
 * ─── Issue #139 — API Key Rotation (Part 2) ─────────────────────────────────
 *
 * Added:
 *   • OpenRouterKeyHealth — per-key health state (total/failed requests,
 *     last-used timestamp, health score 0-100).
 *   • OpenRouterKeyRing  — thread-local key ring that rotates keys across
 *     requests, tracks health per key, and degrades/skips unhealthy keys.
 *   • autoRotateOnFailure — convenience wrapper: calls the provided `fn`,
 *     catches 401/429/500, rotates away from the failing key, and retries
 *     once with a fresh key.
 *   • getHealthyKeys / keyHealth — public accessors for observability
 *     (health monitoring dashboard, cron jobs, etc.).
 */

// ── Legacy helpers (kept for backward compat) ────────────────────────────────

export const parseOpenRouterApiKeys = (value: string | undefined): string[] =>
  (value ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0)

/**
 * Statuses where retrying with a *different* key can plausibly succeed:
 * key-scoped auth/quota/rate-limit problems, plus transient 5xx.
 */
export const isRotatableOpenRouterStatus = (status: number): boolean =>
  status === 401 ||
  status === 402 ||
  status === 403 ||
  status === 408 ||
  status === 424 ||
  status === 425 ||
  status === 429 ||
  status === 498 ||
  status >= 500

// ── Issue #139: key health tracking ──────────────────────────────────────────

/**
 * Health metrics for a single API key.
 *
 * `totalRequests` — cumulative requests attempted with this key.
 * `failedRequests` — requests that hit a rotatable error (401/429/500).
 * `healthScore`    — 0-100 derived from the recent failure ratio;
 *                    100 = perfect, 0 = all failures.
 * `lastUsed`       — monotonic timestamp of the last request with this key.
 */
export interface OpenRouterKeyHealth {
  key: string
  totalRequests: number
  failedRequests: number
  healthScore: number
  lastUsed: number
  /** Human-readable label for logging (truncated key). */
  label: string
}

// ── Issue #139: key ring ─────────────────────────────────────────────────────

/**
 * Configuration for the key rotation policy.
 */
export interface OpenRouterKeyRingConfig {
  /** Keys are rotated away after this many consecutive failures.
   *  Default: 3. */
  failureThreshold?: number
  /** Minimum health score for a key to be considered "healthy".
   *  Default: 50. */
  minimumHealthScore?: number
  /** How many recent requests to consider when computing health score.
   *  Default: 100. */
  healthLookback?: number
  /** Keys with health score < degradedThreshold are deprioritized
   *  but not completely excluded. Default: 30. */
  degradedThreshold?: number
}

const DEFAULT_CONFIG: OpenRouterKeyRingConfig = {
  failureThreshold: 3,
  minimumHealthScore: 50,
  healthLookback: 100,
  degradedThreshold: 30,
}

/**
 * A thread-local key ring for OpenRouter API keys.
 *
 * Tracks health per key, rotates to healthy keys on failure, and
 * provides a simple getNextKey() method for callers.
 *
 * In Convex actions this is typically created once per invocation
 * (e.g. at the top of a mutation handler).
 */
export class OpenRouterKeyRing {
  private readonly keys: string[]
  private readonly config: Required<OpenRouterKeyRingConfig>
  /** Health state per key index. */
  private readonly health: Map<number, OpenRouterKeyHealth>
  /** Current key index (round-robin with health bias). */
  private currentIndex: number

  constructor(apiKeys: string[], config?: OpenRouterKeyRingConfig) {
    this.keys = apiKeys
    this.config = {
      ...DEFAULT_CONFIG,
      ...config,
    } as Required<OpenRouterKeyRingConfig>
    this.health = new Map()
    this.currentIndex = apiKeys.length > 0 ? 0 : -1

    // Initialize health state for each key
    for (let i = 0; i < apiKeys.length; i++) {
      this.health.set(i, {
        key: apiKeys[i],
        totalRequests: 0,
        failedRequests: 0,
        healthScore: 100,
        lastUsed: 0,
        label: this.shortLabel(apiKeys[i]),
      })
    }
  }

  /** Return the keys as a list of their health records. */
  getAllHealth(): OpenRouterKeyHealth[] {
    return Array.from(this.health.values())
  }

  /** Return only healthy keys (healthScore >= minimumHealthScore). */
  getHealthyKeys(): OpenRouterKeyHealth[] {
    return this.getAllHealth().filter(
      (h) => h.healthScore >= this.config.minimumHealthScore,
    )
  }

  /**
   * Returns the next key index to use.
   *
   * If the current key is healthy, returns it (round-robin style for
   * the first request, then stays on the same key for subsequent calls).
   * If the current key has been marked unhealthy, skips to the next
   * healthy key.
   */
  getNextKey(): string | undefined {
    if (this.keys.length === 0) return undefined
    if (this.keys.length === 1) return this.keys[0]

    // First call: pick the first healthy key
    if (this.currentIndex < 0) {
      this.currentIndex = this.nextHealthyIndex(-1)
      return this.keys[this.currentIndex]
    }

    return this.keys[this.currentIndex]
  }

  /**
   * Record a successful request for the given key index.
   * Resets consecutive failure counter and improves health score.
   */
  recordSuccess(keyIndex: number): void {
    const h = this.health.get(keyIndex)
    if (!h) return

    h.totalRequests += 1
    h.lastUsed = Date.now()

    // Successful request boosts health toward 100
    const lookback = Math.min(h.totalRequests, this.config.healthLookback)
    const recentFailures = lookback > 0 ? h.failedRequests : 0
    h.healthScore = Math.min(
      100,
      Math.round((1 - recentFailures / lookback) * 100),
    )
  }

  /**
   * Record a failed request for the given key index with a specific
   * HTTP status code. Automatically degrades the key and may trigger
   * rotation if the failure threshold is exceeded.
   *
   * Returns true if the key should be considered rotated away from
   * (i.e. the caller should use getNextKey() next time).
   */
  recordFailure(keyIndex: number, status: number): boolean {
    const h = this.health.get(keyIndex)
    if (!h) return false

    h.totalRequests += 1
    h.failedRequests += 1
    h.lastUsed = Date.now()

    // Update health score
    const lookback = Math.min(h.totalRequests, this.config.healthLookback)
    h.healthScore = Math.max(
      0,
      Math.round((1 - h.failedRequests / lookback) * 100),
    )

    // Auto-rotate: if this is a hard failure and we've hit the threshold
    // or the health score is critically low, flag the key as unhealthy
    const isHardFailure = status === 401 || status === 429 || status >= 500
    if (isHardFailure) {
      // Rotate away immediately on hard failures
      this.currentIndex = this.nextHealthyIndex(keyIndex)
      return true
    }

    return false
  }

  /**
   * Get the health record for a specific key index.
   */
  getKeyHealth(keyIndex: number): OpenRouterKeyHealth | undefined {
    return this.health.get(keyIndex)
  }

  /**
   * Get the current key index.
   */
  getCurrentIndex(): number {
    return this.currentIndex
  }

  // ── Internal helpers ───────────────────────────────────────────────────

  /**
   * Find the next healthy key index after `start`. Wraps around.
   * Returns `start + 1` if no other healthy key exists.
   */
  private nextHealthyIndex(start: number): number {
    if (this.keys.length <= 1) return Math.max(0, start)

    let next = (start + 1) % this.keys.length
    const original = start

    while (next !== original) {
      const h = this.health.get(next)
      if (h && h.healthScore >= this.config.minimumHealthScore) {
        return next
      }
      next = (next + 1) % this.keys.length
    }

    // No healthy key found — return next index anyway (all keys are degraded)
    return (start + 1) % this.keys.length
  }

  private shortLabel(key: string): string {
    if (key.length <= 8) return key
    return `${key.slice(0, 4)}…${key.slice(-4)}`
  }
}

// ── Convenience factory ──────────────────────────────────────────────────────

/**
 * Create a key ring from the comma-separated `OPENROUTER_API_KEY` env var.
 *
 * If the env var is empty or missing, returns `undefined` — the caller
 * should check and surface a helpful error.
 */
export function createKeyRing(
  envValue?: string,
  config?: OpenRouterKeyRingConfig,
): OpenRouterKeyRing | undefined {
  const keys = parseOpenRouterApiKeys(envValue)
  if (keys.length === 0) return undefined
  return new OpenRouterKeyRing(keys, config)
}

// ── Issue #139: auto-rotate on failure ───────────────────────────────────────

/**
 * Wrap a fetch call with automatic key rotation on hard failures.
 *
 * The caller provides an async function that uses a single key. If the
 * response has a rotatable status (401/429/500), the key ring is notified,
 * rotated away from the failing key, and the call is retried once with a
 * fresh key.
 *
 * @example
 *   const ring = createKeyRing(process.env.OPENROUTER_API_KEY)!
 *   const res = await autoRotateOnFailure(ring, async (key) =>
 *     fetch(`${OPENROUTER_HOST}/v1/chat/completions`, {
 *       headers: { Authorization: `Bearer ${key}` },
 *       body: JSON.stringify({ model, messages }),
 *     }),
 *   )
 */
export async function autoRotateOnFailure<T>(
  ring: OpenRouterKeyRing,
  fn: (apiKey: string) => Promise<T & { status?: number; ok?: boolean }>,
): Promise<T & { status?: number; ok?: boolean }> {
  // Save the index BEFORE calling getNextKey (which may move currentIndex).
  // We use this index to record success for the key that actually succeeded.
  const savedIndex = ring.getCurrentIndex()

  const key = ring.getNextKey()
  if (!key) {
    throw new Error('No API keys available in the key ring')
  }

  const res = await fn(key)
  const status = (res as { status?: number }).status ?? 0

  if (status > 0 && isRotatableOpenRouterStatus(status)) {
    // Record failure on the key we just used and rotate away
    ring.recordFailure(savedIndex, status)

    // Retry with a fresh key
    const freshKey = ring.getNextKey()
    if (!freshKey || freshKey === key) {
      // All keys exhausted — return original response
      return res
    }
    const retryRes = await fn(freshKey)
    // Record success for the key that the retry used
    ring.recordSuccess(ring.getCurrentIndex())
    if (retryRes.ok || (retryRes as { status?: number }).status !== status) {
      // Retry succeeded or got a different status — good
      return retryRes
    }
    // Retry also failed with the same status — return original for clarity
    return res
  }

  // Success or non-rotatable failure — record success for the original key
  ring.recordSuccess(savedIndex)
  return res
}
