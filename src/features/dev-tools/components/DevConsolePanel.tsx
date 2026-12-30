import { useEffect, useRef, useState } from 'react'
import {
  ChevronDown,
  ChevronUp,
  Copy,
  Maximize2,
  Minimize2,
  Trash2,
  X,
} from 'lucide-react'

import type { LogEntry, LogLevel } from '@/features/dev-tools/server/log-buffer'
import { usePanelResize } from '../hooks/use-panel-resize'
import { shouldShowDevTools } from '../lib/dev-tools-visibility'

type PanelState = 'collapsed' | 'expanded' | 'hidden'

type DevConsolePanelProps = {
  docked?: boolean
  initialPanelState?: PanelState
  onCollapseToDock?: () => void
}

const LEVEL_COLORS: Record<LogLevel, string> = {
  log: 'text-white/70',
  warn: 'text-amber-300',
  error: 'text-red-400',
  info: 'text-cyan-300',
}

const LEVEL_LABEL: Record<LogLevel, string> = {
  log: 'LOG',
  warn: 'WARN',
  error: 'ERR',
  info: 'INFO',
}

const LEVEL_BG: Record<LogLevel, string> = {
  log: 'bg-white/[0.03]',
  warn: 'bg-amber-500/[0.06]',
  error: 'bg-red-500/[0.08]',
  info: 'bg-cyan-500/[0.04]',
}

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    fractionalSecondDigits: 3,
  })
}

function formatArg(value: unknown): string {
  if (typeof value === 'string') return value
  if (value === null) return 'null'
  if (value === undefined) return 'undefined'
  if (typeof value === 'number' || typeof value === 'boolean')
    return String(value)
  try {
    return JSON.stringify(value, null, 2)
  } catch {
    return String(value)
  }
}

type ClientEntry = LogEntry & { _key: number }

type GroupedEntry = {
  entry: ClientEntry
  count: number
}

function entryKey(entry: LogEntry): string {
  return `${entry.level}:${entry.args.map(formatArg).join(' ')}`
}

function groupConsecutive(entries: ClientEntry[]): GroupedEntry[] {
  const result: GroupedEntry[] = []
  for (const entry of entries) {
    const last = result[result.length - 1]
    if (last && entryKey(last.entry) === entryKey(entry)) {
      last.count++
    } else {
      result.push({ entry, count: 1 })
    }
  }
  return result
}

