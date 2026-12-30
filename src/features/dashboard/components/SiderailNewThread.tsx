'use client'

import { useHydrated } from '@tanstack/react-router'
import { Shuffle } from 'lucide-react'

import { PromptLanguageDropdown } from '@/features/home/components/PromptLanguageDropdown'
import { CenteredPromptTextarea } from '@/features/dashboard/components/CenteredPromptTextarea'
import { isLocalOrStagingHost } from '@/lib/home/runtime-environment'
import { getRandomPrompt } from '@/lib/home/random-prompts'
import { cn } from '@/lib/utils'
import { useEffect, useState } from 'react'

export type SiderailNewThreadProps = {
  /** Called with the submitted prompt text. */
  onSubmit: (text: string) => void
  /** Called whenever the prompt text changes (drives language detection). */
  onTextChange: (text: string) => void
  preferredLanguage: string
  languageOptions: ReadonlyArray<readonly [string, string]>
  languageRowVisible: boolean
  onSelectLanguage: (code: string) => void
  canSubmit: boolean
  isSubmitting: boolean
  errorMessage: string | undefined
  /** Placeholder for the textarea. */
  placeholder?: string
  /** Called when the textarea gains focus. */
  onPromptFocus?: () => void
  /** Called when the textarea loses focus. */
  onPromptBlur?: () => void
  className?: string
}

const RANDOM_PROMPT_LAUNCH_DELAY_MS = 1000

/**
 * "New thread" mode for the dashboard siderail.
 *
 * Uses the same `CenteredPromptTextarea` as the inline-edit mode — identical
 * visual style, vertically-centered contenteditable, floating submit button.
 * Only differences: submit label says "Generate" and a language dropdown
 * is shown. Language selection reuses the homepage's `PromptLanguageDropdown`
 * so detection and persistence stay in sync.
 */
export function SiderailNewThread({
  onSubmit,
  onTextChange,
  preferredLanguage,
  languageOptions,
  languageRowVisible,
  onSelectLanguage,
  canSubmit,
  isSubmitting,
  errorMessage,
  placeholder = 'Describe a website to build...',
  onPromptFocus,
  onPromptBlur,
  className,
}: SiderailNewThreadProps) {
  const [randomPrompt, setRandomPrompt] = useState<string | undefined>()
  // Host-dependent: decided after hydration so the server and hydration
  // renders match.
  const isHydrated = useHydrated()
  const showRandomPromptButton =
    isHydrated && isLocalOrStagingHost(window.location.hostname)

  useEffect(() => {
    if (!randomPrompt) return
    const timeoutId = window.setTimeout(() => {
      onSubmit(randomPrompt)
    }, RANDOM_PROMPT_LAUNCH_DELAY_MS)
    return () => window.clearTimeout(timeoutId)
  }, [onSubmit, randomPrompt])

  const handleRandomPrompt = () => {
    const prompt = getRandomPrompt()
    setRandomPrompt(prompt)
    onTextChange(prompt)
  }

  return (
    <div
      className={cn('flex w-full flex-1 min-h-0 flex-col', className)}
      data-testid="siderail-new-thread"
    >
      {languageRowVisible && (
        <div className="flex shrink-0 items-center px-1 pb-2">
          <PromptLanguageDropdown
            name="siderail-prompt-language"
            value={preferredLanguage}
            options={languageOptions}
            onSelect={onSelectLanguage}
            ariaLabel="Preferred generation language"
          />
        </div>
      )}
      <div className="relative flex-1 min-h-0 w-full">
        <CenteredPromptTextarea
          onSubmit={onSubmit}
          onTextChange={(text) => {
            setRandomPrompt(undefined)
            onTextChange(text)
          }}
          value={randomPrompt}
          disabled={!canSubmit}
          isProcessing={isSubmitting}
          placeholder={placeholder}
          submitLabel="Generate"
          onPromptFocus={onPromptFocus}
          onPromptBlur={onPromptBlur}
          className="absolute inset-0"
        />
        {showRandomPromptButton ? (
          <button
            type="button"
            onClick={handleRandomPrompt}
            className="absolute right-2 top-2 z-10 grid size-7 place-items-center rounded-lg border border-white/10 bg-white/[0.06] text-white/60 backdrop-blur-sm transition-colors hover:border-white/20 hover:bg-white/[0.1] hover:text-white"
            aria-label="Generate with a random prompt"
            title="Generate with a random prompt"
          >
            <Shuffle className="size-3.5" strokeWidth={2} />
          </button>
        ) : null}
      </div>
      {errorMessage ? (
        <p
          role="alert"
          className="mt-2 shrink-0 px-1 text-[11px] leading-snug text-red-400/90"
          data-testid="siderail-new-thread-error"
        >
          {errorMessage}
        </p>
      ) : null}
    </div>
  )
}
