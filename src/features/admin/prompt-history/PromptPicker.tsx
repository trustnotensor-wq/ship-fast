import type { PromptSource, PromptStatus } from './use-prompt-history-page'

const STATUSES: {
  status: PromptStatus
  label: string
  dot: string
  text: string
}[] = [
  {
    status: 'live',
    label: 'Live',
    dot: 'bg-emerald-400',
    text: 'text-emerald-300',
  },
  {
    status: 'sometimes',
    label: 'Sometimes',
    dot: 'bg-amber-400',
    text: 'text-amber-300',
  },
  {
    status: 'unused',
    label: 'Not used',
    dot: 'border border-white/40',
    text: 'text-white/50',
  },
]

const segmentClass = (isActive: boolean, status: PromptStatus) =>
  isActive
    ? 'bg-white text-black'
    : status === 'unused'
      ? 'text-white/35 hover:bg-white/8 hover:text-white/70'
      : 'text-white/85 hover:bg-white/8'

export const PromptPicker = ({
  sources,
  activeId,
  onSelect,
}: {
  sources: PromptSource[]
  activeId: string
  onSelect: (id: string) => void
}) => (
  <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
    {STATUSES.map(({ status, label, dot, text }) => (
      <div key={status} className="flex items-center gap-1.5">
        <span
          className={`flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide ${text}`}
        >
          <span className={`size-2 rounded-full ${dot}`} aria-hidden="true" />
          {label}
        </span>
        <div
          role="group"
          aria-label={`${label} prompts`}
          className="flex rounded-md border border-white/12 bg-[#0d111b] p-0.5"
        >
          {sources
            .filter((source) => source.status === status)
            .map((source) => (
              <button
                key={source.id}
                type="button"
                aria-pressed={source.id === activeId}
                onClick={() => onSelect(source.id)}
                className={`rounded px-2.5 py-1 text-xs font-medium ${segmentClass(source.id === activeId, status)}`}
              >
                {source.label}
              </button>
            ))}
        </div>
      </div>
    ))}
  </div>
)

export const PromptUsage = ({ source }: { source: PromptSource }) => {
  const status = STATUSES.find((item) => item.status === source.status)
  return (
    <p className="flex items-center gap-2 border-b border-white/8 px-4 py-1.5 text-xs text-white/70">
      <span
        className={`size-2 rounded-full ${status?.dot}`}
        aria-hidden="true"
      />
      <span className={`font-semibold ${status?.text}`}>{status?.label}</span>
      {source.usage}
    </p>
  )
}
