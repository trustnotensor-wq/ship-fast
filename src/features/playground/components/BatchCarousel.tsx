import { useEffect, useRef } from 'react'
import { Loader2, XCircle } from 'lucide-react'

import { cn } from '@/lib/utils'
import { useGenerationView } from '@/features/session/hooks/useGenerationView'
import { selectGenerationPreviewSource } from '../utils/preview-source'
import type { BatchSlot } from '../hooks/useBatchGeneration'

export type { BatchSlot } from '../hooks/useBatchGeneration'

const StatusDot = ({ status }: { status: BatchSlot['status'] }) => {
  const color =
    status === 'done'
      ? 'bg-emerald-400'
      : status === 'error'
        ? 'bg-red-400'
        : status === 'creating' || status === 'generating'
          ? 'bg-amber-400 animate-pulse'
          : 'bg-white/20'
  return <span className={cn('size-2 shrink-0 rounded-full', color)} />
}

type GenerationView = {
  latestPreview?: { html?: string } | null
  homeModule?: { source?: string } | null
  session?: { status?: string }
}

/** Live card that subscribes to a session's generation view via Convex. */
const BatchCardLive = ({ slot }: { slot: BatchSlot }) => {
  const view = useGenerationView(
    slot.sessionId ? { lookup: slot.sessionId } : 'skip',
  ) as GenerationView | undefined

  const sessionStatus = view?.session?.status
  const previewSource = view
    ? selectGenerationPreviewSource({
        html: view.latestPreview?.html,
        homeModuleSource: view.homeModule?.source,
      })
    : undefined

  const isDone =
    sessionStatus === 'preview_ready' ||
    (sessionStatus === 'completed' && !!previewSource)
  const isFailed = sessionStatus === 'failed' || slot.status === 'error'
  const isLoading =
    slot.status === 'creating' || slot.status === 'generating' || !previewSource

  return (
    <div className="flex h-full w-full shrink-0 snap-start snap-always flex-col overflow-hidden">
      <div className="flex shrink-0 items-center gap-2 border-b border-white/6 px-4 py-3">
        <StatusDot
          status={isDone ? 'done' : isFailed ? 'error' : 'generating'}
        />
        <p className="line-clamp-2 text-sm leading-relaxed text-white/72">
          {slot.prompt}
        </p>
      </div>
      <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-[#0a0b12]">
        {previewSource && slot.sessionId ? (
          <iframe
            srcDoc={previewSource}
            title={slot.id}
            className="size-full border-0"
            sandbox="allow-scripts"
          />
        ) : isFailed ? (
          <div className="flex flex-col items-center gap-1.5 px-4 text-center">
            <XCircle className="size-5 text-red-400/64" />
            <p className="text-[10px] text-red-400/80">
              {slot.error ?? 'Generation failed'}
            </p>
          </div>
        ) : isLoading ? (
          <div className="flex flex-col items-center gap-2">
            <Loader2 className="size-6 animate-spin text-white/24" />
            <p className="text-[10px] text-white/32">
              {slot.status === 'creating' ? 'Creating...' : 'Generating...'}
            </p>
          </div>
        ) : (
          <p className="text-[10px] text-white/16">Waiting...</p>
        )}
      </div>
    </div>
  )
}

export const BatchCarousel = ({ slots }: { slots: BatchSlot[] }) => {
  const scrollerRef = useRef<HTMLDivElement>(null)
  const prevCountRef = useRef(0)

  // Auto-scroll to the newest slide whenever a new slot is appended.
  useEffect(() => {
    const scroller = scrollerRef.current
    if (!scroller) return
    if (slots.length > prevCountRef.current) {
      const newest = scroller.lastElementChild as HTMLElement | null
      newest?.scrollIntoView({ behavior: 'smooth', inline: 'end' })
    }
    prevCountRef.current = slots.length
  }, [slots.length])

  if (slots.length === 0) return null
  const done = slots.filter((s) => s.status === 'done').length
  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      <div className="flex shrink-0 items-center justify-between px-6 py-2">
        <span className="text-xs font-bold tracking-wide text-white/72">
          Batch · {done}/{slots.length} done
        </span>
      </div>
      <div
        ref={scrollerRef}
        className="flex h-full min-h-0 flex-1 items-stretch gap-3 overflow-x-auto px-6 pb-4 [scroll-snap-type:x_mandatory] [scroll-behavior:smooth]"
      >
        {slots.map((slot) => (
          <BatchCardLive key={slot.id} slot={slot} />
        ))}
      </div>
    </div>
  )
}
