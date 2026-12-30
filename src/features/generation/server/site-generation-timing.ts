export type SiteTimingStatus =
  | 'settled'
  | 'cancelled'
  | 'failed'
  | 'unavailable'
export type SiteGenerationTimingSnapshot = Readonly<{
  runId: string
  sessionId: string
  startedAtUnixMs: number | null
  status: SiteTimingStatus
  measurementUnavailable: boolean
  finishedElapsedMs: number
  planResolvedElapsedMs: number | null
  plannedPaths: readonly string[] | null
  homePersistedElapsedMs: number | null
  pagePersistedElapsedMs: Readonly<Record<string, number>>
  pagePersistenceFailedElapsedMs: Readonly<Record<string, number>>
  generationFailedPaths: readonly string[]
  unresolvedPaths: readonly string[]
  lastSuccessfulPageElapsedMs: number | null
  allPagesPersistedElapsedMs: number | null
  siteConfirmedElapsedMs: number | null
}>

type FinishInput = {
  generatedPaths?: readonly string[]
  status: SiteTimingStatus
}

/** ACK receipt timings, not database commit time, rendering, or content quality. */
export const createSiteGenerationTiming = ({
  now,
  epochNow,
  runId,
  sessionId,
}: {
  now: () => number
  epochNow?: () => number
  runId: string
  sessionId: string
}) => {
  const started = now()
  const startedAtUnixMs = epochNow?.() ?? null
  if (
    !Number.isFinite(started) ||
    (startedAtUnixMs !== null && !Number.isFinite(startedAtUnixMs))
  )
    throw new Error('Invalid clock')
  let latest = started
  let planned: string[] | null = null
  let planResolvedElapsedMs: number | null = null
  let homeElapsed: number | null = null
  const persisted = new Map<string, number>()
  const persistenceFailed = new Map<string, number>()
  let final: SiteGenerationTimingSnapshot | null = null
  const elapsed = () => {
    const value = now()
    if (!Number.isFinite(value) || value < latest)
      throw new Error('Clock must be finite and monotonic')
    latest = value
    return value - started
  }
  const mutable = () => {
    if (final) throw new Error('Timing already finished')
  }
  const uniquePaths = (paths: readonly string[]) => {
    if (paths.some((path) => typeof path !== 'string' || !path.trim()))
      throw new Error('Invalid page path')
    return [...new Set(paths)]
  }
  const plannedPage = (path: string) => {
    if (!planned?.includes(path))
      throw new Error('Page is not in the resolved plan')
  }
  return {
    resolvePlan: (paths: readonly string[]): void => {
      const next = uniquePaths(paths)
      if (planned) {
        if (
          planned.length === next.length &&
          planned.every((path) => next.includes(path))
        )
          return
        throw new Error('Resolved plan cannot change')
      }
      mutable()
      planned = next
      planResolvedElapsedMs = elapsed()
    },
    homePersisted: (): void => {
      if (homeElapsed !== null) return
      mutable()
      homeElapsed = elapsed()
    },
    pagePersisted: (path: string): void => {
      plannedPage(path)
      if (persisted.has(path)) return
      mutable()
      if (persistenceFailed.has(path))
        throw new Error('Page already recorded as persistence failure')
      persisted.set(path, elapsed())
    },
    pagePersistenceFailed: (path: string): void => {
      plannedPage(path)
      if (persistenceFailed.has(path)) return
      mutable()
      if (persisted.has(path)) throw new Error('Page already persisted')
      persistenceFailed.set(path, elapsed())
    },
    finish: ({
      generatedPaths,
      status,
    }: FinishInput): SiteGenerationTimingSnapshot => {
      if (final) {
        if (status !== final.status)
          throw new Error('Terminal status cannot change')
        return final
      }
      const generated =
        generatedPaths === undefined ? null : uniquePaths(generatedPaths)
      if (generated?.some((path) => !planned?.includes(path)))
        throw new Error('Generated page is outside resolved plan')
      if (
        generated &&
        [...persisted.keys(), ...persistenceFailed.keys()].some(
          (path) => !generated.includes(path),
        )
      )
        throw new Error('Generated paths omit an acknowledged page')
      if (status === 'settled') {
        if (homeElapsed === null || planned === null)
          throw new Error('Cannot settle before homepage ACK and plan')
        if (
          generated === null &&
          planned.some(
            (path) => !persisted.has(path) && !persistenceFailed.has(path),
          )
        )
          throw new Error(
            'Settled generation results required for unfinished pages',
          )
        if (
          generated?.some(
            (path) => !persisted.has(path) && !persistenceFailed.has(path),
          )
        )
          throw new Error(
            'Cannot settle while a generated page persistence is pending',
          )
      }
      const generationFailed =
        status === 'settled' && generated !== null
          ? (planned ?? []).filter(
              (path) =>
                !generated.includes(path) &&
                !persisted.has(path) &&
                !persistenceFailed.has(path),
            )
          : []
      const unresolved = (planned ?? []).filter(
        (path) =>
          !persisted.has(path) &&
          !persistenceFailed.has(path) &&
          !generationFailed.includes(path),
      )
      const successes = [
        ...persisted.values(),
        ...(homeElapsed === null ? [] : [homeElapsed]),
      ]
      const lastSuccessful = successes.length ? Math.max(...successes) : null
      const allPersisted =
        status === 'settled' &&
        planned !== null &&
        homeElapsed !== null &&
        planned.every((path) => persisted.has(path))
      final = Object.freeze({
        runId,
        sessionId,
        startedAtUnixMs,
        status,
        measurementUnavailable: status === 'unavailable',
        finishedElapsedMs: elapsed(),
        planResolvedElapsedMs,
        plannedPaths: planned === null ? null : Object.freeze([...planned]),
        homePersistedElapsedMs: homeElapsed,
        pagePersistedElapsedMs: Object.freeze(Object.fromEntries(persisted)),
        pagePersistenceFailedElapsedMs: Object.freeze(
          Object.fromEntries(persistenceFailed),
        ),
        generationFailedPaths: Object.freeze(generationFailed),
        unresolvedPaths: Object.freeze(unresolved),
        lastSuccessfulPageElapsedMs: lastSuccessful,
        allPagesPersistedElapsedMs: allPersisted ? lastSuccessful : null,
        siteConfirmedElapsedMs: allPersisted
          ? Math.max(lastSuccessful!, planResolvedElapsedMs!)
          : null,
      })
      return final
    },
  }
}
