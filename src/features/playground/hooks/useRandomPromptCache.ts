import { useCallback, useEffect, useRef, useState } from 'react'
import { fetchRandomPrompts } from '@/features/playground/lib/random-prompt-client'

const BATCH_SIZE = 15
const REFILL_THRESHOLD = 3

/**
 * Prefetches random prompts from /api/random-prompt in batches.
 * On mount, fetches BATCH_SIZE prompts. Each `pop()` returns one prompt
 * from the cache. When the cache drops to REFILL_THRESHOLD, the next
 * batch is fetched automatically in the background.
 */
export const useRandomPromptCache = () => {
  const cacheRef = useRef<string[]>([])
  const fetchingRef = useRef(false)
  const [cacheSize, setCacheSize] = useState(0)
  const [isPrefetching, setIsPrefetching] = useState(false)

  const fetchBatch = useCallback(async () => {
    if (fetchingRef.current) return
    fetchingRef.current = true
    setIsPrefetching(true)
    try {
      const res = await fetchRandomPrompts(`count=${BATCH_SIZE}`)
      if (!res.ok) return
      const data = (await res.json()) as { prompts?: string[] }
      if (!data.prompts?.length) return
      cacheRef.current = [...cacheRef.current, ...data.prompts]
      setCacheSize(cacheRef.current.length)
    } catch {
      // Fail silently — user can still type manually
    } finally {
      fetchingRef.current = false
      setIsPrefetching(false)
    }
  }, [])

  // Prefetch on mount
  useEffect(() => {
    if (cacheRef.current.length === 0) void fetchBatch()
  }, [fetchBatch])

  const pop = useCallback((): string | null => {
    const cache = cacheRef.current
    if (cache.length === 0) return null
    const [next, ...rest] = cache
    cacheRef.current = rest
    setCacheSize(rest.length)
    // Refill when running low
    if (rest.length <= REFILL_THRESHOLD) void fetchBatch()
    return next ?? null
  }, [fetchBatch])

  return {
    pop,
    cacheSize,
    isPrefetching,
    isEmpty: cacheSize === 0 && !isPrefetching,
  }
}
