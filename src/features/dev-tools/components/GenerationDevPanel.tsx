import { useEffect, useMemo, useRef, useState } from 'react'
import { useRouterState } from '@tanstack/react-router'
import { useQuery } from 'convex/react'
import {
  Activity,
  ChevronDown,
  ChevronUp,
  Maximize2,
  Minimize2,
  X,
} from 'lucide-react'

import { api } from '../../../../convex/_generated/api'
import { usePanelResize } from '@/features/dev-tools/hooks/use-panel-resize'
import { shouldShowDevTools } from '@/features/dev-tools/lib/dev-tools-visibility'

type PanelState = 'collapsed' | 'expanded' | 'hidden'

type GenerationDevPanelProps = {
  docked?: boolean
  initialPanelState?: PanelState
  onCollapseToDock?: () => void
}

type GenerationEvent = {
  _id?: string
  eventType?: string
  message?: string
  previewVersion?: number
  createdAt?: number
  elapsedMs?: number
  cost?: number
  provider?: string
  error?: string
  quotaHit?: boolean
  cacheHit?: boolean
}

type GenerationView = {
  events?: GenerationEvent[]
  session?: {
    sessionId?: string
    status?: string
    previewVersion?: number
    elapsed?: number | null
    prompt?: string
  }
}

function extractSessionId(pathname: string): string | null {
  const match = pathname.match(/^\/generate\/([a-zA-Z0-9_-]+)/)
  return match?.[1] ?? null
}

function formatTime(ts?: number): string {
  if (!ts) return '--'
  return new Date(ts).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    fractionalSecondDigits: 3,
  })
}

function formatCost(cost?: number): string {
  if (cost === undefined || cost === null) return '--'
  if (cost < 0.01) return `$${cost.toFixed(6)}`
  return `$${cost.toFixed(4)}`
}

function formatElapsed(ms?: number): string {
  if (!ms && ms !== 0) return '--'
  if (ms < 1000) return `${ms}ms`
  return `${(ms / 1000).toFixed(1)}s`
}

const EVENT_COLORS: Record<string, string> = {
  log: 'text-white/60',
  status: 'text-cyan-300',
  task: 'text-violet-300',
  preview_ready: 'text-emerald-300',
  ready: 'text-emerald-300',
  error: 'text-red-400',
  broadcast: 'text-amber-300',
}

const EVENT_BG: Record<string, string> = {
  log: 'bg-white/[0.02]',
  status: 'bg-cyan-500/[0.04]',
  task: 'bg-violet-500/[0.04]',
  preview_ready: 'bg-emerald-500/[0.06]',
  ready: 'bg-emerald-500/[0.06]',
  error: 'bg-red-500/[0.08]',
  broadcast: 'bg-amber-500/[0.04]',
}

export function GenerationDevPanel({
  docked = false,
  initialPanelState = 'collapsed',
  onCollapseToDock,
}: GenerationDevPanelProps) {
  const [isClient, setIsClient] = useState(false)

  useEffect(() => {
    setIsClient(true)
  }, [])

  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  })

  // AppProviders owns Convex globally whenever it is configured, so this is
  // safe on every development route.
  const shouldMount = isClient && shouldShowDevTools()

  if (!shouldMount) return null

  return (
    <GenerationDevPanelInner
      docked={docked}
      pathname={pathname}
      initialPanelState={initialPanelState}
      onCollapseToDock={onCollapseToDock}
    />
  )
}

