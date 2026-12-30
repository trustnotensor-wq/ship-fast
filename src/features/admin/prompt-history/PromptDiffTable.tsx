import type { DiffCell, DiffItem, Segment } from './prompt-diff'

const SegmentText = ({
  segment,
  tone,
}: {
  segment: Segment
  tone: 'old' | 'new'
}) => (
  <span
    className={
      segment.changed
        ? tone === 'old'
          ? 'rounded-sm bg-red-500/40 text-red-50'
          : 'rounded-sm bg-emerald-500/40 text-emerald-50'
        : undefined
    }
  >
    {segment.text}
  </span>
)

const Cell = ({
  cell,
  changed,
  tone,
}: {
  cell: DiffCell
  changed: boolean
  tone: 'old' | 'new'
}) => {
  const background = !changed
    ? ''
    : tone === 'old'
      ? 'bg-red-500/10'
      : 'bg-emerald-500/10'
  return (
    <div className={`flex min-w-0 gap-2 px-2 py-0.5 ${background}`}>
      <span className="w-7 shrink-0 select-none text-right text-white/25">
        {cell?.line ?? ''}
      </span>
      <span className="min-w-0 flex-1 whitespace-pre-wrap [overflow-wrap:anywhere] text-white/75">
        {cell?.segments.map((segment, index) => (
          <SegmentText key={index} segment={segment} tone={tone} />
        ))}
      </span>
    </div>
  )
}

export const PromptDiffTable = ({ items }: { items: DiffItem[] }) => (
  <div className="font-mono text-xs leading-5">
    {items.map((item, index) =>
      item.kind === 'gap' ? (
        <div
          key={index}
          className="border-y border-white/8 bg-white/[0.04] px-4 py-1 text-center text-white/40"
        >
          {item.count} unchanged lines
        </div>
      ) : (
        <div key={index}>
          {item.changed && item.left && (
            <Cell cell={item.left} changed tone="old" />
          )}
          {item.right && (
            <Cell cell={item.right} changed={item.changed} tone="new" />
          )}
        </div>
      ),
    )}
  </div>
)
