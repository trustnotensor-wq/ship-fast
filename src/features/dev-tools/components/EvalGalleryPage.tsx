import { useMemo } from 'react'
import { Loader2, Play, RotateCcw } from 'lucide-react'

import { useEvalController, useEvalSlotView } from '../hooks/useEvalController'
import { selectGenerationPreviewSource } from '@/features/playground/utils/preview-source'

// Flatten all prompts from all categories, cycling through each category's
// prompts via getRandomPrompt (which round-robins across categories).
function buildAllPrompts(
  categories: typeof CATEGORIES,
): Array<{ kind: string; prompt: string }> {
  const all: Array<{ kind: string; prompt: string }> = []
  for (const cat of categories) {
    for (const prompt of cat.prompts) {
      all.push({ kind: cat.kind, prompt })
    }
  }
  return all
}

// Import the raw categories so we can flatten them deterministically.
import { CATEGORIES } from '@/features/shared/random-prompts'

const ALL_PROMPTS = buildAllPrompts(CATEGORIES)

const CATEGORY_LABELS = CATEGORIES.map((c) => c.kind)

type EvalCardProps = {
  slot: import('../hooks/useEvalController').EvalSlot
}

const EvalCard = ({ slot }: EvalCardProps) => {
  const view = useEvalSlotView(slot.sessionId)

  const status = view?.session?.status ?? slot.status
  const previewSource = selectGenerationPreviewSource({
    html: view?.latestPreview?.html as string | undefined,
    homeModuleSource: view?.homeModule?.source as string | undefined,
  })
  const elapsed = slot.startedAt
    ? ((slot.completedAt ?? Date.now()) - slot.startedAt) / 1000
    : null

  const isDone = status === 'preview_ready' || status === 'done'
  const isError = status === 'error' || status === 'failed'

  return (
    <div className="flex flex-col overflow-hidden rounded-lg border border-white/8 bg-white/[0.02]">
      {/* Card header */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-white/6 px-3 py-2">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-cyan-300/64">
          {slot.category}
        </span>
        <div className="flex items-center gap-2">
          {elapsed != null && elapsed > 0 && (
            <span className="text-[10px] tabular-nums text-white/32">
              {elapsed.toFixed(1)}s
            </span>
          )}
          <span
            className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider ${
              isDone
                ? 'border-emerald-400/24 bg-emerald-400/8 text-emerald-400'
                : isError
                  ? 'border-red-400/24 bg-red-400/8 text-red-400'
                  : slot.status === 'idle'
                    ? 'border-white/12 bg-white/4 text-white/32'
                    : 'border-amber-400/24 bg-amber-400/8 text-amber-400'
            }`}
          >
            {isDone
              ? 'done'
              : isError
                ? 'error'
                : slot.status === 'idle'
                  ? 'idle'
                  : 'running'}
          </span>
        </div>
      </div>

      {/* Prompt text */}
      <div className="shrink-0 px-3 py-2">
        <p className="line-clamp-2 text-[11px] leading-4 text-white/48">
          {slot.prompt}
        </p>
      </div>

      {/* Preview iframe — scaled down */}
      <div className="relative flex min-h-[180px] flex-1 items-center justify-center overflow-hidden bg-[#06070d]">
        {slot.status === 'idle' && (
          <p className="text-[10px] text-white/16">Not started</p>
        )}

        {(slot.status === 'queued' ||
          slot.status === 'creating' ||
          (slot.status === 'generating' && !previewSource)) && (
          <div className="flex flex-col items-center gap-2">
            <Loader2 className="size-5 animate-spin text-white/24" />
            <p className="text-[10px] text-white/32">
              {slot.status === 'queued'
                ? 'Queued...'
                : slot.status === 'creating'
                  ? 'Creating...'
                  : 'Generating...'}
            </p>
          </div>
        )}

        {isError && (
          <p className="px-3 text-center text-[10px] text-red-400/72">
            {slot.error ?? 'Generation failed'}
          </p>
        )}

        {previewSource && (
          <iframe
            srcDoc={previewSource}
            title={slot.category}
            sandbox="allow-scripts"
            className="pointer-events-none origin-top-left"
            style={{
              width: '1280px',
              height: '800px',
              transform: 'scale(0.22)',
            }}
          />
        )}
      </div>
    </div>
  )
}

export const EvalGalleryPage = () => {
  const { slots, isRunning, generateAll, generateCategory } =
    useEvalController(ALL_PROMPTS)

  const grouped = useMemo(() => {
    const map = new Map<string, number[]>()
    slots.forEach((slot, i) => {
      const arr = map.get(slot.category) ?? []
      arr.push(i)
      map.set(slot.category, arr)
    })
    return map
  }, [slots])

  const doneCount = slots.filter(
    (s) => s.status === 'done' || s.status === 'error',
  ).length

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
            Engine Eval Gallery
          </h1>
          <span className="text-[10px] text-white/32">
            {ALL_PROMPTS.length} prompts · {doneCount}/{slots.length} done
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={generateAll}
            disabled={isRunning}
            className="flex items-center gap-1.5 rounded-lg bg-cyan-400 px-4 py-1.5 text-xs font-bold text-slate-950 transition-all hover:bg-cyan-300 disabled:opacity-40"
          >
            {isRunning ? (
              <>
                <Loader2 className="size-3 animate-spin" />
                Running...
              </>
            ) : (
              <>
                <Play className="size-3" />
                Generate All
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => window.location.reload()}
            disabled={isRunning}
            className="flex items-center gap-1.5 rounded-lg border border-white/10 px-3 py-1.5 text-xs font-medium text-white/56 transition-colors hover:border-white/20 hover:text-white/80 disabled:opacity-40"
          >
            <RotateCcw className="size-3" />
            Reset
          </button>
        </div>
      </header>

      {/* Category quick-gen bar */}
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-white/8 px-6 py-2">
        <span className="text-[10px] uppercase tracking-wider text-white/32">
          Generate category:
        </span>
        {CATEGORY_LABELS.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => generateCategory(cat)}
            disabled={isRunning}
            className="rounded-full border border-white/10 px-2.5 py-1 text-[10px] font-medium text-white/48 transition-colors hover:border-white/20 hover:text-white/72 disabled:opacity-30"
          >
            {cat}
          </button>
        ))}
      </div>

      {/* Gallery grid — grouped by category */}
      <div className="flex-1 overflow-y-auto px-6 py-4">
        <div className="flex flex-col gap-6">
          {Array.from(grouped.entries()).map(([category, indices]) => (
            <div key={category}>
              <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-white/56">
                {category}{' '}
                <span className="font-normal text-white/24">
                  ({indices.length})
                </span>
              </h2>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
                {indices.map((i) => (
                  <EvalCard key={i} slot={slots[i]} />
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
