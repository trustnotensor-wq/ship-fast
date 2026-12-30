import { cn } from '@/lib/utils'

export type URLBarProps = {
  url: string
  isReady?: boolean
  className?: string
}

/**
 * URL bar — no rounded-pill shell. Expands to fill available topbar width.
 * Renders as a clickable link with a status dot.
 */
export function URLBar({ url, isReady = true, className }: URLBarProps) {
  if (!url) return null
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Current preview URL"
      className={cn(
        'flex min-w-0 flex-1 items-center gap-2 text-sm',
        'underline decoration-white/20 decoration-1 underline-offset-2 hover:decoration-white/40',
        className,
      )}
    >
      <span
        className={cn(
          'size-1.5 shrink-0 rounded-full',
          isReady ? 'bg-emerald-300/80' : 'bg-cyan-300/60',
        )}
      />
      <span className="min-w-0 truncate font-mono text-xs text-white/48">
        {url}
      </span>
    </a>
  )
}
