import { PromptDiffTable } from './PromptDiffTable'
import { useSlideDiff } from './use-prompt-carousel'
import { versionLabel, type PromptVersion } from './use-prompt-history-page'

export const PromptSlide = ({
  version,
  base,
  isNear,
  showFullFile,
  cards,
}: {
  version: PromptVersion
  base: PromptVersion
  isNear: boolean
  showFullFile: boolean
  cards: number
}) => {
  const { items, changes } = useSlideDiff(base, version, isNear, showFullFile)
  return (
    <article
      className="flex h-full shrink-0 snap-start flex-col border-r border-white/10"
      style={{ width: `${100 / cards}%` }}
    >
      <header className="flex items-baseline gap-2 border-b border-white/8 px-3 py-2">
        <time className="shrink-0 text-sm font-semibold tabular-nums text-white">
          {version.date.slice(0, 10)}
        </time>
        <code className="shrink-0 text-xs text-white/40">
          {version.sha.slice(0, 7)}
        </code>
        <h2 className="min-w-0 flex-1 truncate text-sm text-white/75">
          {version.subject}
        </h2>
        <span className="shrink-0 text-sm tabular-nums">
          <span className="text-emerald-400">+{changes.added}</span>{' '}
          <span className="text-red-400">−{changes.removed}</span>
        </span>
      </header>
      <div className="prompt-history-scroll min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
        <div className="sticky top-0 z-10 truncate border-b border-white/8 bg-[#0d111b] px-3 py-1 text-xs text-white/50">
          vs {versionLabel(base)}
        </div>
        <PromptDiffTable items={items} />
      </div>
    </article>
  )
}
