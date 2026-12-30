/** Local launch timing only: no prompts, URLs, network requests or analytics flags. */
export const GENERATION_LAUNCH_TIMING_KEY = 'ship-fast:generation-launch-timing'
export const GENERATION_LAUNCH_MEASURE = 'ship-fast:click-to-preview'
const MAX_AGE_MS = 10 * 60 * 1000
const MAX_STORED_CHARS = 4096
const PHASES = [
  'accepted_click',
  'session_created',
  'navigation_started',
  'dashboard_mounted',
  'source_ready',
  'iframe_ready',
  'watchdog_forced_reveal',
  'presented',
  'backgrounded',
] as const
export type GenerationLaunchPhase = Exclude<
  (typeof PHASES)[number],
  'accepted_click' | 'session_created' | 'backgrounded'
>
export type GenerationLaunchTrace = {
  traceId: string
  sessionId?: string
  startedAtMs: number
  phases: Partial<Record<(typeof PHASES)[number], number>>
}
export type GenerationLaunchTimingRuntime = {
  now: () => number
  createId: () => string
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null
  isHidden: () => boolean
  subscribeVisibility: (callback: () => void) => () => void
  measure: (trace: GenerationLaunchTrace) => void
}

const validId = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(value)
const copyTrace = (trace: GenerationLaunchTrace): GenerationLaunchTrace => ({
  ...trace,
  phases: { ...trace.phases },
})
const parseTrace = (
  source: string | null,
  now: number,
): GenerationLaunchTrace | null => {
  if (!source || source.length > MAX_STORED_CHARS) return null
  try {
    const value: unknown = JSON.parse(source)
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null
    const record = value as Record<string, unknown>
    if (
      Object.keys(record).some(
        (key) =>
          !['traceId', 'sessionId', 'startedAtMs', 'phases'].includes(key),
      ) ||
      !validId(record.traceId) ||
      (record.sessionId !== undefined && !validId(record.sessionId)) ||
      typeof record.startedAtMs !== 'number' ||
      !Number.isFinite(record.startedAtMs) ||
      now < record.startedAtMs ||
      now - record.startedAtMs > MAX_AGE_MS ||
      !record.phases ||
      typeof record.phases !== 'object' ||
      Array.isArray(record.phases)
    )
      return null
    const phases: GenerationLaunchTrace['phases'] = {}
    for (const [key, milliseconds] of Object.entries(record.phases)) {
      if (
        !PHASES.includes(key as (typeof PHASES)[number]) ||
        typeof milliseconds !== 'number' ||
        !Number.isFinite(milliseconds) ||
        milliseconds < 0 ||
        milliseconds > MAX_AGE_MS
      )
        return null
      phases[key as (typeof PHASES)[number]] = milliseconds
    }
    if (phases.accepted_click !== 0) return null
    return {
      traceId: record.traceId,
      startedAtMs: record.startedAtMs,
      phases,
      ...(typeof record.sessionId === 'string'
        ? { sessionId: record.sessionId }
        : {}),
    }
  } catch {
    return null
  }
}

