import {
  Check,
  Dices,
  Loader2,
  Play,
  RotateCcw,
  Save,
  XCircle,
} from 'lucide-react'

import { GeneratedModulePreview } from '@/features/generation/components/GeneratedModulePreview'
import { useFeedbackPage } from '../hooks/useFeedbackPage'

const RATINGS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const

const ratingColor = (r: number) => {
  if (r <= 3) return 'bg-red-500'
  if (r <= 6) return 'bg-yellow-500'
  return 'bg-emerald-500'
}

export const FeedbackPage = () => {
  const {
    localPrompt,
    setLocalPrompt,
    handleSubmit,
    handleRandom,
    handleKeyDown,
    handleReset,
    handleOpenEntry,
    isGenerating,
    isReady,
    previewSource,
    siteSpecJson,
    sessionId,
    prompt,
    sessionStatus,
    feedback,
    selectedEntry,
    handleSaveFeedback,
  } = useFeedbackPage()

  const hasActivity = sessionStatus !== 'idle'

  return (
    <div className="relative z-[1] flex min-h-screen w-full flex-col self-stretch bg-[#06070d] text-white">
      {/* Header */}
      <header className="flex shrink-0 items-center justify-between border-b border-white/8 px-4 py-2">
        <div className="flex items-center gap-2">
          <a
            href="/"
            className="text-xs font-medium text-white/48 transition-colors hover:text-white/72"
          >
            &larr; Home
          </a>
          <span className="text-white/20">/</span>
          <h1 className="text-xs font-bold tracking-wide text-white/80">
            Engine Feedback
          </h1>
        </div>
        <div className="flex items-center gap-2">
          {hasActivity && (
            <button
              type="button"
              onClick={handleReset}
              className="flex items-center gap-1 rounded-md border border-white/10 px-2 py-1 text-[11px] font-medium text-white/56 transition-colors hover:border-white/20 hover:text-white/80"
            >
              <RotateCcw className="size-3" />
              Reset
            </button>
          )}
        </div>
      </header>

      {/* Compact prompt bar */}
      <div className="shrink-0 border-b border-white/8 px-4 py-2">
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={localPrompt}
            onChange={(e) => setLocalPrompt(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Describe a website to generate..."
            disabled={isGenerating}
            className="min-w-0 flex-1 rounded-lg border border-white/12 bg-white/[0.04] px-3 py-2 text-sm text-white placeholder-white/32 outline-none transition-colors focus:border-white/24 focus:bg-white/[0.06] disabled:opacity-50"
          />
          <button
            type="button"
            onClick={handleRandom}
            disabled={isGenerating}
            className="flex shrink-0 items-center gap-1.5 rounded-lg border border-white/12 bg-white/[0.04] px-3 py-2 text-xs font-medium text-white/64 transition-all hover:border-white/24 hover:text-white/80 disabled:opacity-40"
            title="Generate with a random prompt"
          >
            <Dices className="size-3.5" />
            Random
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={isGenerating || !localPrompt.trim()}
            className="flex shrink-0 items-center gap-1.5 rounded-lg bg-cyan-400 px-4 py-2 text-xs font-bold text-slate-950 transition-all hover:bg-cyan-300 disabled:opacity-40 disabled:hover:bg-cyan-400"
          >
            {isGenerating ? (
              <>
                <Loader2 className="size-3.5 animate-spin" />
                Generating...
              </>
            ) : (
              <>
                <Play className="size-3.5" />
                Generate
              </>
            )}
          </button>
        </div>
      </div>

      {/* Main content — side-by-side: preview left, feedback right */}
      <div className="flex min-h-0 flex-1">
        {/* Preview panel */}
        <div className="flex min-w-0 flex-1 items-center justify-center overflow-hidden">
          {!hasActivity && (
            <p className="text-sm text-white/20">
              Enter a prompt or click Random to start
            </p>
          )}

          {isGenerating && (
            <div className="flex items-center gap-3">
              <Loader2 className="size-5 animate-spin text-cyan-400" />
              <p className="text-sm text-white/56">Generating...</p>
            </div>
          )}

          {sessionStatus === 'failed' && (
            <div className="flex flex-col items-center gap-2">
              <XCircle className="size-6 text-red-400/64" />
              <p className="text-xs text-red-400/80">Generation failed</p>
            </div>
          )}

          {isReady && (
            <div className="size-full">
              {sessionId && (
                <GeneratedModulePreview
                  source={previewSource}
                  sessionId={sessionId}
                  siteSpecJson={siteSpecJson}
                  prompt={prompt}
                />
              )}
            </div>
          )}
        </div>

        {/* Feedback sidebar — only when preview is ready */}
        {isReady && (
          <div className="relative z-10 flex w-80 shrink-0 flex-col gap-4 border-l border-white/8 bg-[#06070d] p-4">
            {/* Rating */}
            <div className="flex flex-col gap-2">
              <label className="text-xs font-bold text-white/56">
                Rating (0–10)
              </label>
              <div className="flex flex-wrap gap-1.5">
                {RATINGS.map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => feedback.setRating(r)}
                    className={`flex size-8 items-center justify-center rounded-md border text-xs font-bold transition-all ${
                      feedback.rating === r
                        ? `${ratingColor(r)} border-transparent text-white scale-110`
                        : 'border-white/12 bg-white/[0.04] text-white/56 hover:border-white/24 hover:text-white/80'
                    }`}
                  >
                    {r}
                  </button>
                ))}
              </div>
            </div>

            {/* Rationale */}
            <div className="flex flex-1 flex-col gap-1.5">
              <label className="text-xs font-bold text-white/56">
                Rationale
              </label>
              <textarea
                value={feedback.rationale}
                onChange={(e) => feedback.setRationale(e.target.value)}
                placeholder="What works, what doesn't..."
                className="flex-1 resize-none rounded-lg border border-white/12 bg-white/[0.04] px-3 py-2 text-xs text-white placeholder-white/32 outline-none transition-colors focus:border-white/24 focus:bg-white/[0.06]"
              />
            </div>

            {/* Save */}
            <button
              type="button"
              onClick={handleSaveFeedback}
              disabled={
                feedback.rating === null ||
                !feedback.rationale.trim() ||
                feedback.isSaving
              }
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-violet-600 px-4 py-2 text-xs font-bold text-white transition-all hover:bg-violet-500 disabled:opacity-40 disabled:hover:bg-violet-600"
            >
              {feedback.isSaving ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Save className="size-3.5" />
              )}
              Save Feedback
            </button>
            {feedback.saveError && (
              <p className="text-[11px] text-red-400">{feedback.saveError}</p>
            )}
          </div>
        )}
      </div>

      {feedback.entries.length > 0 && (
        <section className="shrink-0 border-t border-white/8 px-4 py-3">
          <h2 className="mb-2 text-[11px] font-bold text-white/40">
            Saved feedback ({feedback.entries.length})
          </h2>
          <div className="flex max-h-40 flex-col gap-1.5 overflow-y-auto">
            {[...feedback.entries].reverse().map((entry) => {
              const isSelected = selectedEntry?.id === entry.id
              const canOpen =
                !!entry.prompt.trim() &&
                !!entry.sessionId.trim() &&
                !!entry.previewHtml.trim()
              return (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => handleOpenEntry(entry)}
                  disabled={isGenerating || feedback.isSaving || !canOpen}
                  aria-pressed={isSelected}
                  className={`flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${isSelected ? 'border-cyan-400/40 bg-cyan-400/[0.06]' : 'border-white/[0.06] bg-white/[0.02] hover:border-white/20'}`}
                >
                  <span className="line-clamp-1 min-w-0 flex-1 text-[11px] text-white/56">
                    {entry.prompt}
                  </span>
                  <span className="flex shrink-0 items-center gap-1.5">
                    <span
                      className={`flex size-5 items-center justify-center rounded text-[10px] font-bold text-white ${ratingColor(entry.rating)}`}
                    >
                      {entry.rating}
                    </span>
                    {isSelected ? (
                      <Check className="size-3 text-cyan-300" />
                    ) : (
                      <span className="text-[10px] font-medium text-cyan-300">
                        Open
                      </span>
                    )}
                  </span>
                </button>
              )
            })}
          </div>
        </section>
      )}
    </div>
  )
}