export function DevConsolePanel({
  docked = false,
  initialPanelState = 'collapsed',
  onCollapseToDock,
}: DevConsolePanelProps) {
  const [isClient, setIsClient] = useState(false)
  const [panelState, setPanelState] = useState<PanelState>(initialPanelState)
  const [entries, setEntries] = useState<ClientEntry[]>([])
  const [filter, setFilter] = useState<LogLevel | 'all'>('all')
  const [autoScroll, setAutoScroll] = useState(true)
  const scrollRef = useRef<HTMLDivElement>(null)
  const eventSourceRef = useRef<EventSource | null>(null)
  const nextKeyRef = useRef(0)
  const { height, isFull, onResizeStart, toggleFull } = usePanelResize(
    'dev-console-panel-height',
    360,
  )

  // Only mount on localhost + dev
  const shouldMount = isClient && shouldShowDevTools()

  useEffect(() => {
    setIsClient(true)
  }, [])

  useEffect(() => {
    if (!shouldMount || panelState === 'hidden') return

    const es = new EventSource('/api/dev-logs')
    eventSourceRef.current = es

    es.addEventListener('log', (e) => {
      try {
        const entry: LogEntry = JSON.parse((e as MessageEvent).data)
        setEntries((prev) => [
          ...prev.slice(-499),
          { ...entry, _key: nextKeyRef.current++ },
        ])
      } catch {
        // ignore parse errors
      }
    })
    es.addEventListener('warn', (e) => {
      try {
        const entry: LogEntry = JSON.parse((e as MessageEvent).data)
        setEntries((prev) => [
          ...prev.slice(-499),
          { ...entry, _key: nextKeyRef.current++ },
        ])
      } catch {
        // ignore
      }
    })
    es.addEventListener('error', (e) => {
      // Check if this is a MessageEvent with data (our SSE error event)
      // vs an EventSource error (connection issue)
      if (e instanceof MessageEvent && typeof e.data === 'string') {
        try {
          const entry: LogEntry = JSON.parse(e.data)
          setEntries((prev) => [
            ...prev.slice(-499),
            { ...entry, _key: nextKeyRef.current++ },
          ])
        } catch {
          // ignore
        }
      }
    })
    es.addEventListener('info', (e) => {
      try {
        const entry: LogEntry = JSON.parse((e as MessageEvent).data)
        setEntries((prev) => [
          ...prev.slice(-499),
          { ...entry, _key: nextKeyRef.current++ },
        ])
      } catch {
        // ignore
      }
    })

    return () => {
      es.close()
      eventSourceRef.current = null
    }
  }, [shouldMount, panelState])

  useEffect(() => {
    if (autoScroll && scrollRef.current && panelState === 'expanded') {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [entries, autoScroll, panelState])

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

  if (!shouldMount) return null

  if (
    onCollapseToDock &&
    (panelState === 'hidden' || panelState === 'collapsed')
  ) {
    return null
  }

  const filtered =
    filter === 'all' ? entries : entries.filter((e) => e.level === filter)

  const errorCount = entries.filter((e) => e.level === 'error').length
  const warnCount = entries.filter((e) => e.level === 'warn').length

  if (panelState === 'hidden') {
    return (
      <button
        type="button"
        onClick={() => setPanelState('collapsed')}
        className={`${docked ? '' : 'fixed bottom-4 right-4 z-[901]'} rounded-full border border-white/10 bg-[#0d111b]/95 px-3 py-1.5 text-xs font-mono text-white/60 shadow-lg backdrop-blur-xl hover:text-white`}
        aria-label="Show dev console"
        suppressHydrationWarning
      >
        Console
      </button>
    )
  }

  if (panelState === 'collapsed') {
    return (
      <button
        type="button"
        onClick={() => setPanelState('expanded')}
        className={`${docked ? '' : 'fixed bottom-4 right-4 z-[901]'} flex items-center gap-2 rounded-full border border-white/10 bg-[#0d111b]/95 px-3 py-1.5 text-xs font-mono text-white/60 shadow-lg backdrop-blur-xl hover:text-white`}
        aria-label="Expand dev console"
        suppressHydrationWarning
      >
        <span className="size-1.5 rounded-full bg-emerald-400" />
        Console
        {errorCount > 0 && (
          <span className="rounded-full bg-red-500/20 px-1.5 text-[10px] text-red-300">
            {errorCount}
          </span>
        )}
        {warnCount > 0 && (
          <span className="rounded-full bg-amber-500/20 px-1.5 text-[10px] text-amber-300">
            {warnCount}
          </span>
        )}
        <ChevronUp className="size-3" aria-hidden="true" />
      </button>
    )
  }

  return (
    <div
      data-testid="dev-console-panel"
      style={{ height }}
      className="fixed bottom-0 right-0 z-[901] flex w-full flex-col border-t border-l border-white/10 bg-[#0d111b]/96 shadow-[0_-8px_32px_rgba(0,0,0,0.4)] backdrop-blur-xl"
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
          <span className="size-1.5 rounded-full bg-emerald-400" />
          Server logs
          <span className="rounded-full border border-emerald-300/20 bg-emerald-300/10 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.12em] text-emerald-200">
            localhost
          </span>
          {errorCount > 0 && (
            <span className="rounded-full bg-red-500/20 px-1.5 text-[10px] text-red-300">
              {errorCount} err
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          {/* Filter buttons */}
          <div className="mr-2 flex items-center gap-0.5">
            {(['all', 'error', 'warn', 'log'] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setFilter(f)}
                className={`rounded px-1.5 py-0.5 text-[10px] font-mono uppercase transition-colors ${
                  filter === f
                    ? 'bg-white/10 text-white'
                    : 'text-white/40 hover:text-white/70'
                }`}
              >
                {f}
              </button>
            ))}
          </div>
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
            onClick={() => {
              const text = filtered
                .map(
                  (e) =>
                    `[${formatTime(e.timestamp)}] ${LEVEL_LABEL[e.level]} ${e.args.map(formatArg).join(' ')}`,
                )
                .join('\n')
              void navigator.clipboard.writeText(text)
            }}
            className="grid size-6 place-items-center rounded text-white/40 hover:text-white/70"
            aria-label="Copy all logs to clipboard"
          >
            <Copy className="size-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => setEntries([])}
            className="grid size-6 place-items-center rounded text-white/40 hover:text-white/70"
            aria-label="Clear logs"
          >
            <Trash2 className="size-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => setPanelState('collapsed')}
            className="grid size-6 place-items-center rounded text-white/40 hover:text-white/70"
            aria-label="Collapse dev console"
          >
            <ChevronDown className="size-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => setPanelState('hidden')}
            className="grid size-6 place-items-center rounded text-white/40 hover:text-white/70"
            aria-label="Hide dev console"
          >
            <X className="size-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Log entries */}
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto overflow-x-hidden font-mono text-[11px] leading-relaxed"
      >
        {filtered.length === 0 ? (
          <div className="px-3 py-6 text-center text-white/30">
            No server logs yet — logs will appear here in real time.
          </div>
        ) : (
          groupConsecutive(filtered).map(({ entry, count }) => (
            <div
              key={entry._key}
              className={`flex gap-2 border-b border-white/[0.03] px-3 py-1 ${LEVEL_BG[entry.level]}`}
            >
              <span className="shrink-0 text-white/30">
                {formatTime(entry.timestamp)}
              </span>
              <span
                className={`shrink-0 w-8 font-bold ${LEVEL_COLORS[entry.level]}`}
              >
                {LEVEL_LABEL[entry.level]}
              </span>
              <span className="min-w-0 flex-1 break-all whitespace-pre-wrap text-white/80">
                {entry.args.map(formatArg).join(' ')}
              </span>
              {count > 1 && (
                <span className="shrink-0 rounded-full bg-white/10 px-1.5 text-[10px] font-bold text-white/50">
                  ×{count}
                </span>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  )
}