function GenerationDevPanelInner({
  docked,
  pathname,
  initialPanelState,
  onCollapseToDock,
}: {
  docked: boolean
  pathname: string
  initialPanelState: PanelState
  onCollapseToDock?: () => void
}) {
  const [panelState, setPanelState] = useState<PanelState>(initialPanelState)
  const [autoScroll, setAutoScroll] = useState(true)
  const scrollRef = useRef<HTMLDivElement>(null)
  const { height, isFull, onResizeStart, toggleFull } = usePanelResize(
    'generation-dev-panel-height',
    420,
  )

  const sessionId = useMemo(() => extractSessionId(pathname), [pathname])

  const generationView = useQuery(
    api.sessions.getGenerationProgress,
    sessionId ? { lookup: sessionId } : 'skip',
  ) as GenerationView | null | undefined

  const events = generationView?.events ?? []

  useEffect(() => {
    if (autoScroll && scrollRef.current && panelState === 'expanded') {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [events, autoScroll, panelState])

  // Aggregate cost/usage stats
  const totalCost = events.reduce((sum, e) => sum + (e.cost ?? 0), 0)
  const lastElapsed = events[events.length - 1]?.elapsedMs
  const errorCount = events.filter((e) => e.error).length
  const cacheHits = events.filter((e) => e.cacheHit).length
  const quotaHits = events.filter((e) => e.quotaHit).length
  const providers = new Set(events.map((e) => e.provider).filter(Boolean))

  // When collapsed/hidden and a dock callback is provided, delegate back
  // to the combined dock pill instead of rendering our own collapsed state.
  useEffect(() => {
    if (
      onCollapseToDock &&
      (panelState === 'hidden' || panelState === 'collapsed')
    ) {
      onCollapseToDock()
    }
  }, [onCollapseToDock, panelState])

  if (
    onCollapseToDock &&
    (panelState === 'hidden' || panelState === 'collapsed')
  ) {
    return null
  }

  if (panelState === 'hidden') {
    return (
      <button
        type="button"
        onClick={() => setPanelState('collapsed')}
        className={`${docked ? '' : 'fixed bottom-4 left-4 z-[901]'} rounded-full border border-white/10 bg-[#0d111b]/95 px-3 py-1.5 text-xs font-mono text-white/60 shadow-lg backdrop-blur-xl hover:text-white`}
        aria-label="Show generation dev panel"
      >
        <Activity className="inline size-3" aria-hidden="true" /> Gen
      </button>
    )
  }

  if (panelState === 'collapsed') {
    return (
      <button
        type="button"
        onClick={() => setPanelState('expanded')}
        className={`${docked ? '' : 'fixed bottom-4 left-4 z-[901]'} flex items-center gap-2 rounded-full border border-white/10 bg-[#0d111b]/95 px-3 py-1.5 text-xs font-mono text-white/60 shadow-lg backdrop-blur-xl hover:text-white`}
        aria-label="Expand generation dev panel"
      >
        <Activity className="size-3" aria-hidden="true" />
        Gen
        {totalCost > 0 && (
          <span className="rounded-full bg-emerald-500/20 px-1.5 text-[10px] text-emerald-300">
            {formatCost(totalCost)}
          </span>
        )}
        {errorCount > 0 && (
          <span className="rounded-full bg-red-500/20 px-1.5 text-[10px] text-red-300">
            {errorCount}
          </span>
        )}
        <ChevronUp className="size-3" aria-hidden="true" />
      </button>
    )
  }

  return (
    <div
      data-testid="generation-dev-panel"
      style={{ height }}
      className="fixed bottom-0 left-0 z-[901] flex w-full flex-col border-t border-r border-white/10 bg-[#0d111b]/96 shadow-[0_-8px_32px_rgba(0,0,0,0.4)] backdrop-blur-xl"
    >
      {/* Resize handle */}
      <div
        onMouseDown={onResizeStart}
        className="group absolute -top-1 left-0 right-0 flex h-2 cursor-ns-resize items-center justify-center"
        aria-label="Drag to resize"
      >
        <div className="h-0.5 w-12 rounded-full bg-white/15 transition-colors group-hover:bg-white/30" />
      </div>
      {/* Header */}
      <div className="flex shrink-0 items-center justify-between border-b border-white/10 px-3 py-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-white/80">
          <Activity className="size-3.5 text-cyan-300" aria-hidden="true" />
          Generation
          <span className="rounded-full border border-cyan-300/20 bg-cyan-300/10 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.12em] text-cyan-200">
            localhost
          </span>
          <span className="max-w-[180px] truncate font-mono text-[10px] text-white/40">
            {sessionId}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setAutoScroll((v) => !v)}
            className={`rounded px-1.5 py-0.5 text-[10px] font-mono uppercase transition-colors ${
              autoScroll ? 'text-cyan-300' : 'text-white/40 hover:text-white/70'
            }`}
            aria-label="Toggle auto-scroll"
          >
            Auto
          </button>
          <button
            type="button"
            onClick={toggleFull}
            className="grid size-6 place-items-center rounded text-white/40 hover:text-white/70"
            aria-label={isFull ? 'Restore height' : 'Maximize height'}
          >
            {isFull ? (
              <Minimize2 className="size-3.5" aria-hidden="true" />
            ) : (
              <Maximize2 className="size-3.5" aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setPanelState('collapsed')}
            className="grid size-6 place-items-center rounded text-white/40 hover:text-white/70"
            aria-label="Collapse generation panel"
          >
            <ChevronDown className="size-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => setPanelState('hidden')}
            className="grid size-6 place-items-center rounded text-white/40 hover:text-white/70"
            aria-label="Hide generation panel"
          >
            <X className="size-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Stats bar */}
      <div className="flex shrink-0 flex-wrap gap-x-4 gap-y-1 border-b border-white/[0.06] px-3 py-1.5 font-mono text-[10px]">
        <span className="text-white/40">
          status:{' '}
          <span className="text-white/80">
            {generationView?.session?.status ?? '--'}
          </span>
        </span>
        <span className="text-white/40">
          cost:{' '}
          <span className="text-emerald-300">{formatCost(totalCost)}</span>
        </span>
        <span className="text-white/40">
          elapsed:{' '}
          <span className="text-white/80">{formatElapsed(lastElapsed)}</span>
        </span>
        <span className="text-white/40">
          events: <span className="text-white/80">{events.length}</span>
        </span>
        {providers.size > 0 && (
          <span className="text-white/40">
            providers:{' '}
            <span className="text-violet-300">{[...providers].join(', ')}</span>
          </span>
        )}
        {cacheHits > 0 && (
          <span className="text-white/40">
            cache: <span className="text-cyan-300">{cacheHits} hits</span>
          </span>
        )}
        {quotaHits > 0 && (
          <span className="text-white/40">
            quota: <span className="text-amber-300">{quotaHits} hits</span>
          </span>
        )}
        {errorCount > 0 && (
          <span className="text-red-400">{errorCount} errors</span>
        )}
      </div>

      {/* Event timeline */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto overflow-x-hidden font-mono text-[11px] leading-relaxed"
      >
        {events.length === 0 ? (
          <div className="px-3 py-6 text-center text-white/30">
            No generation events yet. Start a generation to see cost, usage, and
            event details.
          </div>
        ) : (
          events.map((event, i) => {
            const eventType = event.eventType ?? 'log'
            const color = EVENT_COLORS[eventType] ?? 'text-white/60'
            const bg = EVENT_BG[eventType] ?? 'bg-white/[0.02]'
            return (
              <div
                key={event._id ?? i}
                className={`flex gap-2 border-b border-white/[0.03] px-3 py-1 ${bg}`}
              >
                <span className="shrink-0 text-white/30">
                  {formatTime(event.createdAt)}
                </span>
                <span
                  className={`shrink-0 w-[88px] truncate font-bold ${color}`}
                >
                  {eventType}
                </span>
                <span className="min-w-0 flex-1 break-all whitespace-pre-wrap text-white/80">
                  {event.message ?? ''}
                </span>
                {event.cost !== undefined && event.cost > 0 && (
                  <span className="shrink-0 text-emerald-300">
                    {formatCost(event.cost)}
                  </span>
                )}
                {event.provider && (
                  <span className="shrink-0 text-violet-300/70">
                    {event.provider}
                  </span>
                )}
                {event.cacheHit && (
                  <span className="shrink-0 text-cyan-300/70">cache</span>
                )}
                {event.error && (
                  <span className="shrink-0 text-red-400">{event.error}</span>
                )}
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}