/** Explicit runtime makes the production state machine independently executable. */
export const createGenerationLaunchTiming = (
  runtime: GenerationLaunchTimingRuntime,
) => {
  let active: GenerationLaunchTrace | null = null
  let restored = false
  let unsubscribe: (() => void) | null = null
  const stop = () => {
    unsubscribe?.()
    unsubscribe = null
  }
  const save = () => {
    try {
      if (active)
        runtime.storage?.setItem(
          GENERATION_LAUNCH_TIMING_KEY,
          JSON.stringify(active),
        )
      else runtime.storage?.removeItem(GENERATION_LAUNCH_TIMING_KEY)
    } catch {
      /* Timing must never block generation when storage is unavailable. */
    }
  }
  const load = (): GenerationLaunchTrace | null => {
    if (!restored) {
      restored = true
      try {
        active = parseTrace(
          runtime.storage?.getItem(GENERATION_LAUNCH_TIMING_KEY) ?? null,
          runtime.now(),
        )
      } catch {
        active = null
      }
    }
    if (
      active &&
      (runtime.now() < active.startedAtMs ||
        runtime.now() - active.startedAtMs > MAX_AGE_MS)
    ) {
      active = null
      stop()
      save()
    }
    return active
  }
  const observeVisibility = () => {
    const trace = load()
    if (
      !trace ||
      trace.phases.presented !== undefined ||
      !runtime.isHidden() ||
      trace.phases.backgrounded !== undefined
    )
      return
    trace.phases.backgrounded = Math.max(0, runtime.now() - trace.startedAtMs)
    save()
  }
  const watch = () => {
    if (!unsubscribe && active && active.phases.presented === undefined) {
      unsubscribe = runtime.subscribeVisibility(observeVisibility)
    }
    observeVisibility()
  }
  const begin = (): string => {
    // Obtain a genuine ID before touching the previous trace or its listener.
    const traceId = runtime.createId()
    const startedAtMs = runtime.now()
    if (!validId(traceId) || !Number.isFinite(startedAtMs))
      throw new Error('Launch timing unavailable')
    stop()
    active = { traceId, startedAtMs, phases: { accepted_click: 0 } }
    restored = true
    save()
    watch()
    return active.traceId
  }
  const bindSession = (traceId: string, sessionId: string): void => {
    const trace = load()
    if (
      !trace ||
      trace.traceId !== traceId ||
      !validId(sessionId) ||
      (trace.sessionId !== undefined && trace.sessionId !== sessionId) ||
      trace.phases.presented !== undefined
    )
      return
    trace.sessionId = sessionId
    trace.phases.session_created ??= Math.max(
      0,
      runtime.now() - trace.startedAtMs,
    )
    save()
    watch()
  }
  const record = (sessionId: string, phase: GenerationLaunchPhase): void => {
    const trace = load()
    if (
      !trace ||
      trace.sessionId !== sessionId ||
      trace.phases.presented !== undefined ||
      trace.phases[phase] !== undefined
    )
      return
    watch()
    // Presentation is a separate observation, never inferred from server readiness.
    if (
      phase === 'presented' &&
      [
        'session_created',
        'navigation_started',
        'dashboard_mounted',
        'source_ready',
        'iframe_ready',
      ].some(
        (required) =>
          trace.phases[required as (typeof PHASES)[number]] === undefined,
      )
    )
      return
    trace.phases[phase] = Math.max(0, runtime.now() - trace.startedAtMs)
    save()
    if (phase === 'presented') {
      stop()
      try {
        runtime.measure(copyTrace(trace))
      } catch {
        /* User Timing is non-critical. */
      }
    }
  }
  const read = (): GenerationLaunchTrace | null => {
    const trace = load()
    watch()
    return trace ? copyTrace(trace) : null
  }
  return { begin, bindSession, record, read, dispose: stop }
}

let browserTiming: ReturnType<typeof createGenerationLaunchTiming> | null = null
const getBrowserTiming = () => {
  if (typeof window === 'undefined') return null
  if (browserTiming) return browserTiming
  let storage: GenerationLaunchTimingRuntime['storage'] = null
  try {
    storage = window.sessionStorage
  } catch {
    /* Memory-only timing remains usable. */
  }
  browserTiming = createGenerationLaunchTiming({
    now: () => performance.timeOrigin + performance.now(),
    createId: () => crypto.randomUUID(),
    storage,
    isHidden: () => document.visibilityState !== 'visible',
    subscribeVisibility: (callback) => {
      document.addEventListener('visibilitychange', callback)
      return () => document.removeEventListener('visibilitychange', callback)
    },
    measure: (trace) => {
      const duration = trace.phases.presented
      if (duration === undefined) return
      const name =
        GENERATION_LAUNCH_MEASURE +
        (trace.phases.backgrounded === undefined ? '' : ':backgrounded')
      // Explicit duration survives full navigation with a different timeOrigin.
      performance.clearMeasures(GENERATION_LAUNCH_MEASURE)
      performance.clearMeasures(`${GENERATION_LAUNCH_MEASURE}:backgrounded`)
      performance.measure(name, {
        end: performance.now(),
        duration,
        detail: trace,
      })
    },
  })
  return browserTiming
}

// Observability must never interrupt launch, navigation or preview rendering.
const withBrowserTiming = <Result>(
  fallback: Result,
  action: (timing: ReturnType<typeof createGenerationLaunchTiming>) => Result,
): Result => {
  try {
    const timing = getBrowserTiming()
    return timing ? action(timing) : fallback
  } catch {
    return fallback
  }
}

export const beginGenerationLaunchTiming = (): string | null =>
  withBrowserTiming<string | null>(null, (timing) => timing.begin())
export const bindGenerationLaunchTimingSession = (
  traceId: string | null,
  sessionId: string,
): void => {
  if (traceId !== null)
    withBrowserTiming(undefined, (timing) =>
      timing.bindSession(traceId, sessionId),
    )
}
export const recordGenerationLaunchPhase = (
  sessionId: string,
  phase: GenerationLaunchPhase,
): void => {
  withBrowserTiming(undefined, (timing) => timing.record(sessionId, phase))
}
export const readGenerationLaunchTiming = (): GenerationLaunchTrace | null =>
  withBrowserTiming<GenerationLaunchTrace | null>(null, (timing) =>
    timing.read(),
  )
