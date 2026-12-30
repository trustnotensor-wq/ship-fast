import { Sparkles, SquareMousePointer } from 'lucide-react'
import { type FocusEvent, useCallback, useState } from 'react'
import { type PromptInputMessage } from '@/components/ai-elements/prompt-input'
import { cn } from '@/lib/utils'
import { CenteredPromptTextarea } from '@/features/dashboard/components/CenteredPromptTextarea'

export type ConversationPromptBoxProps = {
  /** Called when user submits a prompt to edit the current site */
  onEditSubmit: (message: PromptInputMessage) => void | Promise<void>
  /** Whether an edit is currently being processed */
  isProcessing?: boolean
  /** Placeholder text */
  placeholder?: string
  /** Whether the prompt box is disabled */
  disabled?: boolean
  /** Whether to show the "editing" indicator */
  isEditing?: boolean
  /** Human-readable preview element attached to the next AI edit */
  elementContextLabel?: string
  /** Most recent prompt-edit failure */
  errorMessage?: string
  /** Called when the prompt textarea gains focus */
  onPromptFocus?: () => void
  /** Called when the prompt textarea loses focus */
  onPromptBlur?: (event: FocusEvent<HTMLDivElement>) => void
  /** Controls whether typing starts naturally at the top or centered in space. */
  verticalAlignment?: 'center' | 'top'
  /** Focus the prompt input immediately after the composer opens. */
  autoFocus?: boolean
  /**
   * The unsent draft, owned by the parent so it survives the composer
   * collapsing (this box unmounts with it). Read once when the box mounts.
   */
  draft?: string
  /** Every edit of the draft; `''` once it is submitted. */
  onDraftChange?: (draft: string) => void
  className?: string
}

/**
 * AI-powered prompt box integrated directly into the siderail.
 * Uses a contenteditable-based CenteredPromptTextarea so the text/placeholder
 * can be vertically centered while the input always fills the full height.
 */
export function ConversationPromptBox({
  onEditSubmit,
  isProcessing = false,
  placeholder = 'Try “make the hero more premium”, “add a menu”, or “use warmer colors”…',
  disabled = false,
  isEditing = false,
  elementContextLabel,
  errorMessage,
  onPromptFocus,
  onPromptBlur,
  verticalAlignment,
  autoFocus = false,
  draft,
  onDraftChange,
  className,
}: ConversationPromptBoxProps) {
  // Seeded once per mount: feeding every keystroke back as `value` would
  // rewrite the editable and move the caret.
  const [initialDraft] = useState(draft)
  const handleSubmit = useCallback(
    (text: string) => {
      if (!text.trim()) return
      onDraftChange?.('')
      return onEditSubmit({ text, files: [] })
    },
    [onDraftChange, onEditSubmit],
  )

  return (
    <div className={cn('flex w-full flex-1 min-h-0 flex-col', className)}>
      <div className="mb-2 shrink-0 px-1">
        <p className="text-xs font-medium text-white/82">
          What do you want to change?
        </p>
        <p className="mt-0.5 text-[11px] leading-relaxed text-white/42">
          Describe the outcome — Ship Fast handles the implementation.
        </p>
      </div>
      {isEditing && (
        <div
          data-testid="editing-indicator"
          className="flex shrink-0 items-center gap-1.5 px-1 pb-2 text-[10px] font-medium text-cyan-300/70"
        >
          <Sparkles className="size-3" />
          <span>Editing mode — your prompt will modify the current site</span>
        </div>
      )}
      {elementContextLabel && (
        <div
          role="status"
          aria-label={`Selected preview element: ${elementContextLabel}`}
          data-testid="element-context-attachment"
          className="mb-2 flex min-w-0 shrink-0 items-center gap-1.5 self-start rounded-full border border-cyan-300/20 bg-cyan-300/[0.08] px-2.5 py-1 text-[10px] font-medium text-cyan-100/80"
        >
          <SquareMousePointer className="size-3 shrink-0" aria-hidden="true" />
          <span className="max-w-52 truncate">{elementContextLabel}</span>
        </div>
      )}
      {errorMessage && (
        <div
          role="alert"
          className="mb-2 shrink-0 rounded-lg border border-red-400/20 bg-red-400/[0.08] px-3 py-2 text-xs leading-relaxed text-red-100/90"
        >
          {errorMessage}
        </div>
      )}
      <div className="relative flex-1 min-h-0 w-full">
        <CenteredPromptTextarea
          onSubmit={handleSubmit}
          disabled={disabled}
          isProcessing={isProcessing}
          placeholder={placeholder}
          onPromptFocus={onPromptFocus}
          onPromptBlur={onPromptBlur}
          verticalAlignment={verticalAlignment}
          autoFocus={autoFocus}
          value={initialDraft}
          onTextChange={onDraftChange}
        />
      </div>
    </div>
  )
}
