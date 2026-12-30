import { useMemo } from 'react'
import { CheckCircle2, Clock, Loader2, XCircle } from 'lucide-react'

import { cn } from '@/lib/utils'
import type { Id } from '../../../../convex/_generated/dataModel'
import { GeneratedModulePreview } from '@/features/generation/components/GeneratedModulePreview'
import { selectGenerationPreviewSource } from '../utils/preview-source'

type GenerationView = {
  [key: string]: unknown
  events: Array<{
    _id?: string
    eventType?: string
    message?: string
    createdAt?: number
    elapsedMs?: number
    error?: string
    [key: string]: unknown
  }>
  homeModule?: {
    moduleKey?: string
    source: string
    status: string
    updatedAt: number
    [key: string]: unknown
  } | null
  latestPreview?: {
    html?: string
    siteSpecJson?: string
    version?: number
    [key: string]: unknown
  } | null
  session: {
    sessionId: Id<'sessions'>
    status: string | undefined
    prompt: string
    elapsed?: number | null
    engineVersion?: string
    [key: string]: unknown
  }
  siteSpec?: {
    specJson?: string
    updatedAt?: number
    [key: string]: unknown
  } | null
  tasks: Array<{
    _id?: string
    taskKey?: string
    title: string
    status: string
    order?: number
    [key: string]: unknown
  }>
}

type SlotState = {
  sessionId: Id<'sessions'> | null
  status: 'idle' | 'creating' | 'generating' | 'done' | 'error'
  error?: string
  view: GenerationView | null | undefined
}

type PlaygroundPanelProps = {
  label: string
  side: 'left' | 'right'
  slot: SlotState
  prompt: string
}

const StatusBadge = ({ status }: { status: string }) => {
  const color =
    status === 'preview_ready'
      ? 'text-emerald-400 border-emerald-400/24 bg-emerald-400/8'
      : status === 'failed'
        ? 'text-red-400 border-red-400/24 bg-red-400/8'
        : status === 'streaming' ||
            status === 'queued' ||
            status === 'validating'
          ? 'text-amber-400 border-amber-400/24 bg-amber-400/8'
          : 'text-white/48 border-white/12 bg-white/4'

  const icon =
    status === 'preview_ready' ? (
      <CheckCircle2 className="size-3" />
    ) : status === 'failed' ? (
      <XCircle className="size-3" />
    ) : status === 'streaming' ||
      status === 'queued' ||
      status === 'validating' ? (
      <Loader2 className="size-3 animate-spin" />
    ) : (
      <Clock className="size-3" />
    )

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider',
        color,
      )}
    >
      {icon}
      {status.replace(/_/g, ' ')}
    </span>
  )
}

const TaskList = ({ tasks }: { tasks: GenerationView['tasks'] }) => (
  <div className="flex flex-col gap-1 px-4 py-2">
    {tasks.map((task, i) => (
      <div
        key={task._id ?? i}
        className="flex items-center gap-2 text-xs text-white/56"
      >
        {task.status === 'succeeded' || task.status === 'completed' ? (
          <CheckCircle2 className="size-3 shrink-0 text-emerald-400" />
        ) : task.status === 'failed' ? (
          <XCircle className="size-3 shrink-0 text-red-400" />
        ) : task.status === 'running' || task.status === 'pending' ? (
          <Loader2 className="size-3 shrink-0 animate-spin text-amber-400" />
        ) : (
          <Clock className="size-3 shrink-0 text-white/24" />
        )}
        <span className="truncate">{task.title}</span>
      </div>
    ))}
  </div>
)

const EventLog = ({ events }: { events: GenerationView['events'] }) => {
  const visibleEvents = useMemo(
    () => events.filter((e) => e.message || e.error).slice(-12),
    [events],
  )

  if (visibleEvents.length === 0) return null

  return (
    <div className="max-h-32 overflow-y-auto border-t border-white/6 px-4 py-2">
      {visibleEvents.map((event, i) => (
        <p
          key={event._id ?? i}
          className={cn(
            'truncate text-[11px] leading-5',
            event.error ? 'text-red-400/80' : 'text-white/36',
          )}
        >
          {event.error ?? event.message}
        </p>
      ))}
    </div>
  )
}

export const PlaygroundPanel = ({
  label,
  side,
  slot,
  prompt,
}: PlaygroundPanelProps) => {
  const view = slot.view
  const session = view?.session
  const status = session?.status ?? slot.status
  const previewSource = selectGenerationPreviewSource({
    html: view?.latestPreview?.html,
    homeModuleSource: view?.homeModule?.source,
  })

  const elapsed = session?.elapsed

  return (
    <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
      {/* Panel header */}
      <div className="flex shrink-0 items-center justify-between border-b border-white/6 px-4 py-2">
        <div className="flex items-center gap-2">
          <span
            className={cn(
              'size-2 rounded-full',
              side === 'left' ? 'bg-indigo-400' : 'bg-cyan-400',
            )}
          />
          <span className="text-xs font-bold tracking-wide text-white/72">
            {label}
          </span>
        </div>
        <div className="flex items-center gap-2">
          {elapsed != null && elapsed > 0 && (
            <span className="text-[10px] tabular-nums text-white/32">
              {(elapsed / 1000).toFixed(1)}s
            </span>
          )}
          {status !== 'idle' && <StatusBadge status={status} />}
        </div>
      </div>

      {/* Tasks */}
      {view?.tasks && view.tasks.length > 0 && <TaskList tasks={view.tasks} />}

      {/* Preview area */}
      <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden">
        {status === 'idle' && (
          <p className="text-sm text-white/20">Enter a prompt above to start</p>
        )}

        {(status === 'creating' ||
          (status === 'generating' && !previewSource) ||
          status === 'queued' ||
          status === 'validating' ||
          status === 'streaming') &&
          !previewSource && (
            <div className="flex flex-col items-center gap-3">
              <Loader2 className="size-8 animate-spin text-white/24" />
              <p className="text-xs text-white/32">
                {status === 'creating'
                  ? 'Creating session...'
                  : 'Generating...'}
              </p>
            </div>
          )}

        {status === 'error' && (
          <div className="flex flex-col items-center gap-2 px-8 text-center">
            <XCircle className="size-6 text-red-400/64" />
            <p className="text-xs text-red-400/80">
              {slot.error ?? 'Generation failed'}
            </p>
          </div>
        )}

        {status === 'failed' && !previewSource && (
          <div className="flex flex-col items-center gap-2 px-8 text-center">
            <XCircle className="size-6 text-red-400/64" />
            <p className="text-xs text-red-400/80">Generation failed</p>
            {view?.events?.find((e) => e.error) && (
              <p className="text-[11px] text-red-400/56">
                {view.events.find((e) => e.error)?.error}
              </p>
            )}
          </div>
        )}

        {previewSource && slot.sessionId && (
          <div className="size-full">
            <GeneratedModulePreview
              source={previewSource}
              sessionId={slot.sessionId}
              siteSpecJson={
                view?.latestPreview?.siteSpecJson ?? view?.siteSpec?.specJson
              }
              prompt={prompt}
            />
          </div>
        )}
      </div>

      {/* Event log */}
      {view?.events && <EventLog events={view.events} />}
    </div>
  )
}
