import { GitCompare, Loader2 } from 'lucide-react'

import { PromptPicker, PromptUsage } from './PromptPicker'
import { PromptSlide } from './PromptSlide'
import { usePromptCarousel } from './use-prompt-carousel'
import {
  usePromptHistoryPage,
  versionLabel,
  type PromptHistory,
} from './use-prompt-history-page'

const shellClass =
  'prompt-history-root fixed inset-0 z-[1000] flex bg-[#070a11] text-white'
const fieldClass =
  'rounded-md border border-white/12 bg-[#0d111b] px-2 py-1 text-xs text-white/85 outline-none focus:border-cyan-400/60'

const PromptCarousel = ({ history }: { history: PromptHistory }) => {
  const carousel = usePromptCarousel(history)
  const total = carousel.versions.length
  const lastShown = Math.min(carousel.activeIndex + carousel.cards, total)
  return (
    <main className={`${shellClass} flex-col`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-white/8 px-4 py-2">
        <h1 className="flex items-center gap-2 text-sm font-bold tracking-tight">
          <GitCompare className="size-4 text-cyan-400" aria-hidden="true" />
          Prompt history
        </h1>
        <PromptPicker
          sources={carousel.sources}
          activeId={carousel.source.id}
          onSelect={carousel.selectSource}
        />
        <input
          type="date"
          aria-label="Go to date"
          className={fieldClass}
          value={carousel.date}
          onChange={(event) => carousel.goToDate(event.target.value)}
        />
        <select
          aria-label="Compare against"
          className={`${fieldClass} max-w-72`}
          value={carousel.baseSha}
          onChange={(event) => carousel.setBaseSha(event.target.value)}
        >
          <option value="">Compare with previous version</option>
          {carousel.versions.map((version) => (
            <option key={version.sha} value={version.sha}>
              {versionLabel(version)}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-1.5 text-xs text-white/60">
          <input
            type="checkbox"
            checked={carousel.showFullFile}
            onChange={(event) => carousel.setShowFullFile(event.target.checked)}
          />
          Full file
        </label>
        <span className="ml-auto text-xs tabular-nums text-white/60">
          {carousel.activeIndex + 1}–{lastShown} / {total}
        </span>
      </div>
      <PromptUsage source={carousel.source} />
      <div className="h-0.5 shrink-0 bg-white/8">
        <div
          className="h-full bg-cyan-400 transition-[width] duration-150"
          style={{ width: `${(lastShown / total) * 100}%` }}
        />
      </div>
      <div
        ref={carousel.scrollerRef}
        onScroll={carousel.onScroll}
        className="prompt-history-scroll flex min-h-0 flex-1 snap-x snap-mandatory overflow-x-auto overflow-y-hidden"
      >
        {carousel.slides.map((slide) => (
          <PromptSlide
            key={slide.version.sha}
            version={slide.version}
            base={slide.base}
            isNear={slide.isNear}
            showFullFile={carousel.showFullFile}
            cards={carousel.cards}
          />
        ))}
      </div>
    </main>
  )
}

export const PromptHistoryPage = () => {
  const { history, historyError, isLoadingHistory } = usePromptHistoryPage()

  if (isLoadingHistory)
    return (
      <main className={`${shellClass} items-center justify-center gap-2`}>
        <Loader2 className="size-4 animate-spin" aria-hidden="true" />
        Loading prompt history
      </main>
    )

  if (historyError || !history?.sources.length)
    return (
      <main className={`${shellClass} items-center justify-center`}>
        Prompt history is unavailable. Sign in with an admin account.
      </main>
    )

  return <PromptCarousel history={history} />
}
