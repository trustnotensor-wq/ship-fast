import { useCallback, useEffect, useRef, useState } from 'react'
import { Loader2, Sparkles } from 'lucide-react'

import { cn } from '@/lib/utils'

type HoverGenerateButtonProps = {
  /** Called once each time the hover countdown completes. */
  onTrigger: () => void
  /** Disable interaction (e.g. while a generation is in flight). */
  disabled?: boolean
  /** Optional label suffix, e.g. the active category name. */
  label?: string
}

const COUNTDOWN_MS = 1500
const TICK_MS = 50

/**
 * A button that, while hovered, runs a 1.5-second countdown. When the
 * countdown elapses it fires `onTrigger` and immediately restarts, so staying
 * hovered keeps generating successive sites. Leaving the button cancels and
 * resets.
 */
export const HoverGenerateButton = ({
  onTrigger,
  disabled,
  label,
}: HoverGenerateButtonProps) => {
  const [elapsed, setElapsed] = useState(0)
  const [isHovering, setIsHovering] = useState(false)
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const elapsedRef = useRef(0)
  const onTriggerRef = useRef(onTrigger)
  onTriggerRef.current = onTrigger

  const clearTick = useCallback(() => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current)
      intervalRef.current = null
    }
  }, [])

  const startCountdown = useCallback(() => {
    clearTick()
    elapsedRef.current = 0
    setElapsed(0)
    intervalRef.current = setInterval(() => {
      // Elapsed is tracked in a ref so the trigger fires outside the
      // setElapsed updater — calling onTrigger inside an updater setStates
      // the parent mid-render (and StrictMode double-invokes updaters,
      // which would fire it twice).
      elapsedRef.current += TICK_MS
      const completed = elapsedRef.current >= COUNTDOWN_MS
      if (completed) elapsedRef.current = 0
      setElapsed(elapsedRef.current)
      if (completed) onTriggerRef.current()
    }, TICK_MS)
  }, [clearTick])

  const handleEnter = useCallback(() => {
    if (disabled) return
    setIsHovering(true)
    startCountdown()
  }, [disabled, startCountdown])

  const handleLeave = useCallback(() => {
    setIsHovering(false)
    clearTick()
    setElapsed(0)
  }, [clearTick])

  useEffect(() => () => clearTick(), [clearTick])

  const progress = Math.min(100, (elapsed / COUNTDOWN_MS) * 100)
  const remainingMs = Math.max(0, COUNTDOWN_MS - elapsed)
  const remainingSec = (remainingMs / 1000).toFixed(1)
  const isArmed = isHovering && !disabled

  return (
    <button
      type="button"
      disabled={disabled}
      onMouseEnter={handleEnter}
      onMouseLeave={handleLeave}
      onFocus={handleEnter}
      onBlur={handleLeave}
      className={cn(
        'relative flex h-[52px] items-center gap-2 overflow-hidden rounded-xl border px-5 text-sm font-bold transition-all disabled:opacity-40',
        isArmed
          ? 'border-cyan-400/60 text-cyan-200'
          : 'border-white/12 bg-white/[0.04] text-white/64 hover:border-white/24 hover:text-white/80',
      )}
      title="Hover to start a 1.5-second countdown — a random site generates when it hits zero. Stay hovered to keep generating."
    >
      {isArmed && (
        <span
          className="absolute inset-y-0 left-0 bg-cyan-400/12 transition-[width] duration-50 ease-linear"
          style={{ width: `${progress}%` }}
        />
      )}
      <span className="relative flex items-center gap-2">
        {disabled ? (
          <Loader2 className="size-4 animate-spin" />
        ) : (
          <Sparkles className="size-4" />
        )}
        {isArmed
          ? `Generating in ${remainingSec}s…`
          : `Hover to generate${label ? ` · ${label}` : ''}`}
      </span>
    </button>
  )
}
