import { useCallback, useState } from 'react'
import { Layers, Loader2, RotateCcw, Sparkles, Trash2 } from 'lucide-react'

import type { WebsiteCategory } from '../../../routes/api/random-prompt'
import { useBatchGeneration } from '../hooks/useBatchGeneration'
import { useCategoryGeneration } from '../hooks/useCategoryGeneration'
import {
  setPlaygroundFreeText,
  togglePlaygroundSelectedCategory,
  usePlaygroundUiStore,
} from '../state/playground-ui-store'
import { BatchCarousel } from './BatchCarousel'
import { CategoryBar, CATEGORY_LABELS } from './CategoryBar'
import { HoverGenerateButton } from './HoverGenerateButton'
import { PromptSystemPanel } from './PromptSystemPanel'

export const PlaygroundPage = () => {
  const categoryGen = useCategoryGeneration()
  const batch = useBatchGeneration()
  // Persisted UI state (free-text prompt + selected category) lives in the
  // legend-state store, auto-synced to localStorage — no manual useEffect.
  const ui = usePlaygroundUiStore()
  const selected = ui.selectedCategory
  const freeText = ui.freeText
  const [batchMode, setBatchMode] = useState(false)

  const handleSelect = useCallback((category: WebsiteCategory) => {
    togglePlaygroundSelectedCategory(category)
  }, [])

  const handleHoverTrigger = useCallback(() => {
    if (!selected || categoryGen.isGenerating) return
    void categoryGen.generateOne(selected)
  }, [categoryGen, selected])

  const handleFreeTextSubmit = useCallback(() => {
    const trimmed = freeText.trim()
    if (!trimmed || categoryGen.isGenerating || batchMode) return
    void categoryGen.generateFromPrompt(trimmed)
  }, [categoryGen, freeText, batchMode])

  const handleBatchGenerate = useCallback(() => {
    setBatchMode(true)
    void batch.launch()
  }, [batch])

  const handleBatchExit = useCallback(() => {
    setBatchMode(false)
    batch.reset()
  }, [batch])

  const handleClear = useCallback(() => {
    categoryGen.clear()
  }, [categoryGen])

  const hasResults = categoryGen.slots.length > 0
  const selectedLabel = selected ? CATEGORY_LABELS[selected] : null

  return (
    <div className="relative z-[1] flex h-screen w-full flex-col overflow-hidden bg-[#06070d] text-white">
      {/* Header */}
      <header className="flex shrink-0 items-center justify-between border-b border-white/8 px-6 py-3">
        <div className="flex items-center gap-3">
          <a
            href="/"
            className="text-sm font-medium text-white/48 transition-colors hover:text-white/72"
          >
            &larr; Home
          </a>
          <span className="text-white/20">/</span>
          <h1 className="text-sm font-bold tracking-wide text-white/80">
            Engine Dev Tool
          </h1>
        </div>
        <div className="flex items-center gap-2">
          {hasResults && !batchMode && (
            <button
              type="button"
              onClick={handleClear}
              className="flex items-center gap-1.5 rounded-lg border border-white/10 px-3 py-1.5 text-xs font-medium text-white/56 transition-colors hover:border-white/20 hover:text-white/80"
            >
              <Trash2 className="size-3" />
              Clear
            </button>
          )}
          {batchMode && (
            <button
              type="button"
              onClick={handleBatchExit}
              className="flex items-center gap-1.5 rounded-lg border border-white/10 px-3 py-1.5 text-xs font-medium text-white/56 transition-colors hover:border-white/20 hover:text-white/80"
            >
              <RotateCcw className="size-3" />
              Exit Batch
            </button>
          )}
        </div>
      </header>

      {/* Prompt system panel */}
      <div className="shrink-0 border-b border-white/8 px-6 py-3">
        <PromptSystemPanel />
      </div>

      {/* Category bar */}
      <div className="shrink-0 border-b border-white/8 px-6 py-3">
        <div className="mx-auto flex max-w-5xl flex-col gap-2">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-white/32">
            Website type
          </p>
          <CategoryBar
            selected={selected}
            onSelect={handleSelect}
            disabled={batchMode}
          />
        </div>
      </div>

      {/* Free-text prompt bar */}
      <div className="shrink-0 border-b border-white/8 px-6 py-3">
        <div className="mx-auto flex max-w-5xl items-center gap-2">
          <input
            type="text"
            value={freeText}
            onChange={(e) => setPlaygroundFreeText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                handleFreeTextSubmit()
              }
            }}
            placeholder="Or type a custom prompt and hit Enter…"
            disabled={categoryGen.isGenerating || batchMode}
            className="h-[40px] flex-1 rounded-xl border border-white/12 bg-white/[0.04] px-4 text-sm text-white/88 placeholder:text-white/28 transition-colors focus:border-cyan-400/40 focus:outline-none disabled:opacity-40"
          />
          <button
            type="button"
            onClick={handleFreeTextSubmit}
            disabled={!freeText.trim() || categoryGen.isGenerating || batchMode}
            className="flex h-[40px] shrink-0 items-center gap-2 rounded-xl border border-cyan-400/40 bg-cyan-400/8 px-4 text-sm font-bold text-cyan-200 transition-all hover:border-cyan-400/60 hover:bg-cyan-400/12 disabled:opacity-40"
          >
            {categoryGen.isGenerating ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Sparkles className="size-4" />
            )}
            Generate
          </button>
        </div>
      </div>

      {/* Action bar */}
      <div className="shrink-0 border-b border-white/8 px-6 py-4">
        <div className="mx-auto flex max-w-5xl items-center gap-3">
          <HoverGenerateButton
            onTrigger={handleHoverTrigger}
            disabled={!selected || categoryGen.isGenerating || batchMode}
            label={selectedLabel ?? undefined}
          />
          <button
            type="button"
            onClick={batchMode ? handleBatchExit : handleBatchGenerate}
            disabled={batch.isLaunching || categoryGen.isGenerating}
            className={`flex h-[52px] items-center gap-2 rounded-xl border px-4 text-sm font-medium transition-all disabled:opacity-40 ${
              batchMode
                ? 'border-cyan-400/40 text-cyan-300 hover:border-cyan-400/60'
                : 'border-white/12 bg-white/[0.04] text-white/64 hover:border-white/24 hover:text-white/80'
            }`}
            title="Generate 10 random sites in parallel"
          >
            {batch.isLaunching ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                Launching...
              </>
            ) : (
              <>
                <Layers className="size-4" />
                {batchMode ? 'Exit Batch' : 'Batch ×3'}
              </>
            )}
          </button>
          {!selected && (
            <p className="text-xs text-white/32">
              Pick a website type above to enable generation.
            </p>
          )}
        </div>
      </div>

      {/* Preview panel / carousel */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {batchMode ? (
          <BatchCarousel slots={batch.slots} />
        ) : categoryGen.slots.length > 0 ? (
          <BatchCarousel slots={categoryGen.slots} />
        ) : (
          <div className="flex flex-1 items-center justify-center">
            <p className="text-sm text-white/20">
              {selected
                ? `Hover the generate button to create ${selectedLabel} sites, or type a custom prompt above.`
                : 'Type a custom prompt above, or select a website type to begin.'}
            </p>
          </div>
        )}
      </div>
    </div>
  )
}
