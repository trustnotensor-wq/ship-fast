import { cn } from '@/lib/utils'

/**
 * Slanted separator — a thin skewed divider used in the topbar to separate
 * the back button, URL bar, and right-side controls.
 */
export function SlantedSeparator({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'h-full w-px shrink-0 self-stretch skew-x-[-18deg] bg-white/10',
        className,
      )}
    />
  )
}
