import { cn } from '@/lib/utils'
import { MAX_PROMPT_LENGTH } from '@/lib/home/constants'

const VISIBILITY_THRESHOLD = Math.floor(MAX_PROMPT_LENGTH * 0.8) // 4000
const WARNING_THRESHOLD = Math.floor(MAX_PROMPT_LENGTH * 0.9) // 4500

export type PromptCharCounterProps = {
  /** Current character count. */
  count: number
  /** Maximum allowed. Defaults to MAX_PROMPT_LENGTH. */
  max?: number
  /** Override the threshold at which the counter becomes visible. */
  visibilityThreshold?: number
  className?: string
}

/**
 * Character counter for prompt textareas. Hidden until the caller approaches
 * the limit (80% by default), then shows `N/max`. Turns amber at 90% and red
 * at the hard cap so the user is warned before input is silently truncated.
 */
export function PromptCharCounter({
  count,
  max = MAX_PROMPT_LENGTH,
  visibilityThreshold = VISIBILITY_THRESHOLD,
  className,
}: PromptCharCounterProps) {
  if (count < visibilityThreshold) return null
  const remaining = max - count
  const isAtCap = remaining <= 0
  const isWarning = count >= WARNING_THRESHOLD
  return (
    <span
      aria-live="polite"
      className={cn(
        'shrink-0 font-sans text-[10px] font-medium tabular-nums leading-none transition-colors',
        isAtCap
          ? 'text-red-400'
          : isWarning
            ? 'text-amber-300/90'
            : 'text-cyan-200/60',
        className,
      )}
    >
      {count}/{max}
    </span>
  )
}
