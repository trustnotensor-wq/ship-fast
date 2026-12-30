import { useEffect, useState } from 'react'

import {
  getPromptStyle,
  setCustomSystemPrompt,
  setPromptStyle,
  subscribePromptStyle,
  type PromptStyle,
} from '@/lib/home/prompt-style'
import {
  ART_DIRECTOR_PROMPT,
  SIMPLE_PROMPT,
} from '@/features/generation/server/generation-prompts'
import { usePlaygroundUiStore } from '../state/playground-ui-store'

const STORAGE_KEY = 'ship-fast:playground:prompt-style'

const PROMPT_CONTENT: Record<Exclude<PromptStyle, 'custom'>, string> = {
  default: ART_DIRECTOR_PROMPT,
  simple: SIMPLE_PROMPT,
  'art-director': ART_DIRECTOR_PROMPT,
}

/** Human-readable label for the prompt preview header. */
const PROMPT_PREVIEW_LABEL: Record<Exclude<PromptStyle, 'custom'>, string> = {
  default: 'Default (production) prompt',
  simple: 'Simple prompt',
  'art-director': 'Art Director prompt',
}

/**
 * Dev-only panel for switching the generation prompt system.
 *
 * Renders a four-way toggle: default / simple / art-director / custom. The
 * selected style is written to the shared module store (`setPromptStyle`) so
 * every launcher — homepage, playground hooks, random generation — picks it
 * up via `getPromptStyle()`. This is the single source of truth the engine
 * reads through `launch-session.ts → buildCreateSessionPayload →
 * session-create-response → startVpsGeneration →
 * runPlaygroundGeneration.resolveSystemPrompt`.
 *
 *  - 'default' sends no promptStyle to the server, letting it use its own
 *    default (currently art-director, controllable via Convex feature flag).
 *  - 'simple' / 'art-director' explicitly select that prompt lane.
 *  - 'custom' shows a textarea for a user-supplied system prompt, persisted
 *    via the legend-state playground UI store.
 *
 * When a non-custom style is selected, the active prompt's full text is shown
 * in a compact, scrollable preview with a one-click Copy button.
 */
export function PromptSystemPanel() {
  // Initial state comes from the module store — 'default' on the server and
  // on a fresh client load (the store never reads localStorage itself), so
  // the first client render always matches SSR. Reading localStorage here
  // would diverge from the SSR pass and trigger a hydration mismatch; the
  // persisted style is applied in the mount effect below instead. On SPA
  // remounts the store already holds the user's choice, so this stays correct.
  const [style, setStyleState] = useState<PromptStyle>(() => getPromptStyle())
  useEffect(() => {
    const unsubscribe = subscribePromptStyle(setStyleState)
    const stored = localStorage.getItem(STORAGE_KEY) as PromptStyle | null
    // Sync the module store on mount so the engine sees the persisted choice
    // even before the user clicks anything. The subscription above pipes it
    // back into local state (and keeps syncing if the store changes later,
    // e.g. from another playground tab).
    setPromptStyle(stored ?? 'default')
    return unsubscribe
  }, [])
  // Custom system prompt lives in the legend-state store — auto-persisted to
  // localStorage, hydrated at module load (before React renders), so the
  // textarea is refilled on reload when Custom is selected.
  const ui = usePlaygroundUiStore()
  const customPrompt = ui.customSystemPrompt
  const [copied, setCopied] = useState(false)

  // Reset the copied flag shortly after the user copies, and whenever the
  // active style changes (so a stale "Copied!" never lingers across styles).
  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setCopied(false), 1600)
    return () => window.clearTimeout(timer)
  }, [copied])
  useEffect(() => {
    setCopied(false)
  }, [style])

  const select = (next: PromptStyle) => {
    setStyleState(next)
    setPromptStyle(next)
    if (typeof window !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, next)
    }
  }

  const updateCustomPrompt = (value: string) => {
    setCustomSystemPrompt(value)
  }

  const copyActivePrompt = async () => {
    if (style === 'custom') return
    const content = PROMPT_CONTENT[style]
    if (!content) return
    try {
      await navigator.clipboard.writeText(content)
      setCopied(true)
    } catch {
      // Clipboard API can reject in insecure contexts or without focus;
      // fall back to a temporary textarea execCommand copy.
      const ta = document.createElement('textarea')
      ta.value = content
      ta.style.position = 'fixed'
      ta.style.opacity = '0'
      document.body.appendChild(ta)
      ta.select()
      try {
        document.execCommand('copy')
        setCopied(true)
      } catch {
        // give up silently — the preview is still visible to copy manually
      } finally {
        document.body.removeChild(ta)
      }
    }
  }

  const options: Array<{ value: PromptStyle; label: string }> = [
    { value: 'simple', label: 'Simple' },
    { value: 'art-director', label: 'Art Director' },
    { value: 'default', label: 'Default' },
    { value: 'custom', label: 'Custom' },
  ]

  const activePromptText =
    style === 'custom' ? null : (PROMPT_CONTENT[style] ?? null)
  const activePromptLabel =
    style === 'custom' ? null : PROMPT_PREVIEW_LABEL[style]

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <span className="text-[11px] font-medium uppercase tracking-wide text-white/40">
          Prompt
        </span>
        <div className="flex gap-1 rounded-lg bg-white/[0.04] p-0.5">
          {options.map((option) => (
            <button
              key={option.value}
              type="button"
              onClick={() => select(option.value)}
              className={`rounded-md px-3 py-1 text-[11px] font-semibold transition-colors ${
                style === option.value
                  ? 'bg-white/12 text-white'
                  : 'text-white/50 hover:text-white/80'
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
        {style === 'custom' && (
          <span className="text-[10px] text-amber-300/70">
            {customPrompt.trim()
              ? 'Custom system prompt active'
              : 'Enter a system prompt below ↓'}
          </span>
        )}
      </div>
      {style === 'custom' && (
        <textarea
          value={customPrompt}
          onChange={(e) => updateCustomPrompt(e.target.value)}
          placeholder="Enter your custom system prompt. This replaces the built-in Simple / Art Director prompt entirely. A blank value falls back to Art Director."
          rows={4}
          spellCheck={false}
          className="w-full resize-y rounded-lg border border-white/12 bg-white/[0.03] px-3 py-2 font-mono text-[11px] leading-relaxed text-white/80 placeholder:text-white/24 transition-colors focus:border-cyan-400/40 focus:outline-none"
        />
      )}
      {activePromptText && (
        <div className="relative rounded-lg border border-white/10 bg-black/30">
          <div className="flex items-center justify-between gap-2 border-b border-white/8 px-3 py-1.5">
            <span className="text-[10px] font-medium uppercase tracking-wide text-white/40">
              {activePromptLabel} · {activePromptText.length.toLocaleString()}{' '}
              chars
            </span>
            <button
              type="button"
              onClick={copyActivePrompt}
              className={`flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                copied
                  ? 'bg-emerald-400/15 text-emerald-300'
                  : 'bg-white/8 text-white/70 hover:bg-white/14 hover:text-white'
              }`}
              aria-label={`Copy ${activePromptLabel} to clipboard`}
            >
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
          <pre className="m-0 max-h-48 overflow-auto px-3 py-2 font-mono text-[10.5px] leading-relaxed text-white/55 whitespace-pre-wrap break-words">
            {activePromptText}
          </pre>
        </div>
      )}
    </div>
  )
}
