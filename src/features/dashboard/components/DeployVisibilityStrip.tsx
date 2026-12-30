import { Crown, Eye, EyeOff } from 'lucide-react'
import { Checkbox } from '@/components/ui/checkbox'
import { cn } from '#/lib/utils'

export type DeployVisibilityStripProps = {
  isPrivate: boolean
  canMakePrivate: boolean
  isToggling: boolean
  onToggle: () => void
  /** Compact mode — for tooltip preview (no description text, smaller) */
  compact?: boolean
}

/**
 * Shared visibility strip used in both the deploy tooltip preview and
 * the full deploy popover. No duplication — same component, different mode.
 */
export function DeployVisibilityStrip({
  isPrivate,
  canMakePrivate,
  isToggling,
  onToggle,
  compact = false,
}: DeployVisibilityStripProps) {
  return (
    <div
      className={cn(
        'group flex cursor-pointer items-center gap-3 rounded-xl border transition-all',
        compact ? 'p-2' : 'p-3',
        isPrivate
          ? 'border-cyan-300/30 bg-cyan-300/[0.08] hover:border-cyan-300/45 hover:bg-cyan-300/[0.12]'
          : 'border-emerald-300/25 bg-emerald-300/[0.06] hover:border-emerald-300/40 hover:bg-emerald-300/[0.1]',
        !canMakePrivate &&
          'border-amber-300/25 bg-amber-300/[0.06] hover:border-amber-300/40 hover:bg-amber-300/[0.1]',
      )}
      onClick={onToggle}
      role="button"
      tabIndex={0}
      aria-label={
        canMakePrivate
          ? isPrivate
            ? 'Generation is private — click to make public'
            : 'Generation is public — click to make private'
          : 'Make private — requires Pro'
      }
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onToggle()
        }
      }}
    >
      <span
        className={cn(
          'grid shrink-0 place-items-center rounded-lg border transition-colors',
          compact ? 'size-7' : 'size-9',
          isPrivate
            ? 'border-cyan-300/30 bg-cyan-300/15 text-cyan-200'
            : 'border-emerald-300/30 bg-emerald-300/15 text-emerald-200',
        )}
      >
        {isPrivate ? (
          <EyeOff
            className={compact ? 'size-3.5' : 'size-4'}
            strokeWidth={1.8}
          />
        ) : (
          <Eye className={compact ? 'size-3.5' : 'size-4'} strokeWidth={1.8} />
        )}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span
            className={cn(
              'font-semibold text-white',
              compact ? 'text-xs' : 'text-sm',
            )}
          >
            {isPrivate ? 'Private' : 'Public'}
          </span>
          {!isPrivate && (
            <span className="rounded-full bg-emerald-300/15 px-1.5 py-0.5 font-mono text-[8px] font-bold tracking-[0.1em] text-emerald-200">
              LIVE
            </span>
          )}
          {!canMakePrivate && (
            <span className="flex items-center gap-0.5 rounded-full border border-amber-300/25 bg-amber-300/10 px-1.5 py-0.5 text-[7px] font-bold leading-none tracking-[0.06em] text-amber-200">
              <Crown className="size-2.5" strokeWidth={2.2} />
              PRO
            </span>
          )}
        </div>
        {!compact && (
          <p className="m-0 mt-0.5 text-[11px] leading-relaxed text-white/45">
            {isPrivate
              ? 'Only you and admins can see this site.'
              : canMakePrivate
                ? 'Visible in the public gallery.'
                : 'Public by default. Upgrade to make private.'}
          </p>
        )}
      </div>
      <Checkbox
        checked={isPrivate}
        disabled={isToggling || !canMakePrivate}
        className="pointer-events-none"
        tabIndex={-1}
        aria-hidden="true"
      />
    </div>
  )
}
